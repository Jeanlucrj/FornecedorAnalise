import { Router } from "express";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db.js";
import { isAuthenticated } from "./auth.js";
import { storage } from "./storage.js";
import {
  apiKeys,
  webhookEndpoints,
  webhookDeliveries,
  erpIntegrations,
  erpSyncLogs,
  type Partner,
  type Supplier,
  type Validation,
} from "../shared/schema.js";
import {
  decryptSecretObject,
  encryptSecretObject,
  generateApiKey,
  generateWebhookSecret,
  validateExternalUrl,
} from "./services/cryptoService.js";
import {
  formatPayloadForProfile,
  testErpConnection,
  type ErpConnectionConfig,
  type ErpSecrets,
} from "./services/erpConnectors.js";
import { executeErpPush, sendWebhook } from "./services/integrationDispatcher.js";

const router = Router();

const createApiKeySchema = z.object({
  name: z.string().trim().min(2).max(100),
  scopes: z.array(z.string()).optional(),
});

const webhookSchema = z.object({
  name: z.string().trim().min(2).max(100),
  url: z.string().trim().url(),
  events: z.array(z.string()).min(1).default(["validation.completed", "supplier.risk_alert"]),
  payloadFormat: z.enum(["standard", "sap_ariba", "totvs_protheus", "sankhya"]).default("standard"),
  isActive: z.boolean().optional(),
});

const erpConfigSchema = z.object({
  realm: z.string().trim().optional(),
  smVendorId: z.string().trim().optional(),
  aribaMode: z.enum(["supplier_risk_api", "cig_managed_gateway"]).optional(),
  cigPayloadFormat: z.enum(["json", "xml"]).optional(),
  oauthUrl: z.string().trim().optional(),
  tenantId: z.string().trim().optional(),
  username: z.string().trim().optional(),
  appKey: z.string().trim().optional(),
  fieldMapping: z.record(z.string()).optional(),
}).optional();

const erpSecretsSchema = z.object({
  clientId: z.string().optional(),
  clientSecret: z.string().optional(),
  password: z.string().optional(),
  token: z.string().optional(),
  apiKey: z.string().optional(),
}).optional();

const erpIntegrationSchema = z.object({
  provider: z.enum(["sap_ariba", "totvs_protheus", "sankhya"]),
  name: z.string().trim().min(2).max(100),
  baseUrl: z.string().trim().url(),
  endpointPath: z.string().trim().max(255).optional().nullable(),
  authType: z.enum(["oauth2", "basic", "bearer", "sankhya_gateway"]),
  config: erpConfigSchema,
  secrets: erpSecretsSchema,
  autoSync: z.boolean().optional(),
  autoBlockCritical: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

function buildSampleValidationRecord(userId: string): {
  validation: Validation;
  supplier: Supplier;
  partners: Partner[];
} {
  const now = new Date();
  return {
    validation: {
      id: "00000000-0000-0000-0000-000000000001",
      userId,
      supplierId: "00000000-0000-0000-0000-000000000002",
      score: 92,
      status: "approved",
      category: "tecnologia",
      analysisType: "complete",
      cadastralStatus: { status: "ATIVA", situation: "REGULAR" },
      financialHealth: { protests: [], bankruptcies: [], judicialRecovery: false },
      certificates: {
        federal: { status: "unverified" },
        state: { status: "unverified" },
        municipal: { status: "unverified" },
        labor: { status: "unverified" },
      },
      legalIssues: { processes: [], sanctions: [], restrictions: [] },
      riskAnalysis: {
        complianceScore: 95,
        riskLevel: "BAIXO",
        complianceChecks: { ceis: false, cnep: false, pep: false, workSlavery: false },
        riskFactors: [],
        recommendations: ["Fornecedor aprovado para homologação no ERP"],
      },
      financialMarketData: null,
      dataSource: "brasilapi",
      apiCost: "0.00",
      processingTime: 350,
      monitoringEnabled: false,
      nextCheck: null,
      createdAt: now,
      updatedAt: now,
    },
    supplier: {
      id: "00000000-0000-0000-0000-000000000002",
      cnpj: "00000000000191",
      companyName: "EMPRESA EXEMPLO FORNECEDORA LTDA",
      tradeName: "EXEMPLO FORNECEDORA",
      legalStatus: "ATIVA",
      legalSituation: "ATIVA",
      companySize: "GRANDE",
      cnaeCode: "6201501",
      cnaeDescription: "Desenvolvimento de programas de computador sob encomenda",
      openingDate: new Date("2010-05-10"),
      shareCapital: "1500000.00",
      address: "AV PAULISTA, 1000 - BELA VISTA",
      city: "SAO PAULO",
      state: "SP",
      zipCode: "01310100",
      phone: "1130000000",
      email: "contato@exemplo.com.br",
      ticker: null,
      legalNature: "Sociedade Empresária Limitada",
      createdAt: now,
      updatedAt: now,
    },
    partners: [
      {
        id: "00000000-0000-0000-0000-000000000003",
        supplierId: "00000000-0000-0000-0000-000000000002",
        name: "MARIA SILVA",
        cpfCnpj: "",
        qualification: "Sócio-Administrador",
        sharePercentage: "50.00",
        entryDate: null,
        createdAt: now,
      },
    ],
  };
}

function maskIntegration(row: typeof erpIntegrations.$inferSelect) {
  const secrets = decryptSecretObject(row.encryptedSecrets) as ErpSecrets;
  const { encryptedSecrets: _enc, ...rest } = row;
  return {
    ...rest,
    secretFlags: {
      hasClientId: !!secrets.clientId,
      hasClientSecret: !!secrets.clientSecret,
      hasPassword: !!secrets.password,
      hasToken: !!secrets.token,
      hasApiKey: !!secrets.apiKey,
    },
  };
}

// ==================== API KEYS ====================

router.get("/api/integrations/api-keys", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const rows = await db
      .select({
        id: apiKeys.id,
        userId: apiKeys.userId,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        scopes: apiKeys.scopes,
        isActive: apiKeys.isActive,
        lastUsedAt: apiKeys.lastUsedAt,
        expiresAt: apiKeys.expiresAt,
        createdAt: apiKeys.createdAt,
      })
      .from(apiKeys)
      .where(eq(apiKeys.userId, userId))
      .orderBy(desc(apiKeys.createdAt));
    res.json(rows);
  } catch (error) {
    console.error("[INTEGRATIONS] Error listing API keys:", error);
    res.status(500).json({ message: "Erro ao listar chaves de API" });
  }
});

router.post("/api/integrations/api-keys", isAuthenticated, async (req: any, res) => {
  try {
    const parsed = createApiKeySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Nome da chave inválido", errors: parsed.error.flatten() });
    }

    const userId = req.session.userId;
    const { plainKey, keyPrefix, keyHash } = generateApiKey();
    const scopes = parsed.data.scopes?.length ? parsed.data.scopes : ["validate", "read"];

    const [created] = await db
      .insert(apiKeys)
      .values({
        userId,
        name: parsed.data.name,
        keyPrefix,
        keyHash,
        scopes,
        isActive: true,
      })
      .returning({
        id: apiKeys.id,
        userId: apiKeys.userId,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        scopes: apiKeys.scopes,
        isActive: apiKeys.isActive,
        createdAt: apiKeys.createdAt,
      });

    res.status(201).json({ ...created, apiKey: plainKey });
  } catch (error) {
    console.error("[INTEGRATIONS] Error creating API key:", error);
    res.status(500).json({ message: "Erro ao gerar chave de API" });
  }
});

router.delete("/api/integrations/api-keys/:id", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const { id } = req.params;
    const deleted = await db
      .delete(apiKeys)
      .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId)))
      .returning({ id: apiKeys.id });

    if (!deleted.length) {
      return res.status(404).json({ message: "Chave não encontrada" });
    }
    res.json({ success: true });
  } catch (error) {
    console.error("[INTEGRATIONS] Error deleting API key:", error);
    res.status(500).json({ message: "Erro ao revogar chave de API" });
  }
});

// ==================== WEBHOOKS ====================

router.get("/api/integrations/webhooks", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const rows = await db
      .select()
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.userId, userId))
      .orderBy(desc(webhookEndpoints.createdAt));

    res.json(
      rows.map(({ signingSecret: _sec, ...rest }: typeof webhookEndpoints.$inferSelect) => ({
        ...rest,
        hasSecret: true,
      }))
    );
  } catch (error) {
    console.error("[INTEGRATIONS] Error listing webhooks:", error);
    res.status(500).json({ message: "Erro ao listar webhooks" });
  }
});

router.get("/api/integrations/webhooks/deliveries", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const rows = await db
      .select()
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.userId, userId))
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(50);
    res.json(rows);
  } catch (error) {
    console.error("[INTEGRATIONS] Error listing webhook deliveries:", error);
    res.status(500).json({ message: "Erro ao listar entregas de webhook" });
  }
});

router.post("/api/integrations/webhooks", isAuthenticated, async (req: any, res) => {
  try {
    const parsed = webhookSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Dados do webhook inválidos", errors: parsed.error.flatten() });
    }

    const urlCheck = validateExternalUrl(parsed.data.url);
    if (!urlCheck.valid) {
      return res.status(400).json({ message: urlCheck.reason });
    }

    const userId = req.session.userId;
    const plainSecret = generateWebhookSecret();
    const encryptedSecret = encryptSecretObject({ secret: plainSecret });

    const [created] = await db
      .insert(webhookEndpoints)
      .values({
        userId,
        name: parsed.data.name,
        url: parsed.data.url,
        signingSecret: encryptedSecret,
        events: parsed.data.events,
        payloadFormat: parsed.data.payloadFormat,
        isActive: parsed.data.isActive ?? true,
      })
      .returning();

    const { signingSecret: _enc, ...rest } = created;
    res.status(201).json({ ...rest, signingSecret: plainSecret, hasSecret: true });
  } catch (error) {
    console.error("[INTEGRATIONS] Error creating webhook:", error);
    res.status(500).json({ message: "Erro ao criar webhook" });
  }
});

router.patch("/api/integrations/webhooks/:id", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const { id } = req.params;
    const partialSchema = webhookSchema.partial();
    const parsed = partialSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Dados inválidos", errors: parsed.error.flatten() });
    }

    if (parsed.data.url) {
      const urlCheck = validateExternalUrl(parsed.data.url);
      if (!urlCheck.valid) {
        return res.status(400).json({ message: urlCheck.reason });
      }
    }

    const [updated] = await db
      .update(webhookEndpoints)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.userId, userId)))
      .returning();

    if (!updated) {
      return res.status(404).json({ message: "Webhook não encontrado" });
    }

    const { signingSecret: _sec, ...rest } = updated;
    res.json({ ...rest, hasSecret: true });
  } catch (error) {
    console.error("[INTEGRATIONS] Error updating webhook:", error);
    res.status(500).json({ message: "Erro ao atualizar webhook" });
  }
});

router.delete("/api/integrations/webhooks/:id", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const { id } = req.params;
    const deleted = await db
      .delete(webhookEndpoints)
      .where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.userId, userId)))
      .returning({ id: webhookEndpoints.id });

    if (!deleted.length) {
      return res.status(404).json({ message: "Webhook não encontrado" });
    }
    res.json({ success: true });
  } catch (error) {
    console.error("[INTEGRATIONS] Error deleting webhook:", error);
    res.status(500).json({ message: "Erro ao excluir webhook" });
  }
});

router.post("/api/integrations/webhooks/:id/test", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const { id } = req.params;
    const [endpoint] = await db
      .select()
      .from(webhookEndpoints)
      .where(and(eq(webhookEndpoints.id, id), eq(webhookEndpoints.userId, userId)));

    if (!endpoint) {
      return res.status(404).json({ message: "Webhook não encontrado" });
    }

    const sample = buildSampleValidationRecord(userId);
    const delivery = await sendWebhook(
      endpoint,
      "validation.completed",
      sample.validation,
      sample.supplier,
      sample.partners
    );
    res.json(delivery);
  } catch (error) {
    console.error("[INTEGRATIONS] Error testing webhook:", error);
    res.status(500).json({ message: "Erro ao testar webhook" });
  }
});

// ==================== ERP CONNECTORS (SAP Ariba, TOTVS Protheus, Sankhya) ====================

router.get("/api/integrations/erps", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const rows = await db
      .select()
      .from(erpIntegrations)
      .where(eq(erpIntegrations.userId, userId))
      .orderBy(desc(erpIntegrations.createdAt));

    res.json(rows.map(maskIntegration));
  } catch (error) {
    console.error("[INTEGRATIONS] Error listing ERP integrations:", error);
    res.status(500).json({ message: "Erro ao listar integrações ERP" });
  }
});

router.get("/api/integrations/erps/logs", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const rows = await db
      .select()
      .from(erpSyncLogs)
      .where(eq(erpSyncLogs.userId, userId))
      .orderBy(desc(erpSyncLogs.createdAt))
      .limit(50);
    res.json(rows);
  } catch (error) {
    console.error("[INTEGRATIONS] Error listing ERP sync logs:", error);
    res.status(500).json({ message: "Erro ao listar logs de sincronização ERP" });
  }
});

router.post("/api/integrations/erps", isAuthenticated, async (req: any, res) => {
  try {
    const parsed = erpIntegrationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Configuração de ERP inválida", errors: parsed.error.flatten() });
    }

    const urlCheck = validateExternalUrl(parsed.data.baseUrl);
    if (!urlCheck.valid) {
      return res.status(400).json({ message: urlCheck.reason });
    }

    if (parsed.data.config?.oauthUrl) {
      const oauthCheck = validateExternalUrl(parsed.data.config.oauthUrl);
      if (!oauthCheck.valid) {
        return res.status(400).json({ message: `OAuth URL inválida: ${oauthCheck.reason}` });
      }
    }

    const userId = req.session.userId;
    const encryptedSecrets = encryptSecretObject(parsed.data.secrets || {});

    const [created] = await db
      .insert(erpIntegrations)
      .values({
        userId,
        provider: parsed.data.provider,
        name: parsed.data.name,
        baseUrl: parsed.data.baseUrl,
        endpointPath: parsed.data.endpointPath || null,
        authType: parsed.data.authType,
        config: parsed.data.config || {},
        encryptedSecrets,
        autoSync: parsed.data.autoSync ?? false,
        autoBlockCritical: parsed.data.autoBlockCritical ?? false,
        isActive: parsed.data.isActive ?? true,
      })
      .returning();

    res.status(201).json(maskIntegration(created));
  } catch (error) {
    console.error("[INTEGRATIONS] Error creating ERP integration:", error);
    res.status(500).json({ message: "Erro ao salvar integração ERP" });
  }
});

router.patch("/api/integrations/erps/:id", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const { id } = req.params;
    const [existing] = await db
      .select()
      .from(erpIntegrations)
      .where(and(eq(erpIntegrations.id, id), eq(erpIntegrations.userId, userId)));

    if (!existing) {
      return res.status(404).json({ message: "Integração ERP não encontrada" });
    }

    const partialSchema = erpIntegrationSchema.partial();
    const parsed = partialSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Dados inválidos", errors: parsed.error.flatten() });
    }

    if (parsed.data.baseUrl) {
      const urlCheck = validateExternalUrl(parsed.data.baseUrl);
      if (!urlCheck.valid) {
        return res.status(400).json({ message: urlCheck.reason });
      }
    }

    let encryptedSecrets = existing.encryptedSecrets;
    if (parsed.data.secrets) {
      const currentSecrets = decryptSecretObject(existing.encryptedSecrets);
      const merged: Record<string, any> = { ...currentSecrets };
      for (const [k, v] of Object.entries(parsed.data.secrets)) {
        if (typeof v === "string" && v.trim() !== "") {
          merged[k] = v;
        }
      }
      encryptedSecrets = encryptSecretObject(merged);
    }

    const { secrets: _s, ...updateFields } = parsed.data;

    const [updated] = await db
      .update(erpIntegrations)
      .set({
        ...updateFields,
        encryptedSecrets,
        updatedAt: new Date(),
      })
      .where(and(eq(erpIntegrations.id, id), eq(erpIntegrations.userId, userId)))
      .returning();

    res.json(maskIntegration(updated));
  } catch (error) {
    console.error("[INTEGRATIONS] Error updating ERP integration:", error);
    res.status(500).json({ message: "Erro ao atualizar integração ERP" });
  }
});

router.delete("/api/integrations/erps/:id", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const { id } = req.params;
    const deleted = await db
      .delete(erpIntegrations)
      .where(and(eq(erpIntegrations.id, id), eq(erpIntegrations.userId, userId)))
      .returning({ id: erpIntegrations.id });

    if (!deleted.length) {
      return res.status(404).json({ message: "Integração ERP não encontrada" });
    }
    res.json({ success: true });
  } catch (error) {
    console.error("[INTEGRATIONS] Error deleting ERP integration:", error);
    res.status(500).json({ message: "Erro ao remover integração ERP" });
  }
});

router.post("/api/integrations/erps/:id/test", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const { id } = req.params;
    const [integration] = await db
      .select()
      .from(erpIntegrations)
      .where(and(eq(erpIntegrations.id, id), eq(erpIntegrations.userId, userId)));

    if (!integration) {
      return res.status(404).json({ message: "Integração ERP não encontrada" });
    }

    const secrets = decryptSecretObject(integration.encryptedSecrets);
    const result = await testErpConnection(integration, secrets);
    res.json(result);
  } catch (error) {
    console.error("[INTEGRATIONS] Error testing ERP connection:", error);
    res.status(500).json({ message: "Erro ao testar conexão com ERP" });
  }
});

router.post("/api/integrations/erps/:id/push", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const { id } = req.params;
    const { validationId } = req.body || {};

    if (!validationId) {
      return res.status(400).json({ message: "validationId é obrigatório" });
    }

    const [integration] = await db
      .select()
      .from(erpIntegrations)
      .where(and(eq(erpIntegrations.id, id), eq(erpIntegrations.userId, userId)));

    if (!integration) {
      return res.status(404).json({ message: "Integração ERP não encontrada" });
    }

    const validation = await storage.getValidation(validationId);
    if (!validation || validation.userId !== userId) {
      return res.status(404).json({ message: "Validação não encontrada" });
    }

    const supplier = validation.supplierId
      ? await storage.getSupplier(validation.supplierId)
      : undefined;
    if (!supplier) {
      return res.status(404).json({ message: "Fornecedor não encontrado" });
    }

    const partners = await storage.getPartnersBySupplier(supplier.id);
    const { log, result } = await executeErpPush(integration, validation, supplier, partners);

    res.status(result.ok ? 200 : 502).json({
      success: result.ok,
      httpStatus: result.httpStatus,
      errorMessage: result.errorMessage,
      durationMs: result.durationMs,
      log,
    });
  } catch (error) {
    console.error("[INTEGRATIONS] Error pushing validation to ERP:", error);
    res.status(500).json({ message: "Erro ao enviar validação para o ERP" });
  }
});

router.get("/api/integrations/payload-preview", isAuthenticated, async (req: any, res) => {
  try {
    const userId = req.session.userId;
    const provider = (req.query.provider as string) || "standard";
    const validationId = req.query.validationId as string | undefined;
    const aribaMode = req.query.aribaMode as "supplier_risk_api" | "cig_managed_gateway" | undefined;
    const cigPayloadFormat = req.query.cigPayloadFormat as "json" | "xml" | undefined;

    let record: { validation: Validation; supplier: Supplier; partners: Partner[] } | null = null;

    if (validationId) {
      const validation = await storage.getValidation(validationId);
      if (validation && validation.userId === userId && validation.supplierId) {
        const supplier = await storage.getSupplier(validation.supplierId);
        if (supplier) {
          const partners = await storage.getPartnersBySupplier(supplier.id);
          record = { validation, supplier, partners };
        }
      }
    } else {
      const recent = await storage.getValidationsWithSuppliers(userId, { limit: 1 });
      if (recent.length > 0 && recent[0].validation && recent[0].supplier) {
        const partners = await storage.getPartnersBySupplier(recent[0].supplier.id);
        record = {
          validation: recent[0].validation,
          supplier: recent[0].supplier,
          partners,
        };
      }
    }

    const data = record || buildSampleValidationRecord(userId);
    const payload = formatPayloadForProfile(
      provider,
      data.validation,
      data.supplier,
      data.partners,
      {
        autoBlockCritical: true,
        aribaMode,
        cigPayloadFormat,
      } as ErpConnectionConfig
    );

    res.json({
      provider,
      usingSample: !record,
      payload,
    });
  } catch (error) {
    console.error("[INTEGRATIONS] Error generating payload preview:", error);
    res.status(500).json({ message: "Erro ao gerar preview de payload" });
  }
});

export { router as integrationRoutes };

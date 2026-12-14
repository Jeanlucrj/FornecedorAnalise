import { Router } from "express";
import { hasActivePlan } from "../shared/plans.js";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db.js";
import { apiKeys, activityLogs } from "../shared/schema.js";
import { storage } from "./storage.js";
import { hashApiKey } from "./services/cryptoService.js";
import { cnpjService } from "./services/cnpjService.js";
import { scoringService } from "./services/scoringService.js";
import { marketDataService } from "./services/marketDataService.js";
import { reportService } from "./services/reportService.js";
import {
  deriveDecision,
  formatPayloadForProfile,
  mapToStandardErpPayload,
  type PayloadFormat,
} from "./services/erpConnectors.js";
import { dispatchValidationEvents } from "./services/integrationDispatcher.js";
import { categorizeByCNAE } from "./utils/cnae.js";

const router = Router();

const v1ValidateSchema = z.object({
  cnpj: z.string().min(11),
  analysisType: z.enum(["quick", "complete"]).default("complete"),
  format: z.enum(["standard", "sap_ariba", "totvs_protheus", "sankhya"]).default("standard"),
  externalId: z.string().trim().max(120).optional(),
});

async function requireApiKey(req: any, res: any, next: any) {
  try {
    const authHeader = String(req.headers.authorization || "");
    const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const headerKey = String(req.headers["x-api-key"] || "").trim();
    const rawKey = bearerToken || headerKey;

    if (!rawKey) {
      return res.status(401).json({
        error: "UNAUTHORIZED",
        message: "API Key obrigatória via Authorization: Bearer <key> ou X-API-Key",
      });
    }

    const keyHash = hashApiKey(rawKey);
    const [keyRecord] = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, keyHash), eq(apiKeys.isActive, true)));

    if (!keyRecord) {
      return res.status(401).json({
        error: "INVALID_API_KEY",
        message: "API Key inválida ou revogada",
      });
    }

    if (keyRecord.expiresAt && new Date(keyRecord.expiresAt).getTime() < Date.now()) {
      return res.status(401).json({
        error: "EXPIRED_API_KEY",
        message: "API Key expirada",
      });
    }

    const user = await storage.getUser(keyRecord.userId);
    if (!user) {
      return res.status(401).json({ error: "USER_NOT_FOUND", message: "Usuário não encontrado" });
    }

    if (user.approvalStatus && user.approvalStatus !== "approved") {
      return res.status(403).json({
        error: "PENDING_APPROVAL",
        message: "Cadastro aguardando aprovação do administrador",
      });
    }

    if (user.mustChangePassword) {
      return res.status(403).json({
        error: "PASSWORD_CHANGE_REQUIRED",
        message: "Altere sua senha provisória no sistema antes de usar a API",
      });
    }

    if (!hasActivePlan(user.plan)) {
      return res.status(403).json({
        error: "PLAN_REQUIRED",
        message: "Escolha e ative um plano para utilizar a API",
      });
    }

    req.apiKey = keyRecord;
    req.apiUser = user;

    db.update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, keyRecord.id))
      .catch((err: any) => console.error("[API-V1] Failed updating lastUsedAt:", err));

    return next();
  } catch (error) {
    console.error("[API-V1] Auth error:", error);
    return res.status(500).json({ error: "AUTH_ERROR", message: "Erro ao validar API Key" });
  }
}

router.get("/api/v1/openapi.json", (req, res) => {
  const origin = `${req.protocol}://${req.get("host") || "localhost:5000"}`;
  res.json({
    openapi: "3.1.0",
    info: {
      title: "e-Supplier ERP Integration API",
      version: "1.0.0",
      description:
        "API REST para consulta, análise de risco e homologação automática de fornecedores com suporte nativo a SAP Ariba, TOTVS Protheus e Sankhya.",
    },
    servers: [{ url: origin }],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "ff_live_...",
        },
        ApiKeyHeader: {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
        },
      },
    },
    security: [{ BearerAuth: [] }, { ApiKeyHeader: [] }],
    paths: {
      "/api/v1/validate": {
        post: {
          summary: "Executa validação de CNPJ e retorna decisão pronta para o ERP",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["cnpj"],
                  properties: {
                    cnpj: { type: "string", example: "33000167000101" },
                    analysisType: { type: "string", enum: ["quick", "complete"], default: "complete" },
                    format: {
                      type: "string",
                      enum: ["standard", "sap_ariba", "totvs_protheus", "sankhya"],
                      default: "standard",
                    },
                    externalId: { type: "string", example: "SA2-000145" },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Validação concluída com payload padronizado e payload específico do ERP" },
            "401": { description: "API Key inválida" },
            "403": { description: "Limite de consultas do plano excedido" },
          },
        },
      },
      "/api/v1/suppliers/{cnpj}": {
        get: {
          summary: "Obtém a última validação de um CNPJ",
          parameters: [
            { name: "cnpj", in: "path", required: true, schema: { type: "string" } },
            {
              name: "format",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["standard", "sap_ariba", "totvs_protheus", "sankhya"] },
            },
          ],
          responses: {
            "200": { description: "Dados e decisão do fornecedor" },
            "404": { description: "Nenhuma validação encontrada para este CNPJ" },
          },
        },
      },
      "/api/v1/validations/{id}": {
        get: {
          summary: "Consulta uma validação específica por ID",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            {
              name: "format",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["standard", "sap_ariba", "totvs_protheus", "sankhya"] },
            },
          ],
          responses: { "200": { description: "Detalhes da validação" } },
        },
      },
      "/api/v1/validations/{id}/pdf": {
        get: {
          summary: "Download do dossiê em PDF para anexar no ERP",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Arquivo application/pdf" } },
        },
      },
    },
  });
});

router.get("/api/v1/docs", (req, res) => {
  const origin = `${req.protocol}://${req.get("host") || "localhost:5000"}`;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>e-Supplier API v1 — Documentação ERP</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 960px; margin: 40px auto; padding: 0 20px; line-height: 1.6; color: #0f172a; background: #f8fafc; }
    h1, h2, h3 { color: #0f172a; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 20px; margin-bottom: 20px; }
    code, pre { background: #0f172a; color: #e2e8f0; border-radius: 6px; font-family: ui-monospace, monospace; }
    code { padding: 2px 6px; font-size: 0.9em; }
    pre { padding: 14px; overflow-x: auto; font-size: 0.85em; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #dbeafe; color: #1d4ed8; font-weight: 600; font-size: 0.8em; }
  </style>
</head>
<body>
  <h1>e-Supplier — API de Integração ERP (v1)</h1>
  <p>Documentação técnica para integração direta com <strong>SAP Ariba</strong>, <strong>TOTVS Protheus</strong>, <strong>Sankhya</strong> e middlewares (SAP Integration Suite / CIG, Fluig, n8n).</p>
  <p>
    <a href="${origin}/">← Voltar para a página inicial</a> &nbsp;|&nbsp;
    <a href="${origin}/#apis">Ver seção APIs na página de vendas</a> &nbsp;|&nbsp;
    <a href="${origin}/api/v1/openapi.json">Baixar especificação OpenAPI 3.1 (JSON)</a>
  </p>

  <div class="card">
    <h2>Autenticação</h2>
    <p>Envie sua API Key gerada no menu <strong>Integrações &amp; ERP</strong> em todas as chamadas via <code>Authorization: Bearer</code> ou <code>X-API-Key</code>:</p>
    <pre>Authorization: Bearer ff_live_sua_chave_aqui</pre>
  </div>

  <div class="card">
    <h2><span class="badge">POST</span> /api/v1/validate</h2>
    <p>Executa a análise de CNPJ e retorna o resultado padronizado + payload formatado para o ERP escolhido (<code>standard</code>, <code>sap_ariba</code>, <code>totvs_protheus</code>, <code>sankhya</code>).</p>
    <pre>curl -X POST "${origin}/api/v1/validate" \\
  -H "Authorization: Bearer ff_live_SUA_CHAVE" \\
  -H "Content-Type: application/json" \\
  -d '{"cnpj":"33000167000101","analysisType":"complete","format":"totvs_protheus"}'</pre>
  </div>

  <div class="card">
    <h2><span class="badge">GET</span> /api/v1/suppliers/:cnpj?format=sap_ariba</h2>
    <p>Consulta a validação mais recente de um fornecedor sem consumir nova consulta.</p>
    <h2><span class="badge">GET</span> /api/v1/validations/:id?format=sankhya</h2>
    <p>Consulta os detalhes completos de uma validação específica por ID.</p>
    <h2><span class="badge">GET</span> /api/v1/validations/:id/pdf</h2>
    <p>Retorna o dossiê completo em PDF (<code>application/pdf</code>) para anexo em pedidos de compra ou workflows de homologação.</p>
  </div>

  <div class="card">
    <h2>Conectores Nativos para ERPs (Push Automático &amp; 1-Clique)</h2>
    <h3>1. SAP Ariba — Supplier Risk API &amp; Managed Gateway (CIG)</h3>
    <ul>
      <li><strong>Supplier Risk API (Risk Category Information API):</strong> envio via <code>PATCH ?realm=&lt;realm&gt;</code> com OAuth2 Bearer + header <code>apiKey</code>, preenchendo <code>smVendorId</code> e <code>customFields</code> (score, decisão, nível de risco e resumo).</li>
      <li><strong>Managed Gateway (CIG) / SAP Integration Suite:</strong> envio via <code>POST</code> em <strong>JSON</strong> ou <strong>XML</strong> (<code>&lt;n0:BusinessPartnerSUITEBulkReplicateRequest&gt;</code>) com <code>BlockedIndicator</code>, <code>PartyTaxID</code> (CNPJ) e <code>SupplierRiskExtension</code>, suportando Basic Auth e Bearer.</li>
    </ul>
    <h3>2. TOTVS Protheus (REST FWRest — Tabela SA2)</h3>
    <ul>
      <li>Mapeamento automático para <code>SA2</code>: <code>A2_CGC</code>, <code>A2_NOME</code>, <code>A2_NREDUZ</code>, <code>A2_END</code>, <code>A2_MUN</code>, <code>A2_EST</code>, <code>A2_CEP</code>, <code>A2_CNAE</code>.</li>
      <li>Bloqueio automático de fornecedor crítico via <code>A2_MSBLQL</code> (<code>"1"</code> bloqueado / <code>"2"</code> liberado) + campos customizados <code>A2_XSCORE</code>, <code>A2_XSTATUS</code> e <code>A2_XOBS</code>.</li>
      <li>Suporte ao header multi-filial <code>tenantId</code> e autenticação Basic ou Bearer.</li>
    </ul>
    <h3>3. Sankhya (API Gateway — Parceiro / TGFPAR)</h3>
    <ul>
      <li>Gravação direta na entidade <code>Parceiro</code> (<code>TGFPAR</code>) usando <code>CRUDServiceProvider.saveRecord</code> (<code>CGC_CPF</code>, <code>NOMEPARC</code>, <code>RAZAOSOCIAL</code>, <code>FORNECEDOR: "S"</code>).</li>
      <li>Atualiza <code>ATIVO</code> (<code>"S"</code> / <code>"N"</code>) e campos customizados <code>AD_SCORE_RISCO</code>, <code>AD_STATUS_RISCO</code> e <code>OBSERVACOES</code>, com login transparente no Gateway (<code>POST /login</code>) ou Bearer Token.</li>
    </ul>
  </div>

  <div class="card">
    <h2>Webhooks Assinados (HMAC-SHA256)</h2>
    <p>Cada evento (<code>validation.completed</code>, <code>supplier.critical_risk</code>, <code>monitoring.status_changed</code>) inclui os headers <code>X-ESupplier-Event</code>, <code>X-ESupplier-Delivery</code>, <code>X-ESupplier-Timestamp</code> e <code>X-ESupplier-Signature</code> (formato <code>sha256=&lt;hex&gt;</code>).</p>
    <pre>const expected = "sha256=" + crypto.createHmac("sha256", signingSecret).update(rawBody).digest("hex");</pre>
  </div>
</body>
</html>`);
});

router.post("/api/v1/validate", requireApiKey, async (req: any, res) => {
  let quotaReserved = false;
  const apiUserId = req.apiUser?.id;
  try {
    const parsed = v1ValidateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: "INVALID_REQUEST",
        message: "Parâmetros inválidos",
        details: parsed.error.flatten(),
      });
    }

    const user = req.apiUser;
    const userId = user.id;
    const { cnpj, analysisType, format, externalId } = parsed.data;
    const cleanCnpj = cnpj.replace(/\D/g, "");

    const freshUser = await storage.getUser(userId);
    const reservedUser = await storage.reserveApiUsage(userId);
    if (!reservedUser) {
      return res.status(403).json({
        error: "LIMIT_EXCEEDED",
        message: "Limite mensal de consultas do plano excedido",
        current: freshUser?.apiUsage ?? user.apiUsage ?? 0,
        limit: freshUser?.apiLimit ?? user.apiLimit ?? 0,
      });
    }
    quotaReserved = true;

    const supplierData = await cnpjService.getSupplierData(cleanCnpj);
    const analysis =
      analysisType === "quick"
        ? await cnpjService.getQuickAnalysis(cleanCnpj, supplierData)
        : await cnpjService.getComprehensiveAnalysis(cleanCnpj, supplierData);

    const score = scoringService.calculateRiskScore(supplierData as any, analysis);
    const category = categorizeByCNAE(supplierData.cnaeCode);

    let supplier = await storage.getSupplierByCnpj(cleanCnpj);
    const marketData = await marketDataService.getMarketData(
      supplierData.companyName,
      cleanCnpj,
      supplierData.naturezaJuridica,
      supplier?.ticker || undefined
    );

    const supplierValues = {
      cnpj: cleanCnpj,
      companyName: supplierData.companyName,
      tradeName: supplierData.tradeName,
      legalStatus: supplierData.legalStatus,
      legalSituation: supplierData.legalSituation,
      companySize: supplierData.companySize,
      cnaeCode: supplierData.cnaeCode,
      cnaeDescription: supplierData.cnaeDescription,
      openingDate: supplierData.openingDate,
      shareCapital: supplierData.shareCapital?.toString() || "0",
      address: supplierData.address,
      city: supplierData.city,
      state: supplierData.state,
      zipCode: supplierData.zipCode,
      phone: supplierData.phone,
      email: supplierData.email,
      legalNature: supplierData.naturezaJuridica,
      ticker: marketData?.ticker || supplier?.ticker || undefined,
    };

    if (supplier) {
      supplier = await storage.updateSupplier(supplier.id, supplierValues);
    } else {
      supplier = await storage.createSupplier(supplierValues);
    }

    const seen = new Set<string>();
    const partnerRecords = (supplierData.partners || [])
      .filter((p) => {
        const key = (p.name || "").trim().toUpperCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((p) => ({
        supplierId: supplier!.id,
        name: p.name,
        cpfCnpj: p.cpfCnpj,
        qualification: p.qualification,
        sharePercentage: p.sharePercentage?.toString(),
        entryDate: p.entryDate,
      }));
    const savedPartners = await storage.replacePartnersForSupplier(supplier.id, partnerRecords);

    const status = scoringService.classification(score, analysis);

    const validation = await storage.createValidation({
      userId,
      supplierId: supplier.id,
      score,
      status,
      category: category || "general",
      analysisType,
      cadastralStatus: analysis.cadastralStatus,
      financialHealth: analysis.financialHealth,
      certificates: analysis.certificates,
      legalIssues: analysis.legalIssues,
      riskAnalysis: analysis.riskAnalysis,
      financialMarketData: marketData,
      dataSource: analysis.dataSource,
      apiCost: analysis.apiCost.toString(),
      processingTime: analysis.processingTime,
    });
    quotaReserved = false;

    await db.insert(activityLogs).values({
      userId,
      action: "api_v1_validate",
      resource: "validation",
      resourceId: validation.id,
      details: { cnpj: cleanCnpj, score, status, format, externalId },
    });

    dispatchValidationEvents(userId, validation, supplier, savedPartners).catch((err) =>
      console.error("[API-V1] Background dispatch error:", err)
    );

    const origin = `${req.protocol}://${req.get("host") || "localhost:5000"}`;
    const standardPayload = mapToStandardErpPayload(validation, supplier, savedPartners, {
      baseAppUrl: origin,
      externalId,
    });
    const erpPayload =
      format === "standard"
        ? standardPayload
        : formatPayloadForProfile(format as PayloadFormat, validation, supplier, savedPartners, undefined, {
            baseAppUrl: origin,
            externalId,
          });

    return res.json({
      success: true,
      format,
      decision: deriveDecision(score, status),
      score,
      status,
      validationId: validation.id,
      data: standardPayload,
      erpPayload,
    });
  } catch (error: any) {
    if (quotaReserved && apiUserId) {
      await storage.releaseApiUsage(apiUserId).catch(() => {});
    }
    console.error("[API-V1] Validation error:", error);
    return res.status(500).json({
      error: "VALIDATION_FAILED",
      message: error?.message || "Erro ao validar fornecedor",
    });
  }
});

router.get("/api/v1/suppliers/:cnpj", requireApiKey, async (req: any, res) => {
  try {
    const userId = req.apiUser.id;
    const cleanCnpj = String(req.params.cnpj || "").replace(/\D/g, "");
    const format = String(req.query.format || "standard") as PayloadFormat;

    const supplier = await storage.getSupplierByCnpj(cleanCnpj);
    if (!supplier) {
      return res.status(404).json({ error: "NOT_FOUND", message: "Fornecedor não encontrado" });
    }

    const userValidations = await storage.getValidationsWithSuppliers(userId, { limit: 100 });
    const match = userValidations.find((item: any) => item.supplier?.id === supplier.id);

    if (!match?.validation) {
      return res.status(404).json({
        error: "VALIDATION_NOT_FOUND",
        message: "Nenhuma validação encontrada para este CNPJ na sua conta",
      });
    }

    const partners = await storage.getPartnersBySupplier(supplier.id);
    const origin = `${req.protocol}://${req.get("host") || "localhost:5000"}`;
    const standardPayload = mapToStandardErpPayload(match.validation, supplier, partners, {
      baseAppUrl: origin,
    });
    const erpPayload =
      format === "standard"
        ? standardPayload
        : formatPayloadForProfile(format, match.validation, supplier, partners, undefined, {
            baseAppUrl: origin,
          });

    return res.json({
      success: true,
      format,
      decision: deriveDecision(match.validation.score, match.validation.status),
      score: match.validation.score,
      status: match.validation.status,
      validationId: match.validation.id,
      data: standardPayload,
      erpPayload,
    });
  } catch (error: any) {
    console.error("[API-V1] Supplier lookup error:", error);
    return res.status(500).json({ error: "LOOKUP_FAILED", message: "Erro ao consultar fornecedor" });
  }
});

router.get("/api/v1/validations/:id", requireApiKey, async (req: any, res) => {
  try {
    const userId = req.apiUser.id;
    const { id } = req.params;
    const format = String(req.query.format || "standard") as PayloadFormat;

    const validation = await storage.getValidation(id);
    if (!validation || validation.userId !== userId || !validation.supplierId) {
      return res.status(404).json({ error: "NOT_FOUND", message: "Validação não encontrada" });
    }

    const supplier = await storage.getSupplier(validation.supplierId);
    if (!supplier) {
      return res.status(404).json({ error: "NOT_FOUND", message: "Fornecedor não encontrado" });
    }

    const partners = await storage.getPartnersBySupplier(supplier.id);
    const origin = `${req.protocol}://${req.get("host") || "localhost:5000"}`;
    const standardPayload = mapToStandardErpPayload(validation, supplier, partners, {
      baseAppUrl: origin,
    });
    const erpPayload =
      format === "standard"
        ? standardPayload
        : formatPayloadForProfile(format, validation, supplier, partners, undefined, {
            baseAppUrl: origin,
          });

    return res.json({
      success: true,
      format,
      decision: deriveDecision(validation.score, validation.status),
      score: validation.score,
      status: validation.status,
      validationId: validation.id,
      data: standardPayload,
      erpPayload,
    });
  } catch (error) {
    console.error("[API-V1] Validation fetch error:", error);
    return res.status(500).json({ error: "FETCH_FAILED", message: "Erro ao consultar validação" });
  }
});

router.get("/api/v1/validations/:id/pdf", requireApiKey, async (req: any, res) => {
  try {
    const userId = req.apiUser.id;
    const { id } = req.params;

    const validation = await storage.getValidation(id);
    if (!validation || validation.userId !== userId) {
      return res.status(404).json({ error: "NOT_FOUND", message: "Validação não encontrada" });
    }

    const supplier = validation.supplierId ? (await storage.getSupplier(validation.supplierId)) || null : null;
    const partners = validation.supplierId ? await storage.getPartnersBySupplier(validation.supplierId) : [];

    const pdfBuffer = await reportService.generatePDF({ validation, supplier, partners });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Length", pdfBuffer.length);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="relatorio-${supplier?.cnpj || validation.id}.pdf"`
    );
    return res.send(pdfBuffer);
  } catch (error) {
    console.error("[API-V1] PDF export error:", error);
    return res.status(500).json({ error: "PDF_FAILED", message: "Erro ao gerar PDF" });
  }
});

export { router as publicApiV1Routes };

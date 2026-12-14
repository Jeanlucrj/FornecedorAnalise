import { attachPriorDocuments } from "./services/certificateHistory.js";
import { certificatesService } from "./services/certificatesService.js";
import { withBilling } from "./services/infosimplesClient.js";
import type { Express } from "express";
import { createServer, type Server } from "http";
import crypto from "node:crypto";
import { storage } from "./storage.js";
import { setupAuth, isAuthenticated, sanitizeUser } from "./auth.js";
import { cnpjService } from "./services/cnpjService.js";
import { scoringService } from "./services/scoringService.js";
import { reportService } from "./services/reportService.js";
import { marketDataService } from "./services/marketDataService.js";
import { NotificationService } from "./services/notificationService.js";
import { db, ensureSchemaColumns } from "./db.js";
import { insertValidationSchema, insertSupplierSchema, activityLogs, validations } from "../shared/schema.js";
import { PLANS, hasActivePlan } from "../shared/plans.js";
import { z } from "zod";
import { adminAuthRouter } from "./adminAuth.js";
import { adminRoutes } from "./adminRoutes.js";
import { integrationRoutes } from "./integrationRoutes.js";
import { publicApiV1Routes } from "./publicApiV1Routes.js";
import { dispatchValidationEvents } from "./services/integrationDispatcher.js";
import { categorizeByCNAE } from "./utils/cnae.js";
import { pagarmeService } from "./services/pagarmeService.js";
import { eq } from "drizzle-orm";

export async function registerRoutes(app: Express): Promise<Server> {
  await ensureSchemaColumns();

  // Auth middleware
  await setupAuth(app);

  // Helper function to check authentication
  const requireAuth = (req: any, res: any, next: any) => {
    if (req.isAuthenticated && req.isAuthenticated()) {
      return next();
    }
    return res.status(401).json({ message: "Unauthorized" });
  };

  const requireActivePlan = async (req: any, res: any, next: any) => {
    const user = await storage.getUser(req.session.userId);
    if (!user) {
      return res.status(401).json({ message: "Não autorizado" });
    }
    if (user.approvalStatus === "pending") {
      return res.status(403).json({
        message: "Seu cadastro está aguardando aprovação do administrador.",
        code: "PENDING_APPROVAL",
      });
    }
    if (user.approvalStatus === "rejected") {
      return res.status(403).json({
        message: "Seu cadastro não foi aprovado. Entre em contato com o suporte.",
        code: "REJECTED",
      });
    }
    if (user.mustChangePassword) {
      return res.status(403).json({
        message: "Altere sua senha provisória antes de acessar o sistema.",
        code: "PASSWORD_CHANGE_REQUIRED",
      });
    }
    if (!hasActivePlan(user.plan)) {
      return res.status(403).json({
        message: "Escolha e ative um plano para acessar o sistema",
        code: "PLAN_REQUIRED",
      });
    }
    req.activeUser = user;
    return next();
  };

  // CNPJ validation route
  app.post("/api/validate", isAuthenticated, requireActivePlan, async (req: any, res) => {
    let quotaReserved = false;
    const userId = req.session.userId;
    try {
      const { cnpj, analysisType = 'complete' } = req.body;

      if (!cnpj) {
        return res.status(400).json({ message: "CNPJ is required" });
      }

      // Check and atomically reserve monthly usage slot before calling external APIs
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(401).json({ message: "Usuário não autenticado" });
      }

      const reservedUser = await storage.reserveApiUsage(userId);
      if (!reservedUser) {
        return res.status(403).json({
          message: "Limite mensal de consultas excedido",
          code: "LIMIT_EXCEEDED",
          current: user.apiUsage ?? 0,
          limit: user.apiLimit ?? 0
        });
      }
      quotaReserved = true;

      console.log(`Validating CNPJ: ${cnpj} for user: ${userId} (mode: ${analysisType})`);

      // Get supplier data (always needed)
      const supplierData = await cnpjService.getSupplierData(cnpj);

      // For quick analysis, skip heavy data sources (financial, certificates, legal, compliance)
      const analysis = analysisType === 'quick'
        ? await cnpjService.getQuickAnalysis(cnpj, supplierData)
        : await cnpjService.getComprehensiveAnalysis(cnpj, supplierData);

      // Calculate risk score
      const score = scoringService.calculateRiskScore(supplierData as any, analysis);

      // Determine category based on CNAE
      const category = categorizeByCNAE(supplierData.cnaeCode);

      // Fetch market data logic moved below supplier lookup

      // Create or update supplier
      const supplierSchema = insertSupplierSchema.parse({
        cnpj: cnpj.replace(/\D/g, ''),
        companyName: supplierData.companyName,
        tradeName: supplierData.tradeName,
        legalStatus: supplierData.legalStatus,
        legalSituation: supplierData.legalSituation,
        companySize: supplierData.companySize,
        cnaeCode: supplierData.cnaeCode,
        cnaeDescription: supplierData.cnaeDescription,
        openingDate: supplierData.openingDate,
        shareCapital: supplierData.shareCapital?.toString() || '0',
        address: supplierData.address,
        city: supplierData.city,
        state: supplierData.state,
        zipCode: supplierData.zipCode,
        phone: supplierData.phone,
        email: supplierData.email,
      });

      let supplier = await storage.getSupplierByCnpj(cnpj.replace(/\D/g, ''));

      // Fetch market data for listed companies
      console.log(`🔍 [DEBUG] Calling marketDataService for ${supplierData.companyName}`);
      console.log(`🔍 [DEBUG] Legal Nature: ${supplierData.naturezaJuridica}`);
      const marketData = await marketDataService.getMarketData(
        supplierData.companyName,
        cnpj,
        supplierData.naturezaJuridica,
        supplier?.ticker || undefined
      );
      console.log(`🔍 [DEBUG] marketData result: ${marketData ? JSON.stringify(marketData) : 'NULL'}`);

      if (supplier) {
        supplier = await storage.updateSupplier(supplier.id, {
          ...supplierSchema,
          legalNature: supplierData.naturezaJuridica,
          ticker: marketData?.ticker || supplier.ticker,
        });
      } else {
        supplier = await storage.createSupplier({
          ...supplierSchema,
          legalNature: supplierData.naturezaJuridica,
          ticker: marketData?.ticker || undefined,
        });
      }

      // Replace partners cleanly (deduplicated by name) to avoid duplicates on revalidation
      const seenPartnerNames = new Set<string>();
      const partnerRecords = (supplierData.partners || [])
        .filter((partnerData) => {
          const normalized = (partnerData.name || "").trim().toUpperCase();
          if (!normalized || seenPartnerNames.has(normalized)) return false;
          seenPartnerNames.add(normalized);
          return true;
        })
        .map((partnerData) => ({
          supplierId: supplier.id,
          name: partnerData.name,
          cpfCnpj: partnerData.cpfCnpj,
          qualification: partnerData.qualification,
          sharePercentage: partnerData.sharePercentage?.toString(),
          entryDate: partnerData.entryDate,
        }));
      await storage.replacePartnersForSupplier(supplier.id, partnerRecords);

      // Determine validation status
      const status = scoringService.classification(score, analysis);

      // Create validation record
      const validation = await storage.createValidation({
        userId,
        supplierId: supplier.id,
        score,
        status,
        category: category || 'general',
        analysisType: analysisType || 'complete',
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

      // Log success in activity logs
      await db.insert(activityLogs).values({
        userId,
        action: 'validation_success',
        resource: 'validation',
        resourceId: validation.id,
        details: { cnpj, score, status }
      });

      // Create alert if score is low and send notifications
      if (score < 50) {
        try {
          // Create alert in database
          const alert = await storage.createAlert({
            userId,
            supplierId: supplier.id,
            validationId: validation.id,
            type: 'score_drop',
            severity: score < 30 ? 'critical' : 'high',
            title: `Score Baixo: ${supplier.companyName}`,
            description: `O fornecedor ${supplier.companyName} recebeu um score de ${score}%, indicando alto risco. Recomenda-se revisão detalhada.`,
          });

          // Get user data for notifications
          const user = await storage.getUser(userId);
          if (user && (user.emailNotifications || user.whatsappNotifications)) {
            // Send notifications
            await NotificationService.sendAlert(user, {
              title: `Score Baixo: ${supplier.companyName}`,
              description: `O fornecedor ${supplier.companyName} (CNPJ: ${supplier.cnpj}) recebeu um score de ${score}%, indicando alto risco. Acesse o sistema para revisar os detalhes.`,
              severity: score < 30 ? 'critical' : 'high',
              supplierName: supplier.companyName,
            });
          }
        } catch (alertError) {
          console.error('Failed to create alert or send notifications:', alertError);
          // Don't fail the validation if alert creation fails
        }
      }

      // Get partners for response
      const partners = await storage.getPartnersBySupplier(supplier.id);

      await attachPriorDocuments(validation).catch(() => console.warn("Histórico de certidões indisponível"));
      dispatchValidationEvents(userId, validation, supplier, partners).catch((err) =>
        console.error("Integration dispatch error:", err)
      );

      res.json({
        validation,
        supplier,
        partners,
        analysis: {
          score,
          status,
          ...analysis,
        },
      });

    } catch (error) {
      if (quotaReserved && userId) {
        await storage.releaseApiUsage(userId).catch(() => {});
      }
      console.error("Validation error:", error);

      // Log failure in activity logs
      try {
        const userId = req.session.userId;
        if (userId) {
          await db.insert(activityLogs).values({
            userId,
            action: 'validation_error',
            resource: 'validation',
            details: {
              error: error instanceof Error ? error.message : String(error),
              cnpj: req.body?.cnpj,
              analysisType: req.body?.analysisType
            }
          });
        }
      } catch (logError) {
        console.error("Failed to log validation error:", logError);
      }

      res.status(500).json({
        message: error instanceof Error ? error.message : "Validation failed"
      });
    }
  });

  // Get validation history
  app.get("/api/validations", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const {
        page = 1,
        limit = 10,
        search,
        status,
        dateFrom,
        dateTo
      } = req.query;

      const offset = (parseInt(page) - 1) * parseInt(limit);

      const validations = await storage.getValidationsWithSuppliers(userId, {
        search,
        status,
        dateFrom,
        dateTo,
        limit: parseInt(limit),
        offset,
      });

      res.json(validations);
    } catch (error) {
      console.error("Error fetching validations:", error);
      res.status(500).json({ message: "Failed to fetch validations" });
    }
  });

  // Export all validations as a single consolidated PDF (MUST be before /:id route)
  app.get("/api/validations/consolidated-export", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { analysisType } = req.query;

      const validations = await storage.getValidationsWithSuppliers(userId, { limit: 200 });

      const filtered = !analysisType || analysisType === 'all'
        ? validations
        : (validations as any[]).filter((v: any) => v.validation?.analysisType === analysisType);

      if (!filtered || filtered.length === 0) {
        return res.status(404).json({ message: "Nenhuma validação encontrada" });
      }

      const records = await Promise.all(
        (filtered as any[]).map(async (item: any) => {
          const partners = item.validation?.supplierId
            ? await storage.getPartnersBySupplier(item.validation.supplierId)
            : [];
          return { validation: item.validation, supplier: item.supplier || null, partners };
        })
      );

      const { reportService } = await import("./services/reportService.js");
      const pdfBuffer = await reportService.generateConsolidatedPDF(records);

      const date = new Date().toISOString().split('T')[0];
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', pdfBuffer.length);
      res.setHeader('Content-Disposition', `attachment; filename="relatorio-consolidado-fornecedores-${date}.pdf"`);
      res.send(pdfBuffer);

    } catch (error) {
      console.error("Error exporting consolidated PDF:", error);
      res.status(500).json({ message: "Failed to export consolidated PDF" });
    }
  });

  const activeCertificates = new Set<string>();
  app.post("/api/validations/:id/certificates/:key", isAuthenticated, requireActivePlan, async (req: any, res) => {
    const userId = req.session.userId;
    const key = z.enum(["federal", "state", "municipal", "labor", "fgts"]).safeParse(req.params.key);
    if (!key.success) return res.status(400).json({ message: "Certidão inválida" });
    if (activeCertificates.has(userId)) return res.status(409).json({ message: "Consulta em andamento" });
    activeCertificates.add(userId);
    try {
      const validation = await storage.getValidation(req.params.id);
      if (!validation || validation.userId !== userId || !validation.supplierId || !validation.certificates)
        return res.status(404).json({ message: "Análise não encontrada" });
      const user = await storage.getUser(userId);
      if (!user || (user.apiUsage ?? 0) >= (user.apiLimit ?? 0))
        return res.status(403).json({ message: "Limite de consultas excedido" });
      const supplier = await storage.getSupplier(validation.supplierId);
      if (!supplier) return res.status(404).json({ message: "Fornecedor não encontrado" });
      const { result, usage } = await withBilling(() => certificatesService.single(
        key.data, supplier.cnpj, supplier.city, supplier.state));
      if (usage.requests.length) await storage.incrementApiUsage(userId);
      res.json({ certificate: { ...result, checkedAt: new Date().toISOString() }, cost: usage.cents / 100 });
    } catch {
      res.status(502).json({ message: "O órgão não respondeu. O resultado original foi mantido." });
    } finally { activeCertificates.delete(userId); }
  });

  // Get specific validation
  app.get("/api/validations/:id", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { id } = req.params;

      const validation = await storage.getValidation(id);
      if (!validation || validation.userId !== userId) {
        return res.status(404).json({ message: "Validation not found" });
      }

      const supplier = await storage.getSupplier(validation.supplierId!);
      await attachPriorDocuments(validation).catch(() => console.warn("Histórico de certidões indisponível"));
      const partners = await storage.getPartnersBySupplier(validation.supplierId!);

      res.json({
        validation,
        supplier,
        partners,
      });
    } catch (error) {
      console.error("Error fetching validation:", error);
      res.status(500).json({ message: "Failed to fetch validation" });
    }
  });

  // Export validation as PDF
  app.get("/api/validations/:id/export", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { id } = req.params;

      // Get validation data
      const validation = await storage.getValidation(id);
      if (!validation || validation.userId !== userId) {
        return res.status(404).json({ message: "Validation not found" });
      }

      const supplier = await storage.getSupplier(validation.supplierId!) || null;
      await attachPriorDocuments(validation).catch(() => console.warn("Histórico de certidões indisponível"));
      const partners = await storage.getPartnersBySupplier(validation.supplierId!);

      // Generate PDF
      const { reportService } = await import("./services/reportService.js");
      const pdfBuffer = await reportService.generatePDF({
        validation,
        supplier,
        partners
      });

      // Set headers for PDF download
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', pdfBuffer.length);
      res.setHeader('Content-Disposition', `attachment; filename="relatorio-${supplier?.companyName || 'fornecedor'}-${new Date().toISOString().split('T')[0]}.pdf"`);

      // Send PDF
      res.send(pdfBuffer);

    } catch (error) {
      console.error("Error exporting validation PDF:", error);
      res.status(500).json({ message: "Failed to export validation PDF" });
    }
  });

  // Dashboard statistics
  app.get("/api/dashboard/stats", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const stats = await storage.getUserStats(userId);
      res.json(stats);
    } catch (error) {
      console.error("Error fetching dashboard stats:", error);
      res.status(500).json({ message: "Failed to fetch dashboard stats" });
    }
  });

  // Score distribution
  app.get("/api/dashboard/score-distribution", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const distribution = await storage.getScoreDistribution(userId);
      res.json(distribution);
    } catch (error) {
      console.error("Error fetching score distribution:", error);
      res.status(500).json({ message: "Failed to fetch score distribution" });
    }
  });

  // Get recent validations for dashboard
  app.get("/api/dashboard/recent", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const validations = await storage.getValidationsWithSuppliers(userId, { limit: 5 });
      res.json(validations);
    } catch (error) {
      console.error("Error fetching recent validations:", error);
      res.status(500).json({ message: "Failed to fetch recent validations" });
    }
  });

  // Get alerts
  app.get("/api/alerts", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { unread } = req.query;
      const alerts = await storage.getAlertsByUser(userId, unread === 'true');
      res.json(alerts);
    } catch (error) {
      console.error("Error fetching alerts:", error);
      res.status(500).json({ message: "Failed to fetch alerts" });
    }
  });

  // Mark alert as read
  app.patch("/api/alerts/:id/read", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const { id } = req.params;
      const userId = req.session.userId;
      const alert = await storage.markAlertAsRead(id, userId);
      if (!alert) {
        return res.status(404).json({ message: "Alerta não encontrado" });
      }
      res.json(alert);
    } catch (error) {
      console.error("Error marking alert as read:", error);
      res.status(500).json({ message: "Failed to mark alert as read" });
    }
  });

  // Update user settings (strict allowlist prevents mass assignment of plan/isAdmin/limits)
  const updateUserAllowlistSchema = z.object({
    firstName: z.string().trim().max(100).optional(),
    lastName: z.string().trim().max(100).optional(),
    document: z.string().trim().max(32).optional().nullable(),
    phone: z.string().trim().max(32).optional().nullable(),
    state: z.string().trim().max(16).optional().nullable(),
    city: z.string().trim().max(100).optional().nullable(),
    notificationsEnabled: z.boolean().optional(),
    autoRefreshEnabled: z.boolean().optional(),
    monitoringFrequency: z.enum(["daily", "weekly", "monthly"]).optional(),
    emailNotifications: z.boolean().optional(),
    whatsappNotifications: z.boolean().optional(),
    notificationEmail: z.string().trim().email().optional().nullable().or(z.literal("")),
    whatsappNumber: z.string().trim().max(32).optional().nullable(),
  });

  app.patch("/api/users/:id", isAuthenticated, async (req: any, res) => {
    const { id } = req.params;
    const userId = req.session.userId;

    // Ensure user can only update their own settings
    if (id !== userId) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    try {
      const parsed = updateUserAllowlistSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Dados inválidos", errors: parsed.error.flatten() });
      }

      const updates: Record<string, any> = { ...parsed.data };
      if (updates.notificationEmail === "") {
        updates.notificationEmail = null;
      }

      const user = await storage.updateUser(id, updates);
      res.json(sanitizeUser(user));
    } catch (error) {
      console.error("Error updating user settings:", error);
      res.status(500).json({ error: "Failed to update user settings" });
    }
  });

  // Downgrade to free plan only; paid upgrades require verified checkout
  app.post("/api/upgrade", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { plan } = req.body;

      if (!plan || !PLANS[plan as keyof typeof PLANS]) {
        return res.status(400).json({ message: "Plano inválido" });
      }

      const planInfo = PLANS[plan as keyof typeof PLANS];
      if (planInfo.price > 0) {
        return res.status(403).json({
          message: "Upgrade de plano pago requer confirmação de pagamento via /api/checkout",
        });
      }

      const updatedUser = await storage.updateUser(userId, {
        plan: plan as any,
        apiLimit: planInfo.limit,
        planUpdatedAt: new Date(),
        updatedAt: new Date()
      });

      console.log(`User ${userId} switched to free plan (${plan}). Limit: ${planInfo.limit}`);
      res.json(sanitizeUser(updatedUser));
    } catch (error) {
      console.error("Error upgrading plan:", error);
      res.status(500).json({ message: "Erro ao alterar plano" });
    }
  });

  // Pagar.me Checkout
  app.post("/api/checkout", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { plan, paymentMethod, cardToken, cardData, customer } = req.body;

      console.log(`[CHECKOUT ROUTE] User: ${userId}, Plan: ${plan}, Method: ${paymentMethod}`);

      if (!plan || !PLANS[plan as keyof typeof PLANS]) {
        return res.status(400).json({ message: "Plano inválido" });
      }

      const planInfo = PLANS[plan as keyof typeof PLANS];
      const user = await storage.getUser(userId);

      if (!user) {
        return res.status(404).json({ message: "Usuário não encontrado" });
      }

      // Validate and sanitize customer data
      const customerCpf = (customer?.cpf || user.document || '').replace(/\D/g, '');
      const customerName = (customer?.name || user.firstName || 'Cliente e-Supplier').trim();

      // Email is required by Pagar.me API, use valid fallback if user email is missing/invalid
      let customerEmail = user.email || 'cliente@e-supplier.com.br';
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (!emailRegex.test(customerEmail)) {
        console.warn('[CHECKOUT] Invalid user email, using fallback:', customerEmail);
        // Generate unique email for this transaction
        customerEmail = `cliente${Date.now()}@e-supplier.com.br`;
      }

      console.log('[CHECKOUT] Customer data:', {
        email: customerEmail,
        name: customerName,
        cpf: customerCpf,
        hasUser: !!user,
        paymentMethod
      });

      const order = await pagarmeService.createOrder({
        amount: planInfo.price * 100, // Pagar.me uses cents
        paymentMethod,
        customer: {
          name: customerName,
          email: customerEmail,
          cpf: customerCpf,
          phone: user.phone || (customer as any)?.phone,
          address: {
            city: user.city || (customer as any)?.address?.city,
            state: user.state || (customer as any)?.address?.state,
          }
        },
        cardToken,
        cardData,
        metadata: {
          userId: userId.toString(),
          plan: plan,
          planName: planInfo.name,
        }
      });

      // Check if order has failed status and return error details
      const charge = order.charges?.[0] as any;
      const lastTx = charge?.lastTransaction || charge?.last_transaction;

      if (order.status === 'failed' && lastTx) {
        const gatewayError = lastTx.gatewayResponse?.errors?.[0]?.message ||
          (lastTx as any).gateway_code ||
          'Erro ao processar transação';

        return res.status(400).json({
          message: "O pagamento foi recusado",
          error: gatewayError,
          order: order
        });
      }

      // Update user plan ONLY if payment was successful (paid)
      // For PIX, wait for webhook confirmation before upgrading
      if (order.status === 'paid') {
        console.log(`[CHECKOUT] Payment successful! Updating user ${userId} to plan ${plan}`);

        await storage.updateUser(userId, {
          plan: plan as any,
          apiLimit: planInfo.limit,
          apiUsage: 0,
          planUpdatedAt: new Date()
        });

        console.log(`[CHECKOUT] User ${userId} plan updated to ${plan}`);
      } else if (paymentMethod === 'pix' && order.status === 'pending') {
        console.log(`[CHECKOUT] PIX payment pending. Waiting for webhook confirmation for order ${order.id}`);
        // Store the pending order for later webhook processing
        // You could create a pending_payments table to track these
      }

      res.json(order);
    } catch (error: any) {
      console.error("Checkout error:", error);
      console.error("Error response data:", JSON.stringify(error?.response?.data, null, 2));

      const errorData = error?.response?.data || error;
      let errorMessage = "Erro ao processar pagamento. Verifique os dados e tente novamente.";

      // Extract specific error messages from Pagar.me response
      if (errorData?.errors) {
        const pagarmeErrors = Array.isArray(errorData.errors)
          ? errorData.errors.map((e: any) => e.message || e).join(', ')
          : errorData.errors;
        errorMessage = pagarmeErrors;
      } else if (errorData?.message) {
        errorMessage = errorData.message;
      } else if (error.message) {
        errorMessage = error.message;
      }

      res.status(500).json({
        message: errorMessage,
        error: errorData,
        debug: {
          errorType: error.constructor.name,
          hasResponseData: !!error?.response?.data,
          fullError: process.env.NODE_ENV === 'development' ? error : undefined
        }
      });
    }
  });

  // Get Order Status and update user plan if paid
  app.get("/api/checkout/order/:id", isAuthenticated, async (req: any, res) => {
    try {
      const { id } = req.params;
      const userId = req.session.userId;

      const order = await pagarmeService.getOrder(id);
      const metadata = (order.metadata || {}) as Record<string, any>;

      if (!metadata.userId || String(metadata.userId) !== String(userId)) {
        return res.status(403).json({ message: "Pedido não pertence ao usuário autenticado" });
      }

      // If order is paid and user plan not updated yet, update it
      if (order.status === 'paid' && metadata) {
        const plan = metadata.plan;

        if (plan && userId) {
          const user = await storage.getUser(userId);
          const planInfo = PLANS[plan as keyof typeof PLANS];

          // Only update if plan is different (avoid duplicate updates)
          if (user && user.plan !== plan && planInfo) {
            console.log(`[ORDER-STATUS] Updating user ${userId} to plan ${plan} after PIX payment`);

            await storage.updateUser(userId, {
              plan: plan as any,
              apiLimit: planInfo.limit,
              apiUsage: 0,
              planUpdatedAt: new Date()
            });

            console.log(`[ORDER-STATUS] User plan updated successfully`);
          }
        }
      }

      res.json(order);
    } catch (error: any) {
      console.error('[ORDER-STATUS] Error:', error);
      res.status(500).json({ message: "Erro ao buscar status do pedido" });
    }
  });

  // Pagar.me Webhook endpoint for payment confirmations
  app.post("/api/webhooks/pagarme", async (req: any, res) => {
    try {
      const webhookSecret = (process.env.PAGARME_WEBHOOK_SECRET || '').trim();
      if (!webhookSecret) {
        console.error('[WEBHOOK] PAGARME_WEBHOOK_SECRET is not configured');
        return res.status(503).json({ message: "Webhook verification not configured" });
      }

      const signatureHeader = String(
        req.headers['x-hub-signature-256'] ||
        req.headers['x-pagarme-signature'] ||
        req.headers['x-webhook-secret'] ||
        ''
      ).trim();

      if (!signatureHeader) {
        return res.status(401).json({ message: "Missing webhook signature" });
      }

      const rawPayload = JSON.stringify(req.body || {});
      const expectedHmac = crypto
        .createHmac('sha256', webhookSecret)
        .update(rawPayload)
        .digest('hex');
      const normalizedSig = signatureHeader.replace(/^sha256=/i, '');

      const matchesHmac =
        normalizedSig.length === expectedHmac.length &&
        crypto.timingSafeEqual(Buffer.from(normalizedSig), Buffer.from(expectedHmac));
      const matchesSharedSecret =
        signatureHeader.length === webhookSecret.length &&
        crypto.timingSafeEqual(Buffer.from(signatureHeader), Buffer.from(webhookSecret));

      if (!matchesHmac && !matchesSharedSecret) {
        return res.status(401).json({ message: "Invalid webhook signature" });
      }

      const event = req.body;
      console.log('[WEBHOOK] Verified Pagar.me webhook event:', event?.type);

      // Validate webhook payload
      if (!event || !event.type) {
        return res.status(400).json({ message: "Invalid webhook payload" });
      }

      // Handle order paid event
      if (event.type === 'order.paid' || event.type === 'charge.paid') {
        const order = event.data;
        const orderId = order.id;
        const orderCode = order.code;
        const metadata = order.metadata || {};

        console.log(`[WEBHOOK] Payment confirmed for order ${orderId} (${orderCode})`);
        console.log(`[WEBHOOK] Metadata:`, JSON.stringify(metadata, null, 2));

        // Extract userId and plan from metadata
        const userId = metadata.userId;
        const plan = metadata.plan;

        if (userId && plan) {
          try {
            const planInfo = PLANS[plan as keyof typeof PLANS];
            if (planInfo) {
              await storage.updateUser(userId, {
                plan: plan as any,
                apiLimit: planInfo.limit,
                apiUsage: 0,
                planUpdatedAt: new Date()
              });

              console.log(`[WEBHOOK] User ${userId} plan upgraded to ${plan} via PIX payment`);

              // Log success in activity logs
              await db.insert(activityLogs).values({
                userId,
                action: 'plan_upgrade_pix',
                resource: 'payment',
                resourceId: orderId,
                details: { plan, orderId, orderCode }
              });
            }
          } catch (error) {
            console.error(`[WEBHOOK] Error upgrading user plan:`, error);
            return res.status(500).json({ message: "Failed to upgrade plan" });
          }
        } else {
          console.log(`[WEBHOOK] Missing userId or plan in metadata`);
        }

        res.status(200).json({ message: "Webhook processed" });
      } else {
        console.log(`[WEBHOOK] Ignoring event type: ${event.type}`);
        res.status(200).json({ message: "Event ignored" });
      }
    } catch (error: any) {
      console.error("[WEBHOOK] Error processing webhook:", error);
      res.status(500).json({ message: "Webhook processing failed" });
    }
  });

  // Monitoring status endpoint
  app.get("/api/monitoring/status", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const { MonitoringService } = await import("./services/monitoringService.js");
      const status = MonitoringService.getStatus();
      res.json(status);
    } catch (error) {
      console.error("Error getting monitoring status:", error);
      res.status(500).json({ message: "Failed to get monitoring status" });
    }
  });

  // Manual monitoring check endpoint (for testing)
  app.post("/api/monitoring/check", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const { MonitoringService } = await import("./services/monitoringService.js");
      await MonitoringService.runManualCheck();
      res.json({ message: "Manual monitoring check completed" });
    } catch (error) {
      console.error("Error running manual monitoring check:", error);
      res.status(500).json({ message: "Failed to run manual monitoring check" });
    }
  });

  // Toggle monitoring state on a validation
  app.patch("/api/validations/:id/monitoring", isAuthenticated, requireActivePlan, async (req: any, res) => {
    try {
      const userId = req.session.userId;
      const { id } = req.params;
      const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Parâmetro 'enabled' inválido" });
      }

      const existing = await storage.getValidation(id);
      if (!existing || existing.userId !== userId) {
        return res.status(404).json({ message: "Validação não encontrada" });
      }

      const nextCheck = parsed.data.enabled
        ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
        : null;

      const [updated] = await db
        .update(validations)
        .set({
          monitoringEnabled: parsed.data.enabled,
          nextCheck,
          updatedAt: new Date(),
        })
        .where(eq(validations.id, id))
        .returning({
          id: validations.id,
          monitoringEnabled: validations.monitoringEnabled,
          nextCheck: validations.nextCheck,
        });

      res.json(updated);
    } catch (error) {
      console.error("Error updating validation monitoring:", error);
      res.status(500).json({ message: "Failed to update monitoring state" });
    }
  });

  // Integration management & Public API v1 routes
  app.use(integrationRoutes);
  app.use(publicApiV1Routes);

  // Admin authentication routes
  app.use(adminAuthRouter);

  // Admin panel routes
  app.use(adminRoutes);

  const httpServer = createServer(app);
  return httpServer;

}
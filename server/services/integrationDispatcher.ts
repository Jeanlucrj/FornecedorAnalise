import crypto from "node:crypto";
import axios from "axios";
import { eq, and } from "drizzle-orm";
import { db } from "../db.js";
import {
  webhookEndpoints,
  webhookDeliveries,
  erpIntegrations,
  erpSyncLogs,
  type WebhookEndpoint,
  type ErpIntegration,
  type Validation,
  type Supplier,
  type Partner,
} from "../../shared/schema.js";
import {
  decryptSecretObject,
  signWebhookPayload,
  validateExternalUrl,
} from "./cryptoService.js";
import { formatPayloadForProfile, pushToErp } from "./erpConnectors.js";

export async function sendWebhook(
  endpoint: WebhookEndpoint,
  event: string,
  validation: Validation,
  supplier: Supplier,
  partners: Partner[]
) {
  const start = Date.now();
  const payload = formatPayloadForProfile(
    endpoint.payloadFormat || "standard",
    validation,
    supplier,
    partners,
    undefined,
    { event }
  );

  const check = validateExternalUrl(endpoint.url);
  if (!check.valid) {
    const [delivery] = await db
      .insert(webhookDeliveries)
      .values({
        webhookId: endpoint.id,
        userId: endpoint.userId,
        event,
        payload,
        status: "failed",
        errorMessage: check.reason || "URL inválida",
        durationMs: Date.now() - start,
      })
      .returning();
    return delivery;
  }

  const secretData = decryptSecretObject(endpoint.signingSecret);
  const rawSecret = secretData.secret || endpoint.signingSecret;
  const serialized = JSON.stringify(payload);
  const signature = signWebhookPayload(serialized, rawSecret);
  const deliveryId = crypto.randomUUID();
  const timestamp = Math.floor(Date.now() / 1000).toString();

  let status: "success" | "failed" = "failed";
  let httpStatus: number | undefined;
  let responseBody: string | undefined;
  let errorMessage: string | undefined;

  try {
    const res = await axios.post(endpoint.url, serialized, {
      timeout: 8000,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "FornecedorFlow-Webhook/1.0",
        "X-FornecedorFlow-Event": event,
        "X-FornecedorFlow-Delivery": deliveryId,
        "X-FornecedorFlow-Timestamp": timestamp,
        "X-FornecedorFlow-Signature": signature,
      },
      validateStatus: () => true,
    });

    httpStatus = res.status;
    responseBody = (
      typeof res.data === "string" ? res.data : JSON.stringify(res.data || {})
    ).slice(0, 2000);
    status = res.status >= 200 && res.status < 300 ? "success" : "failed";
    if (status === "failed") {
      errorMessage = `Endpoint respondeu com HTTP ${res.status}`;
    }
  } catch (error: any) {
    httpStatus = error?.response?.status;
    errorMessage = error?.message || "Erro de conexão ao disparar webhook";
  }

  const durationMs = Date.now() - start;

  const [delivery] = await db
    .insert(webhookDeliveries)
    .values({
      webhookId: endpoint.id,
      userId: endpoint.userId,
      event,
      payload,
      status,
      httpStatus,
      responseBody,
      errorMessage,
      durationMs,
    })
    .returning();

  await db
    .update(webhookEndpoints)
    .set({ lastTriggeredAt: new Date(), updatedAt: new Date() })
    .where(eq(webhookEndpoints.id, endpoint.id));

  return delivery;
}

export async function executeErpPush(
  integration: ErpIntegration,
  validation: Validation,
  supplier: Supplier,
  partners: Partner[]
) {
  const secrets = decryptSecretObject(integration.encryptedSecrets);
  const result = await pushToErp(integration, secrets, validation, supplier, partners);

  const [log] = await db
    .insert(erpSyncLogs)
    .values({
      integrationId: integration.id,
      userId: integration.userId,
      validationId: validation.id,
      supplierId: supplier.id,
      provider: integration.provider,
      status: result.ok ? "success" : "failed",
      httpStatus: result.httpStatus,
      requestPayload: result.requestPayload,
      responseBody: result.responseBody,
      errorMessage: result.errorMessage,
      durationMs: result.durationMs,
    })
    .returning();

  await db
    .update(erpIntegrations)
    .set({
      lastSyncAt: new Date(),
      lastStatus: result.ok ? "success" : "failed",
      updatedAt: new Date(),
    })
    .where(eq(erpIntegrations.id, integration.id));

  return { log, result };
}

export async function dispatchValidationEvents(
  userId: string,
  validation: Validation,
  supplier: Supplier,
  partners: Partner[]
) {
  try {
    const activeWebhooks = await db
      .select()
      .from(webhookEndpoints)
      .where(and(eq(webhookEndpoints.userId, userId), eq(webhookEndpoints.isActive, true)));

    const eventsToEmit = ["validation.completed"];
    if (validation.score < 50) {
      eventsToEmit.push("supplier.risk_alert");
    }

    for (const endpoint of activeWebhooks) {
      const subscribed = Array.isArray(endpoint.events) ? endpoint.events : ["validation.completed"];
      for (const evt of eventsToEmit) {
        if (subscribed.includes(evt)) {
          await sendWebhook(endpoint, evt, validation, supplier, partners);
        }
      }
    }

    const autoErps = await db
      .select()
      .from(erpIntegrations)
      .where(
        and(
          eq(erpIntegrations.userId, userId),
          eq(erpIntegrations.isActive, true),
          eq(erpIntegrations.autoSync, true)
        )
      );

    for (const erp of autoErps) {
      await executeErpPush(erp, validation, supplier, partners);
    }
  } catch (error) {
    console.error("[INTEGRATION-DISPATCH] Error dispatching validation events:", error);
  }
}

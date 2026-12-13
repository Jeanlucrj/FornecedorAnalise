import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";

function getEncryptionKey(): Buffer {
  const raw =
    process.env.INTEGRATION_ENCRYPTION_KEY ||
    process.env.SESSION_SECRET ||
    "fornecedorflow-local-dev-key";
  return crypto.createHash("sha256").update(raw).digest();
}

export function generateApiKey(): {
  plainKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const randomHex = crypto.randomBytes(32).toString("hex");
  const plainKey = `ff_live_${randomHex}`;
  return {
    plainKey,
    keyPrefix: plainKey.slice(0, 14),
    keyHash: hashApiKey(plainKey),
  };
}

export function hashApiKey(key: string): string {
  return crypto.createHash("sha256").update(key).digest("hex");
}

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString("hex")}`;
}

export function signWebhookPayload(payloadString: string, secret: string): string {
  const digest = crypto
    .createHmac("sha256", secret)
    .update(payloadString)
    .digest("hex");
  return `sha256=${digest}`;
}

export function encryptSecretObject(obj: Record<string, any>): string {
  const iv = crypto.randomBytes(12);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const json = JSON.stringify(obj);
  const encrypted = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecretObject(encoded?: string | null): Record<string, any> {
  if (!encoded) return {};
  try {
    const parts = encoded.split(":");
    if (parts.length !== 3) return {};
    const [ivHex, tagHex, dataHex] = parts;
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, "hex")),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString("utf8"));
  } catch (error) {
    console.error("[CRYPTO] Failed to decrypt secret object:", error);
    return {};
  }
}

export function validateExternalUrl(rawUrl: string): { valid: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: "URL inválida" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { valid: false, reason: "Apenas protocolos http e https são permitidos" };
  }

  const host = parsed.hostname.toLowerCase();

  // Always block cloud metadata endpoints
  if (
    host === "169.254.169.254" ||
    host === "metadata.google.internal" ||
    host === "metadata.goog"
  ) {
    return { valid: false, reason: "Endereço de metadados não permitido" };
  }

  // Block private/loopback ranges in production
  if (process.env.NODE_ENV === "production") {
    const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "::1" || host.startsWith("127.");
    const isPrivateV4 =
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);

    if (isLoopback || isPrivateV4) {
      return { valid: false, reason: "Endereços internos/privados não são permitidos em produção" };
    }
  }

  return { valid: true };
}

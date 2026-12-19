import { AsyncLocalStorage } from 'node:async_hooks';
import axios from 'axios';

type Billing = { cents: number; requests: Array<{ service: string; code: number; cents: number }> };
const billing = new AsyncLocalStorage<Billing>();

export async function withBilling<T>(action: () => Promise<T>) {
  const usage: Billing = { cents: 0, requests: [] };
  const result = await billing.run(usage, action);
  return { result, usage };
}

export interface InfosimplesResponse {
  code: number;
  codeMessage: string;
  errors: string[];
  data: any[];
  siteReceipts: string[];
  price?: string;
  billable?: boolean;
}

export function getInfosimplesToken(): string | null {
  const token = process.env.INFOSIMPLES_API_TOKEN?.trim();
  return token ? token : null;
}

export function hasInfosimplesToken(): boolean {
  return Boolean(getInfosimplesToken());
}

export function isInfosimplesFeatureEnabled(envVar: string): boolean {
  return hasInfosimplesToken() && process.env[envVar] !== 'false';
}

export const TRANSIENT_INFOSIMPLES_CODES = new Set([605, 609, 615, 619]);
const RETRYABLE_AXIOS_CODES = new Set([
  'ECONNABORTED',
  'ETIMEDOUT',
  'ECONNRESET',
  'ERR_NETWORK',
]);

async function executeInfosimplesRequest(
  url: string,
  token: string,
  servicePath: string,
  params: Record<string, any>,
  timeoutSeconds = 45
): Promise<{ result: InfosimplesResponse | null; shouldRetry: boolean }> {
  try {
    const response = await axios.post(
      url,
      {
        token,
        timeout: timeoutSeconds,
        ...params,
      },
      {
        headers: { 'Content-Type': 'application/json' },
        timeout: (timeoutSeconds + 7) * 1000,
      }
    );

    const payload = response.data || {};
    const code = Number(payload.code || 0);
    const codeMessage = String(payload.code_message || '');
    const errors = Array.isArray(payload.errors) ? payload.errors.map(String) : [];
    const header = payload.header || {};
    const billable = header.billable === true || header.billable === 'true';
    const usage = billing.getStore();
    if (usage) {
      const amount = Number(String(header.price ?? 0).replace(',', '.'));
      const cents = billable && Number.isFinite(amount) ? Math.round(amount * 100) : 0;
      usage.cents += cents;
      usage.requests.push({ service: servicePath, code, cents });
    }

    console.log(
      `🔎 Infosimples [${servicePath}] => code=${code} billable=${billable} price=${header.price ?? '0.0'} msg=${codeMessage}`
    );

    const parsed: InfosimplesResponse = {
      code,
      codeMessage,
      errors,
      data: Array.isArray(payload.data) ? payload.data : [],
      siteReceipts: Array.isArray(payload.site_receipts) ? payload.site_receipts : [],
      price: header.price,
      billable,
    };

    const paused = /pausad[ao]/i.test([codeMessage, ...errors].join(" "));
    const shouldRetry = !billable && !paused && TRANSIENT_INFOSIMPLES_CODES.has(code);
    return { result: parsed, shouldRetry };
  } catch (error: any) {
    const axiosCode = String(error?.code || '');
    console.error(
      `❌ Infosimples request failed [${servicePath}]:`,
      error?.response?.status || axiosCode || error?.message || 'Unknown error'
    );
    const shouldRetry = RETRYABLE_AXIOS_CODES.has(axiosCode);
    return { result: null, shouldRetry };
  }
}

export async function callInfosimples(
  servicePath: string,
  params: Record<string, any>
): Promise<InfosimplesResponse | null> {
  const token = getInfosimplesToken();
  if (!token) return null;

  const url = `https://api.infosimples.com/api/v2/consultas/${servicePath}`;
  const firstAttempt = await executeInfosimplesRequest(url, token, servicePath, params, 45);
  if (!firstAttempt.shouldRetry) {
    return firstAttempt.result;
  }

  console.log(`🔁 Infosimples retry [${servicePath}] after transient error...`);
  await new Promise((resolve) => setTimeout(resolve, 1500));

  const secondAttempt = await executeInfosimplesRequest(url, token, servicePath, params, 35);
  return secondAttempt.result ?? firstAttempt.result;
}

export function parseBrOrIsoDate(value?: string | null): Date | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const brMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) {
    const [, dd, mm, yyyy] = brMatch;
    const parsed = new Date(`${yyyy}-${mm}-${dd}T23:59:59Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function evaluateValidityStatus(expiryDate: Date | null): 'valid' | 'expiring' | 'expired' {
  if (!expiryDate) return 'valid';
  const diffMs = expiryDate.getTime() - Date.now();
  if (diffMs < 0) return 'expired';
  if (diffMs <= 15 * 24 * 60 * 60 * 1000) return 'expiring';
  return 'valid';
}

export function extractReceiptUrl(item: any, siteReceipts: string[]): string | undefined {
  const candidates = [
    item?.site_receipt,
    item?.certidao_pdf,
    item?.pdf,
    item?.site_resumo_url,
    ...(siteReceipts || []),
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.startsWith('http')) {
      return candidate;
    }
  }
  return undefined;
}

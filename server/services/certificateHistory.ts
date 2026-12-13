import { and, desc, eq, lt, isNotNull } from "drizzle-orm";
import { db } from "../db.js";
import { validations, type Validation } from "../../shared/schema.js";

// A previous document is separate evidence, never a new response from the issuer.
export async function attachPriorDocuments(row: Validation) {
  if (!row.certificates || !row.userId || !row.supplierId || !row.createdAt) return;
  const certs = row.certificates as Record<string, any>;
  const requests = (row.cadastralStatus as any)?.sourceRequests;
  if (certs.state?.source?.includes("pge-") && Array.isArray(requests) &&
    requests.some(r => r.service?.startsWith("pge/") && r.code === 612))
    certs.state.debtResult = "Sem registros na consulta de dívida ativa estadual.";
  const missing = new Set(["federal","municipal","state","fgts","labor"].filter(k =>
    certs[k]?.status === "unverified" && !certs[k].noDocument));
  if (!missing.size) return;
  const history = await db.select({certificates: validations.certificates, date: validations.createdAt})
    .from(validations).where(and(eq(validations.userId,row.userId),
      eq(validations.supplierId,row.supplierId),lt(validations.createdAt,row.createdAt),
      isNotNull(validations.certificates))).orderBy(desc(validations.createdAt)).limit(30);
  for (const entry of history) {
    for (const key of Array.from(missing)) {
      const prev = (entry.certificates as any)?.[key];
      if (!prev || prev.status === "unverified" || prev.source?.includes("pge-")) continue;
      missing.delete(key);
      if (!["valid","expiring"].includes(prev.status) || !prev.source?.startsWith("infosimples-")
        || !prev.documentNumber || !prev.receiptUrl?.startsWith("https://")
        || !(Date.parse(prev.expiryDate) > Date.now()) || !prev.checkedAt) continue;
      certs[key].previousDocument = {
        checkedAt: prev.checkedAt, expiryDate: prev.expiryDate,
        documentNumber: prev.documentNumber, receiptUrl: prev.receiptUrl, source: prev.source
      };
    }
    if (!missing.size) break;
  }
}

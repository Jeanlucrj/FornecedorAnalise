// Read-only integration test. Uses a stored real analysis, with no new API charges.
import assert from "node:assert/strict";
import "dotenv/config";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db, pool } from "../server/db.js";
import { suppliers, validations } from "../shared/schema.js";
import { storage } from "../server/storage.js";
import { scoringService } from "../server/services/scoringService.js";
import { deriveDecision } from "../server/services/erpConnectors.js";
import { attachPriorDocuments } from "../server/services/certificateHistory.js";

try {
  const [record] = await db.select({ validation: validations, supplier: suppliers })
    .from(validations).innerJoin(suppliers, eq(validations.supplierId, suppliers.id))
    .where(and(eq(suppliers.cnpj, "02351877000152"),
      isNotNull(validations.certificates)))
    .orderBy(desc(validations.createdAt)).limit(1);
  assert.ok(record, "Análise real da LWSA com certidões não encontrada");
  const validation = await storage.getValidation(record.validation.id);
  assert.ok(validation);
  await attachPriorDocuments(validation);
  assert.equal(validation.status, "attention");
  const score = scoringService.calculateRiskScore(record.supplier, validation);
  const assessment = (validation.cadastralStatus as any).assessment;
  assert.equal(assessment.reviewRegistration, true);
  assert.ok(!assessment.cap);
  const total = assessment.components.reduce((sum: number, item: any) => sum + item.points, 0);
  assert.equal(score, Math.round(total));
  assert.equal(assessment.components.find((item: any) => item.label === 'Cadastro').deduction, 0);
  const status = scoringService.classification(score, validation);
  assert.equal(status, "attention");
  assert.equal(deriveDecision(score, status), "review");
  for (const cert of Object.values<any>(validation.certificates ?? {})) {
    if (cert.previousDocument) {
      assert.ok(Date.parse(cert.previousDocument.expiryDate) > Date.now());
      assert.ok(cert.previousDocument.receiptUrl.startsWith("https://"));
      assert.equal(cert.status, "unverified");
    }
  }
  console.log("LWSA", score, status);
} finally {
  await pool.end();
}

// Manual integration check. No database writes. Paid integrations require explicit opt-in.
import assert from "node:assert/strict";
import { cnpjService } from "../server/services/cnpjService.js";
import { scoringService } from "../server/services/scoringService.js";
import { deriveDecision } from "../server/services/erpConnectors.js";

const id = "00776574000660";
if (process.env.INFOSIMPLES_API_TOKEN && !process.argv.includes("--paid")) {
  throw new Error("Use --paid para autorizar a cobrança da Infosimples.");
}
const supplier = await cnpjService.getSupplierData(id);
assert.match(supplier.companyName, /AMERICANAS/i);
assert.equal(supplier.openingDate?.toISOString().slice(0, 10), "2007-03-14");
assert.equal(supplier.legalStatus, "ATIVA");

const quick = await cnpjService.getQuickAnalysis(id, supplier);
const full = await cnpjService.getComprehensiveAnalysis(id, supplier);
for (const analysis of [quick, full]) {
  const score = scoringService.calculateRiskScore(supplier as any, analysis);
  const status = scoringService.classification(score, analysis);
  const assessment = analysis.cadastralStatus.assessment;
  assert.ok(Number.isFinite(score) && score >= 0 && score <= 100);
  assert.ok(assessment.coverage >= 0 && assessment.coverage <= 100);
  if (assessment.incomplete) {
    assert.notEqual(status, "approved");
    assert.notEqual(deriveDecision(score, status), "approve");
  }
  console.log(analysis.dataSource, status, assessment.coverage, analysis.apiCost);
}
assert.equal(quick.apiCost, 0);
assert.equal(full.apiCost, full.cadastralStatus.sourceRequests.reduce(
  (sum: number, req: { cents: number }) => sum + req.cents, 0) / 100);
for (const cert of Object.values<any>(full.certificates ?? {})) {
  if (cert.status === "unverified") assert.equal(cert.expiryDate, null);
  if (cert.status === "valid") assert.ok(cert.expiryDate);
}
if (!full.financialHealth.protestsVerified) {
  assert.ok(full.cadastralStatus.assessment.pending.includes("Protestos"));
}
for (const key of ["ceis", "cnep", "workSlavery"]) {
  if (!full.riskAnalysis?.evidence?.[key]?.verified) {
    assert.ok(full.cadastralStatus.assessment.pending.includes(key));
  }
}

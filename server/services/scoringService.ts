import { Supplier } from "../../shared/schema.js";
import { RiskAnalysisData } from "./riskAnalysisService.js";

interface ScoringWeights {
  cadastralStatus: number;
  financialHealth: number;
  certificates: number;
  legalIssues: number;
  companyAge: number;
  companySize: number;
  riskCompliance: number;
}

class ScoringService {
  private readonly weights: ScoringWeights = {
    cadastralStatus: 0.20,
    financialHealth: 0.25,
    certificates: 0.15,
    legalIssues: 0.15,
    companyAge: 0.05,
    companySize: 0.05,
    riskCompliance: 0.15,
  };

  calculateRiskScore(supplier: Supplier, analysis: any): number {
    const components: Array<{score: number; weight: number}> = [];
    const pending: string[] = [];
    const add = (label: string, verified: boolean, score: number, weight: number) => {
      if (verified && Number.isFinite(score)) components.push({score, weight});
      else pending.push(label);
    };
    const w = this.weights;
    const status = String(supplier.legalStatus || '').trim().toUpperCase();
    add('Cadastro', ['ATIVA','BAIXADA','SUSPENSA','INAPTA','NULA'].includes(status),
      this.calculateCadastralScore(supplier, analysis.cadastralStatus), w.cadastralStatus);
    const date = supplier.openingDate && new Date(supplier.openingDate);
    add('Abertura', !!date && date.getTime() <= Date.now(), this.calculateAgeScore(date), w.companyAge);
    add('Porte', !!supplier.companySize && supplier.companySize !== 'N/A', this.calculateSizeScore(supplier.companySize), w.companySize);
    const quick = analysis.dataSource === 'quick-cadastral-only';
    if (!quick) {
      const f = analysis.financialHealth;
      const debt = f?.pgfnDebtors;
      const financial = [
        ['Protestos', f?.protestsVerified, f?.protests?.length > 0],
        ['Falência', f?.bankruptciesVerified, f?.isBankrupt],
        ['Recuperação judicial', f?.judicialRecoveryVerified, f?.judicialRecovery],
        ['PGFN', debt && !debt.unverified && typeof debt.hasDebts === 'boolean', debt?.hasDebts]
      ] as const;
      for (const [key, verified, found] of financial)
        add(key, !!verified, found ? 0 : 100, w.financialHealth / financial.length);
      const certificates = {federal:'Federal',state:'Estadual',municipal:'Municipal',labor:'Trabalhista',fgts:'FGTS'};
      for (const [key,label] of Object.entries(certificates)) {
        const cert = analysis.certificates?.[key];
        const value = cert?.status;
        add(label, ['valid','expiring','expired','invalid'].includes(value),
          value === 'valid' ? 100 : value === 'expiring' ? 50 : 0, w.certificates / 5);
      }
      const legal = analysis.legalIssues;
      add('Processos judiciais', legal?.verified === true, this.calculateLegalScore(legal), w.legalIssues);
      for (const key of ['ceis','cnep','workSlavery']) {
        const evidence = analysis.riskAnalysis?.evidence?.[key];
        add(key, evidence?.verified === true, evidence?.found ? 0 : 100, w.riskCompliance / 3);
      }
    }
    const totalWeight = components.reduce((sum, item) => sum + item.weight, 0);
    const weightedSum = components.reduce((sum, item) => sum + item.score * item.weight, 0);
    analysis.cadastralStatus ??= {};
    analysis.cadastralStatus.assessment = {
      coverage: Math.round(totalWeight * 100), pending, quick,
      incomplete: pending.length > 0 || quick
    };
    let finalScore = totalWeight > 0 ? weightedSum / totalWeight : 0;

    // Apply universal risk caps in severity order when critical risk flags are present
    const legalStatusUpper = String(supplier.legalStatus || '').toUpperCase().trim();
    const certs = analysis?.certificates;
    const invalidCertCount = certs
      ? ['federal', 'state', 'municipal', 'labor', 'fgts'].filter(
          (k) => certs[k]?.status === 'invalid' || certs[k]?.status === 'expired'
        ).length
      : 0;
    const pgfnDebt = Number(analysis?.financialHealth?.pgfnDebtors?.totalDebt || 0);
    const hasPgfnDebts = Boolean(analysis?.financialHealth?.pgfnDebtors?.hasDebts);
    const isBankrupt =
      Boolean(analysis?.financialHealth?.isBankrupt) ||
      (Array.isArray(analysis?.financialHealth?.bankruptcies) &&
        analysis.financialHealth.bankruptcies.length > 0);
    const inRecovery =
      Boolean(analysis?.financialHealth?.judicialRecovery) ||
      legalStatusUpper.includes('RECUPERA');

    const checks = analysis?.riskAnalysis?.complianceChecks;
    const hasCriticalSanction = Boolean(checks?.ceis || checks?.cnep || checks?.workSlavery);
    const ibamaIrregular = analysis?.riskAnalysis?.esg?.ibama?.status === 'irregular';
    const sintegraStatus = String(
      analysis?.cadastralStatus?.sintegra?.situacaoCadastral || ''
    );
    const sintegraIrregular =
      /inabilitad|suspens|baixad|cassad|irregular|cancelad|nula/i.test(sintegraStatus);

    if (isBankrupt) {
      finalScore = Math.min(finalScore, 20);
    } else if (legalStatusUpper === 'BAIXADA' || legalStatusUpper === 'INAPTA' || legalStatusUpper === 'NULA') {
      finalScore = Math.min(finalScore, 25);
    } else if (hasCriticalSanction || inRecovery) {
      finalScore = Math.min(finalScore, 35);
    } else if ((pgfnDebt >= 1_000_000 && invalidCertCount >= 1) || invalidCertCount >= 2) {
      finalScore = Math.min(finalScore, 45);
    } else if (legalStatusUpper === 'SUSPENSA') {
      finalScore = Math.min(finalScore, 55);
    } else if (hasPgfnDebts || invalidCertCount >= 1 || ibamaIrregular || sintegraIrregular) {
      finalScore = Math.min(finalScore, 74);
    }

    if (sintegraIrregular) {
      analysis.cadastralStatus.assessment.reason = 'Inscrição estadual no SINTEGRA: ' + sintegraStatus +
        '. Limite de 74 pontos para revisão cadastral.';
    }
    return Math.round(Math.max(0, Math.min(100, finalScore)));
  }

  classification(score: number, analysis: any) {
    const assessment = analysis.cadastralStatus?.assessment;
    if (!Number.isFinite(score) || !assessment?.coverage) return 'attention';
    if (score < 50) return 'rejected';
    if (score < 80 || assessment.quick) return 'attention';
    // General lawsuits and protest searches are outside the connected sources.
    const requiresReview = assessment.pending.some((key: string) =>
      !['Protestos','Processos judiciais'].includes(key));
    return requiresReview ? 'attention' : 'approved';
  }

  private calculateCadastralScore(supplier: Supplier, cadastralStatus: any): number {
    let score = 100;

    const legalStatus = String(supplier.legalStatus || '').toUpperCase().trim();
    const legalSituation = String(supplier.legalSituation || '').toUpperCase().trim();

    if (legalStatus === 'ATIVA') {
      score += 0;
    } else if (legalStatus === 'SUSPENSA') {
      score -= 30;
    } else if (legalStatus === 'INAPTA') {
      score -= 60;
    } else if (legalStatus === 'BAIXADA' || legalStatus === 'NULA') {
      score -= 100;
    } else if (legalStatus.includes('RECUPERA')) {
      score -= 40;
    }

    if (legalSituation && legalSituation !== legalStatus && legalSituation !== 'REGULAR' && legalSituation !== 'ATIVA') {
      score -= 40;
    }

    if (cadastralStatus?.situation === 'IRREGULAR') {
      score -= 25;
    }

    const sintegraSituacao = String(cadastralStatus?.sintegra?.situacaoCadastral || '');
    if (/inabilitad|suspens|baixad|cassad|irregular|cancelad|nula/i.test(sintegraSituacao)) {
      score -= 15;
    }

    return Math.max(0, score);
  }

  private calculateLegalScore(legalIssues: any): number {
    if (!legalIssues) return 100; // No legal issues is good

    let score = 100;

    // Legal processes
    const processes = legalIssues.processes || [];
    score -= processes.length * 10; // -10 per process

    // Sanctions
    const sanctions = legalIssues.sanctions || [];
    score -= sanctions.length * 25; // -25 per sanction

    // Restrictions
    const restrictions = legalIssues.restrictions || [];
    score -= restrictions.length * 15; // -15 per restriction

    return Math.max(0, score);
  }

  private calculateAgeScore(openingDate: Date | null): number {
    if (!openingDate) return 50; // Neutral if no date

    const now = new Date();
    const ageInYears = (now.getTime() - openingDate.getTime()) / (1000 * 60 * 60 * 24 * 365);

    if (ageInYears >= 10) {
      return 100; // Mature company
    } else if (ageInYears >= 5) {
      return 80; // Established
    } else if (ageInYears >= 2) {
      return 60; // Getting established
    } else if (ageInYears >= 1) {
      return 40; // New but some history
    } else {
      return 20; // Very new company
    }
  }

  private calculateSizeScore(companySize: string | null): number {
    const upper = String(companySize || '').toUpperCase().trim();
    if (!upper) return 50;
    if (upper.includes('GRANDE') || upper.includes('DEMAIS')) return 100;
    if (upper.includes('MEDIO') || upper.includes('MÉDIO')) return 80;
    if (upper.includes('PEQUEN') || upper.includes('EPP')) return 60;
    if (upper.includes('MICRO') || upper === 'ME') return 40;
    return 50;
  }

  getScoreClassification(score: number): string {
    if (score >= 80) return 'CONFIÁVEL';
    if (score >= 50) return 'ATENÇÃO';
    return 'CRÍTICO';
  }

  getScoreColor(score: number): string {
    if (score >= 80) return 'success';
    if (score >= 50) return 'warning';
    return 'destructive';
  }
}

export const scoringService = new ScoringService();

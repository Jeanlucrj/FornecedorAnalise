import { Supplier } from "../../shared/schema.js";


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
    const components: Array<{label: string; score: number; weight: number}> = [];
    const pending: string[] = [];
    const add = (label: string, verified: boolean, score: number, weight: number) => {
      if (verified && Number.isFinite(score)) components.push({label, score, weight});
      else pending.push(label);
    };
    const hasVerifiedLegal = analysis.legalIssues?.verified === true;
    const w: ScoringWeights = hasVerifiedLegal
      ? this.weights
      : {
          cadastralStatus: 0.25,
          financialHealth: 0.25,
          certificates: 0.20,
          legalIssues: 0,
          companyAge: 0.05,
          companySize: 0.05,
          riskCompliance: 0.20,
        };
    const status = String(supplier.legalStatus || '').trim().toUpperCase();
    add('Cadastro', ['ATIVA','BAIXADA','SUSPENSA','INAPTA','NULA'].includes(status),
      this.calculateCadastralScore(supplier, analysis.cadastralStatus), w.cadastralStatus);
    const date = supplier.openingDate && new Date(supplier.openingDate);
    add('Abertura', !!date && date.getTime() <= Date.now(), this.calculateAgeScore(date, analysis.createdAt), w.companyAge);
    add('Porte', !!supplier.companySize && supplier.companySize !== 'N/A', this.calculateSizeScore(supplier.companySize), w.companySize);
    const quick = analysis.dataSource === 'quick-cadastral-only';
    if (!quick) {
      const f = analysis.financialHealth;
      const debt = f?.pgfnDebtors;
      const rjDetected = Boolean(
        f?.judicialRecovery ||
        f?.judicialRecoveryState === 'confirmed' ||
        f?.judicialRecoveryState === 'indication'
      );
      const financial: Array<readonly [string, any, any]> = [
        ...(f?.protestsVerified || f?.protests?.length > 0
          ? ([['Protestos', f?.protestsVerified, f?.protests?.length > 0]] as const)
          : []),
        ['Falência', f?.bankruptciesVerified, f?.isBankrupt],
        ['Recuperação judicial', Boolean(f?.judicialRecoveryVerified || rjDetected), rjDetected],
        ['PGFN', debt && !debt.unverified && typeof debt.hasDebts === 'boolean', debt?.hasDebts]
      ];
      for (const [key, verified, found] of financial)
        add(key, !!verified, found ? 0 : 100, w.financialHealth / financial.length);
      const certificates = {federal:'Federal',state:'Estadual',municipal:'Municipal',labor:'Trabalhista',fgts:'FGTS'};
      for (const [key,label] of Object.entries(certificates)) {
        const cert = analysis.certificates?.[key];
        const value = cert?.status;
        add(label, ['valid','expiring','expired','invalid'].includes(value),
          value === 'valid' ? 100 : value === 'expiring' ? 50 : 0, w.certificates / 5);
      }
      if (hasVerifiedLegal) {
        const legal = analysis.legalIssues;
        add('Processos judiciais', true, this.calculateLegalScore(legal), w.legalIssues);
      }
      for (const key of ['ceis','cnep','workSlavery']) {
        const evidence = analysis.riskAnalysis?.evidence?.[key];
        add(key, evidence?.verified === true, evidence?.found ? 0 : 100, w.riskCompliance / 3);
      }
    }
    const totalWeight = components.reduce((sum, item) => sum + item.weight, 0);
    const weightedSum = components.reduce((sum, item) => sum + item.score * item.weight, 0);
    const coverage = Math.round(totalWeight * 10000) / 100;
    analysis.cadastralStatus ??= {};
    analysis.cadastralStatus.assessment = {
      version: 2, coverage, pending, quick,
      components: components.map(({label, score, weight}) => ({
        label, score, weight: Number((weight * 100).toFixed(2)),
        points: Number((score * weight / totalWeight).toFixed(2)),
        deduction: Number(((100 - score) * weight / totalWeight).toFixed(2))
      })),
      incomplete: quick || coverage < 60
    };
    let finalScore = totalWeight > 0 ? weightedSum / totalWeight : 0;

    const assessment = analysis.cadastralStatus.assessment;
    assessment.beforeCaps = Number(finalScore.toFixed(2));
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
      analysis?.financialHealth?.judicialRecoveryState === 'confirmed' ||
      analysis?.financialHealth?.judicialRecoveryState === 'indication' ||
      legalStatusUpper.includes('RECUPERA');

    const checks = analysis?.riskAnalysis?.complianceChecks;
    const hasCriticalSanction = Boolean(checks?.ceis || checks?.cnep || checks?.workSlavery);
    const ibamaIrregular = analysis?.riskAnalysis?.esg?.ibama?.status === 'irregular';
    const sintegraStatus = String(
      analysis?.cadastralStatus?.sintegra?.situacaoCadastral || ''
    );
    const reviewRegistration =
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
    } else if (hasPgfnDebts || invalidCertCount >= 1 || ibamaIrregular) {
      finalScore = Math.min(finalScore, 74);
    }

    if (reviewRegistration) {
      assessment.reviewRegistration = true;
      const activity = [supplier.cnaeCode, supplier.cnaeDescription].filter(Boolean).join(' — ');
      assessment.reason = 'SINTEGRA: ' + sintegraStatus + '. ' +
        (activity ? 'CNAE principal: ' + activity + '. ' : '') +
        'Confirmar se a operação exige inscrição estadual. Sem desconto automático.';
    }
    if (finalScore < assessment.beforeCaps) {
      assessment.cap = {limit: finalScore, reason: isBankrupt ? 'Falência' :
        ['BAIXADA','INAPTA','NULA','SUSPENSA'].includes(legalStatusUpper) ? 'Situação cadastral: ' + legalStatusUpper :
        hasCriticalSanction ? 'Sanção' : inRecovery ? 'Recuperação judicial' :
        [hasPgfnDebts && 'PGFN', invalidCertCount && 'Certidões com pendência', ibamaIrregular && 'IBAMA'].filter(Boolean).join(', ')};
    }
    return Math.round(Math.max(0, Math.min(100, finalScore)));
  }

  classification(score: number, analysis: any) {
    const assessment = analysis?.cadastralStatus?.assessment;
    if (!Number.isFinite(score) || (assessment && !assessment.coverage)) return 'attention';
    if (score < 50) return 'rejected';
    if (score < 80) return 'attention';
    return 'approved';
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

  private calculateAgeScore(openingDate: Date | null, asOf?: Date): number {
    if (!openingDate) return 50; // Neutral if no date

    const now = asOf ? new Date(asOf) : new Date();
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

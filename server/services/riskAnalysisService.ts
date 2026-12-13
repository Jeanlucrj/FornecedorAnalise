import axios from 'axios';
import {
  callInfosimples,
  extractReceiptUrl,
  isInfosimplesFeatureEnabled,
} from './infosimplesClient.js';

export interface RiskAnalysisData {
  complianceScore: number; // 0-100
  riskLevel: 'BAIXO' | 'MÉDIO' | 'ALTO' | 'CRÍTICO';
  riskFactors: string[];
  recommendations: string[];
  evidence?: Record<string, ComplianceCheckResult>;
  complianceChecks: {
    pep?: boolean;
    sanctionList: boolean;
    legalProcesses?: number;
    debtorList: boolean;
    workSlavery: boolean;
    ceis: boolean;   // Cadastro de Empresas Inidôneas e Suspensas
    ceaf?: boolean;   // Cadastro de Entidades Acusadas de Fraudes
    cnep: boolean;   // Cadastro Nacional de Empresas Punidas
  };
  complianceReceipts?: {
    ceis?: string;
    cnep?: string;
    workSlavery?: string;
    ibama?: string;
  };
  esg?: {
    ibama?: any;
  };
  dataSourcers: string[];
  lastUpdated: Date;
}

interface ComplianceCheckResult {
  found: boolean;
  verified: boolean;
  receiptUrl?: string;
  source: string;
}

const COMPLIANCE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export interface SupplierComplianceData {
  cnpj: string;
  companyName: string;
  riskAnalysis: RiskAnalysisData;
  additionalData?: any;
}

const PORTAL_TRANSPARENCIA_BASE = 'https://api.portaldatransparencia.gov.br/api-de-dados';

class RiskAnalysisService {
  private dataSutraApiKey: string | null;
  private portalApiKey: string | null;
  private readonly checkCache = new Map<string, { data: ComplianceCheckResult; expiresAt: number }>();

  constructor() {
    this.dataSutraApiKey = process.env.DATASUTRA_API_KEY || null;
    this.portalApiKey = process.env.PORTAL_TRANSPARENCIA_API_KEY || null;

    if (!this.dataSutraApiKey) {
      console.warn('Warning: No DataSutra API key found. Using enhanced risk analysis with available data.');
    }
    if (!this.portalApiKey) {
      console.info('ℹ️ Portal da Transparência API key not set. Using public endpoints (no key required for some).');
    }
  }

  private async getOrFetchCheck(
    cacheKey: string,
    useCache: boolean,
    fetcher: () => Promise<ComplianceCheckResult>
  ): Promise<ComplianceCheckResult> {
    if (useCache) {
      const cached = this.checkCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        console.log(`⚡ Compliance check cache hit [${cacheKey}]`);
        return { ...cached.data };
      }
    }

    const result = await fetcher();
    if (useCache && result.verified) {
      this.checkCache.set(cacheKey, {
        data: result,
        expiresAt: Date.now() + COMPLIANCE_CACHE_TTL_MS,
      });
    }
    return result;
  }

  async analyzeComplianceRisk(cnpj: string, supplierData: any): Promise<RiskAnalysisData> {
    const cleanCnpj = cnpj.replace(/\D/g, '');
    const useInfosimples = isInfosimplesFeatureEnabled('INFOSIMPLES_ENABLE_COMPLIANCE');

    try {
      // Run all government compliance checks in parallel (with per-check verified-only caching)
      const [ceisResult, cnepResult, workSlaveryResult] = await Promise.allSettled([
        this.getOrFetchCheck(`${cleanCnpj}:ceis`, useInfosimples, () => this.checkCEIS(cleanCnpj)),
        this.getOrFetchCheck(`${cleanCnpj}:cnep`, useInfosimples, () => this.checkCNEP(cleanCnpj)),
        this.getOrFetchCheck(`${cleanCnpj}:workSlavery`, useInfosimples, () => this.checkWorkSlavery(cleanCnpj)),
      ]);

      const ceis = ceisResult.status === 'fulfilled' ? ceisResult.value : { found: false, verified: false, source: 'fallback' };
      const cnep = cnepResult.status === 'fulfilled' ? cnepResult.value : { found: false, verified: false, source: 'fallback' };
      const workSlavery = workSlaveryResult.status === 'fulfilled' ? workSlaveryResult.value : { found: false, verified: false, source: 'fallback' };

      const sources = Array.from(
        new Set(
          [ceis, cnep, workSlavery].filter(item => item.verified).map(item => item.source)
        )
      );

      const complianceReceipts: RiskAnalysisData['complianceReceipts'] = {};
      if (ceis.receiptUrl) complianceReceipts.ceis = ceis.receiptUrl;
      if (cnep.receiptUrl) complianceReceipts.cnep = cnep.receiptUrl;
      if (workSlavery.receiptUrl) complianceReceipts.workSlavery = workSlavery.receiptUrl;

      const result = this.buildRiskResult(cleanCnpj, supplierData, {
        ceisFound: ceis.found,
        cnepFound: cnep.found,
        workSlavery: workSlavery.found,
        complianceReceipts,
        sources,
      });
      result.evidence = { ceis, cnep, workSlavery };
      return result;

    } catch (error) {
      console.error('Error in risk analysis:', error);
      return this.performBasicRiskAnalysis(supplierData);
    }
  }

  private async queryInfosimplesComplianceCheck(
    servicePath: string,
    cnpj: string,
    label: string
  ): Promise<ComplianceCheckResult | null> {
    if (!isInfosimplesFeatureEnabled('INFOSIMPLES_ENABLE_COMPLIANCE')) {
      return null;
    }

    const res = await callInfosimples(servicePath, { cnpj });
    if (!res) return null;

    const receiptUrl = extractReceiptUrl(res.data[0], res.siteReceipts);
    const source = `infosimples-${servicePath.replace(/\//g, '-')}`;

    if (res.code === 612) {
      return { found: false, verified: true, receiptUrl, source };
    }

    if (res.code === 200) {
      const found = res.data.length > 0;
      if (found) {
        console.log(`⚠️ ${label} (Infosimples): ${res.data.length} registro(s) para CNPJ ${cnpj}`);
      }
      return { found, verified: true, receiptUrl, source };
    }

    // Transient error on Infosimples -> let caller fall back to free Portal da Transparência
    return null;
  }

  /**
   * CEIS – Cadastro de Empresas Inidôneas e Suspensas
   */
  private async checkCEIS(cnpj: string): Promise<ComplianceCheckResult> {
    const infoRes = await this.queryInfosimplesComplianceCheck(
      'portal-transparencia/ceis',
      cnpj,
      'CEIS'
    );
    if (infoRes) return infoRes;

    try {
      const url = `${PORTAL_TRANSPARENCIA_BASE}/ceis?cnpjSancionado=${cnpj}&pagina=1`;
      const headers: any = { 'Accept': 'application/json' };
      if (this.portalApiKey) headers['chave-api-dados'] = this.portalApiKey;

      const response = await axios.get(url, { timeout: 10000, headers });
      const data = response.data;
      if (!Array.isArray(data)) throw new Error('Formato inesperado do Portal da Transparência');

      if (Array.isArray(data) && data.length > 0) {
        console.log(`⚠️ CEIS: ${data.length} registro(s) encontrado(s) para CNPJ ${cnpj}`);
        return { found: true, verified: true, source: 'Portal da Transparência' };
      }
      return { found: false, verified: true, source: 'Portal da Transparência' };
    } catch (error) {
      
      console.warn('CEIS API unavailable, skipping:', (error as Error).message);
      return { found: false, verified: false, source: 'Portal da Transparência (indisponível)' };
    }
  }

  /**
   * CNEP – Cadastro Nacional de Empresas Punidas
   */
  private async checkCNEP(cnpj: string): Promise<ComplianceCheckResult> {
    const infoRes = await this.queryInfosimplesComplianceCheck(
      'portal-transparencia/cnep',
      cnpj,
      'CNEP'
    );
    if (infoRes) return infoRes;

    try {
      const url = `${PORTAL_TRANSPARENCIA_BASE}/cnep?cnpjSancionado=${cnpj}&pagina=1`;
      const headers: any = { 'Accept': 'application/json' };
      if (this.portalApiKey) headers['chave-api-dados'] = this.portalApiKey;

      const response = await axios.get(url, { timeout: 10000, headers });
      const data = response.data;
      if (!Array.isArray(data)) throw new Error('Formato inesperado do Portal da Transparência');

      if (Array.isArray(data) && data.length > 0) {
        console.log(`⚠️ CNEP: ${data.length} registro(s) encontrado(s) para CNPJ ${cnpj}`);
        return { found: true, verified: true, source: 'Portal da Transparência' };
      }
      return { found: false, verified: true, source: 'Portal da Transparência' };
    } catch (error) {
      
      console.warn('CNEP API unavailable, skipping:', (error as Error).message);
      return { found: false, verified: false, source: 'Portal da Transparência (indisponível)' };
    }
  }

  /**
   * Lista de Trabalho Escravo – SIT/MTE
   */
  private async checkWorkSlavery(cnpj: string): Promise<ComplianceCheckResult> {
    const infoRes = await this.queryInfosimplesComplianceCheck(
      'sit/trabalho-escravo',
      cnpj,
      'TRABALHO ESCRAVO'
    );
    if (infoRes) return infoRes;

    try {
      const url = `${PORTAL_TRANSPARENCIA_BASE}/trabalho-escravo?cnpj=${cnpj}&pagina=1`;
      const headers: any = { 'Accept': 'application/json' };
      if (this.portalApiKey) headers['chave-api-dados'] = this.portalApiKey;

      const response = await axios.get(url, { timeout: 10000, headers });
      const data = response.data;
      if (!Array.isArray(data)) throw new Error('Formato inesperado do Portal da Transparência');

      if (Array.isArray(data) && data.length > 0) {
        console.log(`⚠️ TRABALHO ESCRAVO: ${data.length} registro(s) para CNPJ ${cnpj}`);
        return { found: true, verified: true, source: 'Portal da Transparência' };
      }
      return { found: false, verified: true, source: 'Portal da Transparência' };
    } catch (error) {
      
      console.warn('Trabalho Escravo API unavailable, skipping:', (error as Error).message);
      return { found: false, verified: false, source: 'Portal da Transparência (indisponível)' };
    }
  }

  private buildRiskResult(
    cnpj: string,
    supplierData: any,
    apiResults: {
      ceisFound: boolean;
      cnepFound: boolean;
      workSlavery: boolean;
      complianceReceipts?: RiskAnalysisData['complianceReceipts'];
      sources: string[];
    }
  ): RiskAnalysisData {
    const { ceisFound, cnepFound, workSlavery, complianceReceipts, sources } = apiResults;
    const riskFactors: string[] = [];
    const recommendations: string[] = [];
    let score = 75; // baseline

    // --- Government API findings ---
    if (ceisFound) {
      riskFactors.push('Empresa inscrita no CEIS (inidônea ou suspensa)');
      score -= 35;
    }
    if (cnepFound) {
      riskFactors.push('Empresa inscrita no CNEP (punições administrativas)');
      score -= 30;
    }
    if (workSlavery) {
      riskFactors.push('Empresa constante na Lista de Trabalho Escravo (MTE)');
      score -= 45;
    }

    // --- Heuristic analysis from supplier data ---
    if (supplierData) {
      if (supplierData.legalStatus && supplierData.legalStatus !== 'ATIVA') {
        riskFactors.push(`Situação cadastral: ${supplierData.legalStatus}`);
        score -= 20;
      }

      if (supplierData.openingDate) {
        const ageYears = (Date.now() - new Date(supplierData.openingDate).getTime()) / (365.25 * 24 * 3600 * 1000);
        if (ageYears < 1) {
          riskFactors.push('Empresa com menos de 1 ano de atividade');
          score -= 15;
        } else if (ageYears < 2) {
          riskFactors.push('Empresa com menos de 2 anos de atividade');
          score -= 8;
        } else if (ageYears > 10) {
          score += 8; // established company bonus
        }
      }

      const capital = typeof supplierData.shareCapital === 'string'
        ? parseFloat(supplierData.shareCapital)
        : (supplierData.shareCapital || 0);
      if (capital < 5000) {
        riskFactors.push('Capital social muito baixo (abaixo de R$ 5.000)');
        score -= 8;
      } else if (capital > 1_000_000) {
        score += 5;
      }

      if (!supplierData.email) riskFactors.push('E-mail não informado');
      if (!supplierData.phone) riskFactors.push('Telefone não informado');

      // High-risk CNAEs (financial intermediation, holding companies)
      const highRiskCnaes = ['6490', '6499', '6431', '6432', '6433', '6619', '6822', '6821'];
      if (highRiskCnaes.some(code => supplierData.cnaeCode?.startsWith(code))) {
        riskFactors.push('CNAE de atividade financeira/holding – risco regulatório elevado');
        score -= 10;
      }
    }

    score = Math.max(0, Math.min(100, score));

    // --- Recommendations ---
    if (ceisFound || cnepFound) {
      recommendations.push('Não contratar — empresa em lista de punições da CGU');
      recommendations.push('Consultar o Portal da Transparência para detalhes das sanções');
    }
    if (workSlavery) {
      recommendations.push('Não contratar — empresa na Lista Suja do Trabalho Escravo');
    }
    if (riskFactors.length === 0) {
      recommendations.push('Recomendado monitoramento periódico semestral');
    } else {
      if (!ceisFound && !cnepFound && !workSlavery) {
        recommendations.push('Solicitar documentação adicional antes da contratação');
        recommendations.push('Acompanhar situação cadastral periodicamente');
      }
    }

    return {
      complianceScore: score,
      riskLevel: this.mapRiskLevel(score),
      riskFactors,
      recommendations,
      complianceChecks: {
        sanctionList: ceisFound || cnepFound,
        debtorList: false,
        workSlavery,
        ceis: ceisFound,
        cnep: cnepFound,
      },
      complianceReceipts:
        complianceReceipts && Object.keys(complianceReceipts).length > 0
          ? complianceReceipts
          : undefined,
      dataSourcers: sources.length > 0 ? sources : ['Análise Interna'],
      lastUpdated: new Date(),
    };
  }

  consolidateRiskAnalysis(
    base: RiskAnalysisData,
    context: {
      supplierData?: any;
      cadastralStatus?: any;
      financialHealth?: any;
      certificates?: any;
    }
  ): RiskAnalysisData {
    const riskFactors = [...(base.riskFactors || [])];
    const dataSourcers = [...(base.dataSourcers || [])];
    const complianceChecks = { ...(base.complianceChecks || {}) };
    const complianceReceipts = base.complianceReceipts
      ? { ...base.complianceReceipts }
      : undefined;
    const esg = base.esg ? { ...base.esg } : undefined;

    let score = Number.isFinite(base.complianceScore) ? base.complianceScore : 75;
    let cap = 100;

    // 1. CGU / MTE Sanctions
    if (complianceChecks.ceis || complianceChecks.cnep || complianceChecks.workSlavery) {
      cap = Math.min(cap, 30);
    }

    // 2. Cadastral status
    const legalStatus = String(context.supplierData?.legalStatus || '').toUpperCase().trim();
    if (legalStatus === 'BAIXADA' || legalStatus === 'INAPTA' || legalStatus === 'NULA') {
      score -= 50;
      cap = Math.min(cap, 20);
    } else if (legalStatus === 'SUSPENSA') {
      score -= 25;
      cap = Math.min(cap, 50);
    }

    // 3. Falência / Liquidação / Recuperação Judicial
    const fh = context.financialHealth;
    const isBankrupt = Boolean(
      fh?.isBankrupt || (Array.isArray(fh?.bankruptcies) && fh.bankruptcies.length > 0)
    );
    const inRecovery = Boolean(fh?.judicialRecovery) || legalStatus.includes('RECUPERA');

    if (isBankrupt) {
      score -= 60;
      cap = Math.min(cap, 20);
      const detail =
        fh?.bankruptcies?.[0]?.description ||
        fh?.judicialRecoveryDetails ||
        fh?.judicialRecoverySource ||
        'fonte oficial';
      riskFactors.push(`Falência / Liquidação detectada (${detail})`);
      if (fh?.judicialRecoverySource) dataSourcers.push(fh.judicialRecoverySource);
    }

    if (inRecovery) {
      score -= 50;
      cap = Math.min(cap, 25);
      const detail =
        fh?.judicialRecoveryDetails || fh?.judicialRecoverySource || fh?.source || 'fonte oficial';
      riskFactors.push(`Empresa em Recuperação Judicial (${detail})`);
      if (fh?.judicialRecoverySource) dataSourcers.push(fh.judicialRecoverySource);
    }

    // 4. PGFN Dívida Ativa Federal
    const pgfn = fh?.pgfnDebtors;
    const debtAmount = Number(pgfn?.totalDebt || 0);
    const hasPgfnDebts = Boolean(pgfn?.hasDebts);
    if (hasPgfnDebts) {
      complianceChecks.debtorList = true;
      riskFactors.push(
        `Dívida Ativa Federal (PGFN): ${pgfn.totalDebtFormatted || 'Débito inscrito'}`
      );
      if (debtAmount >= 1_000_000) {
        score -= 40;
        cap = Math.min(cap, 45);
      } else if (debtAmount >= 100_000) {
        score -= 25;
        cap = Math.min(cap, 60);
      } else {
        score -= 15;
        cap = Math.min(cap, 69);
      }
      dataSourcers.push('PGFN Lista de Devedores');
    }

    // 5. Certidões Negativas inválidas ou vencidas
    const certs = context.certificates;
    const certLabels: Array<[string, string]> = [
      ['federal', 'Federal'],
      ['state', 'Estadual'],
      ['municipal', 'Municipal'],
      ['labor', 'Trabalhista'],
      ['fgts', 'FGTS'],
    ];
    let invalidCertCount = 0;
    if (certs) {
      for (const [key, label] of certLabels) {
        const cert = certs[key];
        if (cert && (cert.status === 'invalid' || cert.status === 'expired')) {
          invalidCertCount++;
          score -= 15;
          const statusLabel = cert.status === 'expired' ? 'vencida' : 'inválida/positiva';
          const shortIssue = cert.issue
            ? String(cert.issue).length > 200
              ? `${String(cert.issue).slice(0, 197).trim()}...`
              : String(cert.issue)
            : '';
          riskFactors.push(
            `Certidão ${label} ${statusLabel}${shortIssue ? `: ${shortIssue}` : ''}`
          );
        }
      }
      if (invalidCertCount >= 2 || (invalidCertCount >= 1 && debtAmount >= 1_000_000)) {
        cap = Math.min(cap, 40);
      } else if (invalidCertCount >= 1) {
        cap = Math.min(cap, 65);
      }
    }

    // 6. IBAMA (ESG)
    if (esg?.ibama?.status === 'irregular') {
      score -= 15;
      cap = Math.min(cap, 69);
      riskFactors.push(
        `Pendência ambiental no IBAMA: ${esg.ibama.mensagem || 'Irregular'}`
      );
    }

    // 7. SINTEGRA
    const sintegraSituacao = String(
      context.cadastralStatus?.sintegra?.situacaoCadastral || ''
    );
    if (/inabilitad|suspens|baixad|cassad|irregular|cancelad|nula/i.test(sintegraSituacao)) {
      riskFactors.push('SINTEGRA: ' + sintegraSituacao + '. Conferir a exigência de inscrição estadual para a operação.');
    }

    const finalScore = Math.round(Math.max(0, Math.min(cap, score)));
    const riskLevel = this.mapRiskLevel(finalScore);

    // Build consistent recommendations
    const recommendations: string[] = [];
    if (isBankrupt || inRecovery) {
      recommendations.push(
        'Não contratar sem aprovação jurídica/diretoria — empresa em falência ou recuperação judicial'
      );
    }
    if (complianceChecks.ceis || complianceChecks.cnep) {
      recommendations.push('Não contratar — empresa em lista de punições da CGU');
      recommendations.push('Consultar o Portal da Transparência para detalhes das sanções');
    }
    if (complianceChecks.workSlavery) {
      recommendations.push('Não contratar — empresa na Lista Suja do Trabalho Escravo');
    }
    if (hasPgfnDebts) {
      recommendations.push(
        'Exigir regularização ou certidão positiva com efeitos de negativa na RFB/PGFN antes da contratação'
      );
    }
    if (invalidCertCount > 0) {
      recommendations.push(
        'Solicitar regularização das certidões negativas pendentes antes do pagamento/homologação'
      );
    }

    const uniqueFactors = Array.from(new Set(riskFactors));
    if (uniqueFactors.length === 0 && recommendations.length === 0) {
      recommendations.push('Recomendado monitoramento periódico semestral');
    } else if (recommendations.length === 0) {
      recommendations.push('Solicitar documentação complementar e monitorar a situação cadastral/fiscal');
    }

    return {
      ...base,
      complianceScore: finalScore,
      riskLevel,
      riskFactors: uniqueFactors,
      recommendations: Array.from(new Set(recommendations)),
      complianceChecks,
      complianceReceipts:
        complianceReceipts && Object.keys(complianceReceipts).length > 0
          ? complianceReceipts
          : undefined,
      esg,
      dataSourcers: Array.from(new Set(dataSourcers)),
      lastUpdated: new Date(),
    };
  }

  private performBasicRiskAnalysis(supplierData: any): RiskAnalysisData {
    return this.buildRiskResult('', supplierData, {
      ceisFound: false,
      cnepFound: false,
      workSlavery: false,
      sources: ['Análise Interna'],
    });
  }

  private mapRiskLevel(score: number): 'BAIXO' | 'MÉDIO' | 'ALTO' | 'CRÍTICO' {
    if (score >= 80) return 'BAIXO';
    if (score >= 60) return 'MÉDIO';
    if (score >= 40) return 'ALTO';
    return 'CRÍTICO';
  }
}

export const riskAnalysisService = new RiskAnalysisService();
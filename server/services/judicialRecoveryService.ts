import { publicApisService } from './publicApisService.js';
import {
  callInfosimples,
  extractReceiptUrl,
  isInfosimplesFeatureEnabled,
} from './infosimplesClient.js';

export interface BankruptcyRecord {
  type: 'falencia' | 'recuperacao_judicial' | 'recuperacao_extrajudicial' | 'liquidacao';
  court?: string;
  processNumber?: string;
  date?: string;
  description: string;
  source: string;
  receiptUrl?: string;
}

export interface JudicialRecoveryData {
  recoveryState?: 'confirmed' | 'indication' | 'closure_indicated' | 'conflicting' | 'no_record' | 'unknown';
  isInRecovery: boolean;
  isBankrupt: boolean;
  bankruptcies: BankruptcyRecord[];
  courtDatabaseVerified: boolean;
  cvmVerified: boolean;
  rfVerified: boolean;
  checkedSources?: string[];
  unavailableSources?: string[];
  source: string;
  details?: string;
  detectedBy: string[];
  receiptUrl?: string;
}

interface CvmRegistryEntry {
  cnpj: string;
  denomSocial: string;
  sit: string;
  sitEmissor: string;
  dtIniSitEmissor: string;
}

interface CvmCheckResult {
  verified: boolean;
  isInRecovery: boolean;
  isBankrupt: boolean;
  bankruptcies: BankruptcyRecord[];
  details: string;
}

interface TstCheckResult {
  verified: boolean;
  isInRecovery: boolean;
  isBankrupt: boolean;
  bankruptcies: BankruptcyRecord[];
  details: string;
  receiptUrl?: string;
}

const CVM_CAD_URL = 'https://dados.cvm.gov.br/dados/CIA_ABERTA/CAD/DADOS/cad_cia_aberta.csv';
const CVM_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const TST_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RECOVERY_CHECK_CACHE_TTL_MS = 5 * 60 * 1000;


export function buildMatrizCnpj(cleanCnpj: string): string | null {
  const digits = String(cleanCnpj || '').replace(/\D/g, '');
  if (digits.length !== 14 || digits.slice(8, 12) === '0001') {
    return null;
  }

  const base12 = `${digits.slice(0, 8)}0001`;
  const calcDigit = (input: string, weights: number[]): number => {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += Number(input[i]) * weights[i];
    }
    const rem = sum % 11;
    return rem < 2 ? 0 : 11 - rem;
  };

  const d1 = calcDigit(base12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calcDigit(`${base12}${d1}`, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${base12}${d1}${d2}`;
}

class JudicialRecoveryService {
  private cvmRegistryCache: { map: Map<string, CvmRegistryEntry>; expiresAt: number } | null = null;
  private cvmLoadPromise: Promise<Map<string, CvmRegistryEntry> | null> | null = null;
  private readonly tstCache = new Map<string, { data: TstCheckResult; expiresAt: number }>();
  private readonly recoveryCache = new Map<string, { data: JudicialRecoveryData; expiresAt: number }>();
  private readonly inFlight = new Map<string, Promise<JudicialRecoveryData>>();

  async checkJudicialRecovery(cnpj: string): Promise<JudicialRecoveryData> {
    const cleanCnpj = cnpj.replace(/\D/g, '');
    if (!cleanCnpj) {
      return {
        isInRecovery: false,
        isBankrupt: false,
        bankruptcies: [],
        courtDatabaseVerified: false,
        cvmVerified: false,
        rfVerified: false,
        checkedSources: [],
        unavailableSources: [],
        source: 'invalid-cnpj',
        details: 'CNPJ inválido para verificação',
        detectedBy: [],
      };
    }

    const cached = this.recoveryCache.get(cleanCnpj);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const pending = this.inFlight.get(cleanCnpj);
    if (pending) {
      return pending;
    }

    const work = this.executeRecoveryCheck(cleanCnpj);
    this.inFlight.set(cleanCnpj, work);

    try {
      const result = await work;
      this.recoveryCache.set(cleanCnpj, {
        data: result,
        expiresAt: Date.now() + RECOVERY_CHECK_CACHE_TTL_MS,
      });
      return result;
    } finally {
      this.inFlight.delete(cleanCnpj);
    }
  }

  private async executeRecoveryCheck(cleanCnpj: string): Promise<JudicialRecoveryData> {
    const detectionSources: string[] = [];
    const detailParts: string[] = [];
    const bankruptcies: BankruptcyRecord[] = [];
    let isInRecovery = false;
    let isBankrupt = false;
    let primarySource = '';
    let receiptUrl: string | undefined;

    console.log(`🔍 Checking bankruptcy/judicial recovery (RF + CVM + TST) for CNPJ: ${cleanCnpj}`);

    const [rfRes, cvmRes, tstRes] = await Promise.allSettled([
      this.checkReceitaFederalAndMatriz(cleanCnpj),
      this.checkCvmRegistry(cleanCnpj),
      this.checkTSTBankruptcyDatabase(cleanCnpj),
    ]);

    let rfVerified = false;
    if (rfRes.status === 'fulfilled') {
      const rf = rfRes.value;
      rfVerified = Boolean(rf.verified);
      if (rf.isInRecovery) {
        isInRecovery = true;
      }
      if (rf.isBankrupt) {
        isBankrupt = true;
      }
      if (rf.bankruptcies.length > 0) {
        bankruptcies.push(...rf.bankruptcies);
      }
      if (rf.sources.length > 0) {
        detectionSources.push(...rf.sources);
        if (!primarySource) primarySource = rf.sources[0];
      }
      if (rf.details) {
        detailParts.push(rf.details);
      }
    }

    let cvmVerified = false;
    if (cvmRes.status === 'fulfilled') {
      const cvm = cvmRes.value;
      cvmVerified = cvm.verified;
      if (cvm.isInRecovery) {
        isInRecovery = true;
      }
      if (cvm.isBankrupt) {
        isBankrupt = true;
      }
      if (cvm.bankruptcies.length > 0) {
        bankruptcies.push(...cvm.bankruptcies);
      }
      if (cvm.isInRecovery || cvm.isBankrupt) {
        detectionSources.push('CVM Dados Abertos');
        if (!primarySource) primarySource = 'CVM Dados Abertos';
        if (cvm.details) detailParts.push(cvm.details);
      }
    }

    let courtDatabaseVerified = false;
    if (tstRes.status === 'fulfilled') {
      const tst = tstRes.value;
      courtDatabaseVerified = tst.verified;
      if (tst.receiptUrl && !receiptUrl) {
        receiptUrl = tst.receiptUrl;
      }
      if (tst.isInRecovery) {
        isInRecovery = true;
      }
      if (tst.isBankrupt) {
        isBankrupt = true;
      }
      if (tst.bankruptcies.length > 0) {
        bankruptcies.push(...tst.bankruptcies);
      }
      if (tst.isInRecovery || tst.isBankrupt || /encerrad|encerramento/i.test(tst.details || "")) {
        detectionSources.push('TST Banco de Falências');
        if (!primarySource) primarySource = 'TST Banco de Falências';
        if (tst.details) detailParts.push(tst.details);
      }
    }

    const closed = detailParts.some(text => /encerramento (?:da |de )?recupera|recupera.{0,35}encerrad/i.test(text));
    const uniqueSources = Array.from(new Set(detectionSources));
    const checkedSources: string[] = [];
    if (rfVerified) checkedSources.push('Receita Federal');
    if (cvmVerified) checkedSources.push('CVM Dados Abertos');
    if (courtDatabaseVerified) checkedSources.push('TST Banco de Falências');

    const unavailableSources: string[] = [];
    if (isInfosimplesFeatureEnabled('INFOSIMPLES_ENABLE_BANKRUPTCY') && !courtDatabaseVerified) {
      unavailableSources.push('TST Banco de Falências (indisponível no momento)');
    }

    const hasAnyOfficialSource = rfVerified || cvmVerified || courtDatabaseVerified;
    const recoveryState = closed
      ? (isInRecovery ? 'conflicting' : 'closure_indicated')
      : isInRecovery
        ? 'confirmed'
        : hasAnyOfficialSource
          ? 'no_record'
          : 'unknown';

    const cleanSummary =
      checkedSources.length > 0
        ? unavailableSources.length > 0
          ? `Sem registro em ${checkedSources.join(', ')} (${unavailableSources.join('; ')})`
          : `Sem registro em ${checkedSources.join(', ')}`
        : 'Nenhuma indicação de falência ou recuperação judicial nas fontes consultadas';

    const combinedDetails =
      detailParts.filter(Boolean).join(' | ') ||
      (isBankrupt || isInRecovery
        ? 'Ocorrência de falência ou recuperação judicial identificada'
        : cleanSummary);

    console.log(
      `✅ Bankruptcy/Recovery result [${cleanCnpj}]: RJ=${isInRecovery ? 'SIM' : 'NÃO'}, Falência=${isBankrupt ? 'SIM' : 'NÃO'}, CVM=${cvmVerified}, TST=${courtDatabaseVerified}`
    );
    if (uniqueSources.length > 0) {
      console.log(`📍 Detection sources: ${uniqueSources.join(', ')}`);
    }

    return {
      isInRecovery: isInRecovery && !closed,
      isBankrupt,
      bankruptcies,
      recoveryState,
      courtDatabaseVerified,
      cvmVerified,
      rfVerified,
      checkedSources,
      unavailableSources,
      source: primarySource || (cvmVerified || courtDatabaseVerified || rfVerified ? 'multi-source-check' : 'public-apis'),
      details: combinedDetails,
      detectedBy: uniqueSources,
      receiptUrl,
    };
  }

  private async checkReceitaFederalAndMatriz(cleanCnpj: string): Promise<{
    verified: boolean;
    isInRecovery: boolean;
    isBankrupt: boolean;
    bankruptcies: BankruptcyRecord[];
    sources: string[];
    details: string;
  }> {
    let verified = false;
    let isInRecovery = false;
    let isBankrupt = false;
    const bankruptcies: BankruptcyRecord[] = [];
    const sources: string[] = [];
    const details: string[] = [];

    const classifyPublic = (data: any, labelSuffix: string) => {
      if (!data) return;
      const combined = `${data.situacao || ''} ${data.situacaoEspecial || ''} ${data.razaoSocial || ''}`;
      const isFalencia = /\bfal[eê]ncia\b|\bmassa\s+falida\b|\bfalid[ao]\b|\bliquida[cç][aã]o\b/i.test(combined);
      const isRj =
        data.isJudicialRecovery ||
        /\brecupera[cç][aã]o\b|\bem\s+rj\b|\(\s*rj\s*\)/i.test(combined);

      if (isFalencia) {
        isBankrupt = true;
        const desc = `Receita Federal${labelSuffix}: ${data.situacaoEspecial || data.situacao}`;
        bankruptcies.push({
          type: /liquida/i.test(combined) ? 'liquidacao' : 'falencia',
          description: desc,
          source: `${data.source}${labelSuffix}`,
        });
        sources.push(`${data.source}${labelSuffix}`);
        details.push(desc);
      } else if (isRj) {
        isInRecovery = true;
        const desc = `Receita Federal${labelSuffix}: ${data.situacaoEspecial || data.situacao}`;
        sources.push(`${data.source}${labelSuffix}`);
        details.push(desc);
      }
    };

    try {
      const publicData = await publicApisService.getCnpjData(cleanCnpj);
      if (publicData) verified = true;
      classifyPublic(publicData, '');

      if (!isInRecovery && !isBankrupt) {
        const matrizCnpj = buildMatrizCnpj(cleanCnpj);
        if (matrizCnpj) {
          const matrizData = await publicApisService.getCnpjData(matrizCnpj);
          if (matrizData) verified = true;
          classifyPublic(matrizData, ` (Matriz ${matrizCnpj})`);
        }
      }
    } catch (error) {
      console.warn('❌ Receita Federal RJ/Bankruptcy check failed:', error);
    }

    return {
      verified,
      isInRecovery,
      isBankrupt,
      bankruptcies,
      sources,
      details: details.join(' | '),
    };
  }

  private async getCvmRegistry(): Promise<Map<string, CvmRegistryEntry> | null> {
    if (this.cvmRegistryCache && this.cvmRegistryCache.expiresAt > Date.now()) {
      return this.cvmRegistryCache.map;
    }

    if (this.cvmLoadPromise) {
      return this.cvmLoadPromise;
    }

    this.cvmLoadPromise = (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const response = await fetch(CVM_CAD_URL, {
          signal: controller.signal,
          headers: { 'User-Agent': 'e-Supplier/1.0' },
        });
        clearTimeout(timer);

        if (!response.ok) {
          console.warn(`⚠️ CVM cad_cia_aberta returned HTTP ${response.status}`);
          return this.cvmRegistryCache?.map || null;
        }

        const buffer = await response.arrayBuffer();
        const text = new TextDecoder('latin1').decode(buffer);
        const lines = text.split(/\r?\n/);
        const map = new Map<string, CvmRegistryEntry>();

        for (let i = 1; i < lines.length; i++) {
          const line = lines[i];
          if (!line) continue;
          const cols = line.split(';');
          const cnpjRaw = (cols[0] || '').replace(/\D/g, '');
          if (cnpjRaw.length !== 14) continue;

          const root8 = cnpjRaw.slice(0, 8);
          const candidate: CvmRegistryEntry = {
            cnpj: cnpjRaw,
            denomSocial: (cols[1] || '').trim(),
            sit: (cols[7] || '').trim(),
            sitEmissor: (cols[14] || '').trim(),
            dtIniSitEmissor: (cols[15] || '').trim(),
          };

          const existing = map.get(root8);
          if (!existing || candidate.dtIniSitEmissor > existing.dtIniSitEmissor ||
            (candidate.dtIniSitEmissor === existing.dtIniSitEmissor && candidate.sit === 'ATIVO' && existing.sit !== 'ATIVO')) {
            map.set(root8, candidate);
          }
        }

        console.log(`📚 Loaded CVM open registry (${map.size} companies indexed by root CNPJ)`);
        this.cvmRegistryCache = {
          map,
          expiresAt: Date.now() + CVM_CACHE_TTL_MS,
        };
        return map;
      } catch (error: any) {
        console.warn('⚠️ Failed to download CVM cad_cia_aberta:', error?.message || error);
        return this.cvmRegistryCache?.map || null;
      } finally {
        this.cvmLoadPromise = null;
      }
    })();

    return this.cvmLoadPromise;
  }

  private async checkCvmRegistry(cleanCnpj: string): Promise<CvmCheckResult> {
    const registry = await this.getCvmRegistry();
    if (!registry) {
      return {
        verified: false,
        isInRecovery: false,
        isBankrupt: false,
        bankruptcies: [],
        details: '',
      };
    }

    const root8 = cleanCnpj.slice(0, 8);
    const entry = registry.get(root8);
    if (!entry) {
      return {
        verified: false,
        isInRecovery: false,
        isBankrupt: false,
        bankruptcies: [],
        details: '',
      };
    }

    const sitEmissor = entry.sitEmissor || '';
    const combined = sitEmissor;
    const since = entry.dtIniSitEmissor ? ` desde ${entry.dtIniSitEmissor}` : '';
    const bankruptcies: BankruptcyRecord[] = [];
    let isBankrupt = false;
    let isInRecovery = false;
    let details = '';

    if (/falid|fal[eê]ncia|liquida/i.test(sitEmissor)) {
      isBankrupt = true;
      const desc = `CVM: ${sitEmissor}${since}`;
      details = desc;
      bankruptcies.push({
        type: /falid|fal[eê]ncia/i.test(sitEmissor) ? 'falencia' : 'liquidacao',
        date: entry.dtIniSitEmissor || undefined,
        description: desc,
        source: 'CVM Dados Abertos',
      });
    } else if (/recupera[cç][aã]o/i.test(combined)) {
      isInRecovery = true;
      details = `CVM: ${sitEmissor || 'EM RECUPERAÇÃO JUDICIAL'}${since}`;
    }

    return {
      verified: true,
      isInRecovery,
      isBankrupt,
      bankruptcies,
      details,
    };
  }

  private async checkTSTBankruptcyDatabase(cleanCnpj: string): Promise<TstCheckResult> {
    if (!isInfosimplesFeatureEnabled('INFOSIMPLES_ENABLE_BANKRUPTCY')) {
      return {
        verified: false,
        isInRecovery: false,
        isBankrupt: false,
        bankruptcies: [],
        details: '',
      };
    }

    const cached = this.tstCache.get(cleanCnpj);
    if (cached && cached.expiresAt > Date.now()) {
      console.log(`⚡ TST Banco de Falências cache hit [${cleanCnpj}]`);
      return cached.data;
    }

    const res = await callInfosimples('tribunal/tst/banco-falencias', { cnpj: cleanCnpj });
    if (!res) {
      return {
        verified: false,
        isInRecovery: false,
        isBankrupt: false,
        bankruptcies: [],
        details: '',
      };
    }

    const topReceipt = extractReceiptUrl(res.data[0], res.siteReceipts);

    if (res.code === 612) {
      const cleanResult: TstCheckResult = {
        verified: true,
        isInRecovery: false,
        isBankrupt: false,
        bankruptcies: [],
        details: 'Nada consta no Banco de Falências do TST',
        receiptUrl: topReceipt,
      };
      this.tstCache.set(cleanCnpj, {
        data: cleanResult,
        expiresAt: Date.now() + TST_CACHE_TTL_MS,
      });
      return cleanResult;
    }

    if (res.code === 200) {
      const bankruptcies: BankruptcyRecord[] = [];
      let isBankrupt = false;
      let isInRecovery = false;
      const summaries: string[] = [];

      for (const item of res.data) {
        const text = [item?.ocorrencia, item?.decisao, item?.fonte]
          .filter(Boolean)
          .join(' — ');
        const receiptUrl = extractReceiptUrl(item, res.siteReceipts) || topReceipt;
        const isFalenciaItem = !/encerrad|encerramento|indeferid|improcedente/i.test(text) && /\bfal[eê]ncia\b|\bfalid[ao]\b|\bmassa\s+falida\b/i.test(text);
        const isRjItem = !/encerrad|encerramento|indeferid|extinção/i.test(text) && /\brecupera[cç][aã]o\b/i.test(text);

        if (isFalenciaItem) {
          isBankrupt = true;
          bankruptcies.push({
            type: 'falencia',
            court: item?.vara || item?.fonte || 'TST Banco de Falências',
            processNumber: item?.processo || undefined,
            date: item?.data || undefined,
            description: text || 'Decretação de falência (TST)',
            source: 'TST Banco de Falências',
            receiptUrl,
          });
        } else if (isRjItem) {
          isInRecovery = true;
        }
        if (text) summaries.push(text);
      }

      const foundResult: TstCheckResult = {
        verified: true,
        isInRecovery,
        isBankrupt,
        bankruptcies,
        details: summaries[0] ? `TST: ${summaries[0]}` : 'Registro localizado no Banco de Falências do TST',
        receiptUrl: topReceipt,
      };

      this.tstCache.set(cleanCnpj, {
        data: foundResult,
        expiresAt: Date.now() + TST_CACHE_TTL_MS,
      });
      return foundResult;
    }

    // Transient portal failure (e.g. 615) — NEVER cache
    return {
      verified: false,
      isInRecovery: false,
      isBankrupt: false,
      bankruptcies: [],
      details: res.errors[0] || res.codeMessage || '',
      receiptUrl: topReceipt,
    };
  }

  // Método para verificar listas das Juntas Comerciais
  async checkJuntasComerciais(_cnpj: string): Promise<{ isInRecovery: boolean; details: string }> {
    console.log('🏢 Juntas Comerciais check (structure ready)');
    return {
      isInRecovery: false,
      details: 'Estrutura preparada para integração com Juntas Comerciais',
    };
  }

  // Método para detectar padrões no nome da empresa ou sócios
  detectFromCompanyName(companyName: string, socios?: Array<any>): boolean {
    const patterns = [
      /\brecupera[cç][aã]o\s+judicial\b/i,
      /\bem\s+recupera[cç][aã]o\b/i,
      /\bsob\s+recupera[cç][aã]o\b/i,
      /\bjudicial\s+recovery\b/i,
      /\bem\s+rj\b/i,
      /\(\s*rj\s*\)/i,
      /\bfal[eê]ncia\b/i,
      /\bmassa\s+falida\b/i,
    ];

    const foundInName = patterns.some((re) => re.test(companyName || ''));

    if (foundInName) {
      console.log(`🏷️ Judicial recovery detected in company name: "${companyName}"`);
      return true;
    }

    if (socios && Array.isArray(socios)) {
      for (const socio of socios) {
        const nomeSocio = socio.nome || socio.nome_socio || '';
        const foundInSocio = patterns.some((re) => re.test(nomeSocio));

        if (foundInSocio) {
          console.log(`🏷️ Judicial recovery detected in partner: "${nomeSocio}"`);
          return true;
        }
      }
    }

    return false;
  }
}

export const judicialRecoveryService = new JudicialRecoveryService();
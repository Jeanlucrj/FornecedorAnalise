import axios from 'axios';
import {
  callInfosimples,
  extractReceiptUrl,
  isInfosimplesFeatureEnabled,
} from './infosimplesClient.js';

export interface BrasilApiCepResult {
  cep: string;
  street: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  addressMatch: boolean;
  latitude: string | null;
  longitude: string | null;
  googleMapsUrl: string | null;
  source: 'brasilapi-cep-v2';
}

export interface BrasilApiDomainResult {
  domain: string;
  status: string;
  active: boolean;
  expiresAt: string | null;
  hosts: string[];
  source: 'brasilapi-registrobr';
}

export interface PgfnDebtorsResult {
  hasDebts: boolean;
  totalDebt: number;
  totalDebtFormatted: string | null;
  totalTaxDebt: number;
  totalNonTaxDebt: number;
  debtsCount: number;
  naturezas: any[];
  unverified?: boolean;
  issue?: string;
  receiptUrl?: string;
  source: 'infosimples-pgfn-devedores';
  checkedAt: string;
}

export interface SintegraResult {
  status: 'found' | 'not_registered' | 'unverified';
  inscricaoEstadual: string | null;
  situacaoCadastral: string | null;
  regimeApuracao: string | null;
  uf: string | null;
  issue?: string;
  receiptUrl?: string;
  source: 'infosimples-sintegra';
  checkedAt: string;
}

export interface SimplesNacionalResult {
  optanteSimples: boolean;
  optanteMei: boolean;
  simplesSituacao: string;
  simeiSituacao: string;
  unverified?: boolean;
  issue?: string;
  receiptUrl?: string;
  source: 'infosimples-simples';
  checkedAt: string;
}

export interface IbamaResult {
  status: 'regular' | 'irregular' | 'not_applicable' | 'not_registered' | 'unverified';
  label: string;
  registro?: string | null;
  validadeData?: string | null;
  categorias?: any[];
  mensagem?: string | null;
  issue?: string;
  receiptUrl?: string;
  source: 'infosimples-ibama';
  checkedAt: string;
}

export interface SupplierEnrichmentResult {
  brasilApi: {
    cepVerification: BrasilApiCepResult | null;
    domainVerification: BrasilApiDomainResult | null;
  };
  pgfnDebtors: PgfnDebtorsResult | null;
  sintegra: SintegraResult | null;
  simplesNacional: SimplesNacionalResult | null;
  ibama: IbamaResult | null;
}

const ENRICHMENT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const FREE_WEBMAIL_DOMAINS = new Set([
  'gmail.com',
  'hotmail.com',
  'outlook.com',
  'yahoo.com',
  'yahoo.com.br',
  'uol.com.br',
  'bol.com.br',
  'terra.com.br',
  'ig.com.br',
  'globo.com',
  'live.com',
  'icloud.com',
]);

function normalizeText(value?: string | null): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function parseBrazilianNumber(value: any): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  const str = String(value || '').trim();
  if (!str) return 0;

  // Handle Brazilian formatted currencies ("R$ 1.234,56") vs standard decimals ("1234.56")
  const cleaned = str.replace(/[^\d.,-]/g, '');
  if (!cleaned) return 0;

  if (cleaned.includes(',')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

class SupplierEnrichmentService {
  private readonly sourceCache = new Map<string, { data: any; expiresAt: number }>();
  private readonly inFlight = new Map<string, Promise<SupplierEnrichmentResult>>();

  private async getOrFetchSource<T>(
    key: string,
    fetcher: () => Promise<T>,
    shouldCache: (value: T) => boolean
  ): Promise<T> {
    const cached = this.sourceCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      console.log(`⚡ Enrichment source cache hit [${key}]`);
      return cached.data as T;
    }

    const result = await fetcher();
    if (shouldCache(result)) {
      this.sourceCache.set(key, {
        data: result,
        expiresAt: Date.now() + ENRICHMENT_CACHE_TTL_MS,
      });
    }
    return result;
  }

  async enrichSupplier(
    cnpj: string,
    supplierData?: {
      address?: string | null;
      zipCode?: string | null;
      city?: string | null;
      state?: string | null;
      email?: string | null;
    }
  ): Promise<SupplierEnrichmentResult> {
    const cleanCnpj = cnpj.replace(/\D/g, '');
    const pending = this.inFlight.get(cleanCnpj);
    if (pending) {
      return pending;
    }

    const work = this.fetchAll(cleanCnpj, supplierData);
    this.inFlight.set(cleanCnpj, work);

    try {
      return await work;
    } finally {
      this.inFlight.delete(cleanCnpj);
    }
  }

  private async fetchAll(
    cleanCnpj: string,
    supplierData?: {
      address?: string | null;
      zipCode?: string | null;
      city?: string | null;
      state?: string | null;
      email?: string | null;
    }
  ): Promise<SupplierEnrichmentResult> {
    const [
      cepRes,
      domainRes,
      pgfnRes,
      sintegraRes,
      simplesRes,
      ibamaRes,
    ] = await Promise.allSettled([
      this.getOrFetchSource(
        `${cleanCnpj}:cep:${String(supplierData?.zipCode || '').replace(/\D/g, '')}`,
        () =>
          this.verifyCepBrasilApi(
            supplierData?.zipCode,
            supplierData?.city,
            supplierData?.state,
            supplierData?.address
          ),
        (v) => Boolean(v)
      ),
      this.getOrFetchSource(
        `${cleanCnpj}:domain:${String(supplierData?.email || '').trim().toLowerCase()}`,
        () => this.verifyDomainRegistroBr(supplierData?.email),
        (v) => Boolean(v)
      ),
      this.getOrFetchSource(
        `${cleanCnpj}:pgfn`,
        () => this.queryPgfnDebtors(cleanCnpj),
        (v) => Boolean(v && !v.unverified)
      ),
      this.getOrFetchSource(
        `${cleanCnpj}:sintegra:${String(supplierData?.state || '').trim().toUpperCase()}`,
        () => this.querySintegra(cleanCnpj, supplierData?.state),
        (v) => Boolean(v && v.status !== 'unverified')
      ),
      this.getOrFetchSource(
        `${cleanCnpj}:simples`,
        () => this.querySimplesNacional(cleanCnpj),
        (v) => Boolean(v && !v.unverified)
      ),
      this.getOrFetchSource(
        `${cleanCnpj}:ibama`,
        () => this.queryIbama(cleanCnpj),
        (v) => Boolean(v && v.status !== 'unverified')
      ),
    ]);

    return {
      brasilApi: {
        cepVerification: cepRes.status === 'fulfilled' ? cepRes.value : null,
        domainVerification: domainRes.status === 'fulfilled' ? domainRes.value : null,
      },
      pgfnDebtors: pgfnRes.status === 'fulfilled' ? pgfnRes.value : null,
      sintegra: sintegraRes.status === 'fulfilled' ? sintegraRes.value : null,
      simplesNacional: simplesRes.status === 'fulfilled' ? simplesRes.value : null,
      ibama: ibamaRes.status === 'fulfilled' ? ibamaRes.value : null,
    };
  }

  // Phase 1: BrasilAPI CEP v2 (free, address check + accurate Google Maps street/CEP query)
  async verifyCepBrasilApi(
    zipCode?: string | null,
    expectedCity?: string | null,
    expectedState?: string | null,
    fullAddress?: string | null
  ): Promise<BrasilApiCepResult | null> {
    const cleanCep = String(zipCode || '').replace(/\D/g, '');
    if (cleanCep.length !== 8) return null;

    try {
      const response = await axios.get(`https://brasilapi.com.br/api/cep/v2/${cleanCep}`, {
        timeout: 8000,
      });
      const data = response.data || {};
      const coords = data.location?.coordinates || {};
      const latitude = coords.latitude ? String(coords.latitude) : null;
      const longitude = coords.longitude ? String(coords.longitude) : null;

      // BrasilAPI open-cep frequently falls back to the city centroid (e.g. Praça da Sé in SP),
      // so build the Maps link from the exact supplier street address + city + state + formatted CEP.
      const formattedCep = `${cleanCep.slice(0, 5)}-${cleanCep.slice(5)}`;
      const primaryLine =
        (fullAddress && fullAddress.trim()) ||
        [data.street, data.neighborhood].filter(Boolean).join(', ');
      const queryParts = [
        primaryLine,
        data.city || expectedCity || '',
        data.state || expectedState || '',
        formattedCep,
        'Brasil',
      ].filter(Boolean);
      const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryParts.join(', '))}`;

      const cityMatches =
        !expectedCity || normalizeText(data.city) === normalizeText(expectedCity);
      const stateMatches =
        !expectedState || normalizeText(data.state) === normalizeText(expectedState);

      return {
        cep: String(data.cep || cleanCep),
        street: data.street || null,
        neighborhood: data.neighborhood || null,
        city: data.city || null,
        state: data.state || null,
        addressMatch: cityMatches && stateMatches,
        latitude,
        longitude,
        googleMapsUrl,
        source: 'brasilapi-cep-v2',
      };
    } catch (error: any) {
      console.warn(`⚠️ BrasilAPI CEP v2 failed (${cleanCep}):`, error?.message || 'Error');
      return null;
    }
  }

  // Phase 1: BrasilAPI Registro.br (free, corporate .br domain verification)
  async verifyDomainRegistroBr(email?: string | null): Promise<BrasilApiDomainResult | null> {
    const rawEmail = String(email || '').trim().toLowerCase();
    const atIdx = rawEmail.lastIndexOf('@');
    if (atIdx < 0) return null;

    const domain = rawEmail.slice(atIdx + 1).replace(/[^a-z0-9.-]/g, '');
    if (!domain || !domain.endsWith('.br') || FREE_WEBMAIL_DOMAINS.has(domain)) {
      return null;
    }

    try {
      const response = await axios.get(`https://brasilapi.com.br/api/registrobr/v1/${domain}`, {
        timeout: 8000,
      });
      const data = response.data || {};
      const status = String(data.status || 'UNKNOWN');

      return {
        domain,
        status,
        active: status === 'REGISTERED',
        expiresAt: data['expires-at'] || null,
        hosts: Array.isArray(data.hosts) ? data.hosts : [],
        source: 'brasilapi-registrobr',
      };
    } catch (error: any) {
      console.warn(`⚠️ BrasilAPI Registro.br failed (${domain}):`, error?.message || 'Error');
      return null;
    }
  }

  // Phase 2: Infosimples - PGFN Lista de Devedores (receita-federal/pgfn/devedores)
  async queryPgfnDebtors(cnpj: string): Promise<PgfnDebtorsResult | null> {
    if (!isInfosimplesFeatureEnabled('INFOSIMPLES_ENABLE_PGFN_DEBTORS')) {
      return null;
    }

    const res = await callInfosimples('receita-federal/pgfn/devedores', { cnpj });
    if (!res) return null;

    const checkedAt = new Date().toISOString();
    const item = res.data[0] || {};
    const receiptUrl = extractReceiptUrl(item, res.siteReceipts);

    if (res.code === 612) {
      return {
        hasDebts: false,
        totalDebt: 0,
        totalDebtFormatted: null,
        totalTaxDebt: 0,
        totalNonTaxDebt: 0,
        debtsCount: 0,
        naturezas: [],
        receiptUrl,
        source: 'infosimples-pgfn-devedores',
        checkedAt,
      };
    }

    if (res.code === 200 && [item.total_divida, item.total, item.total_tributario, item.total_nao_tributario].some(v => v != null && /\d/.test(String(v)))) {
      const totalDebt = parseBrazilianNumber(item.total_divida ?? item.total);
      const totalTaxDebt = parseBrazilianNumber(item.total_tributario);
      const totalNonTaxDebt = parseBrazilianNumber(item.total_nao_tributario);
      const naturezas = Array.isArray(item.naturezas_debitos) ? item.naturezas_debitos : [];
      const debtsCount = naturezas.length || (totalDebt > 0 || res.data.length > 0 ? 1 : 0);
      const hasDebts = totalDebt > 0 || totalTaxDebt > 0 || totalNonTaxDebt > 0 || naturezas.length > 0;
      const totalDebtFormatted =
        totalDebt > 0
          ? totalDebt.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
          : item.total_divida
            ? String(item.total_divida)
            : null;

      return {
        hasDebts,
        totalDebt,
        totalDebtFormatted,
        totalTaxDebt,
        totalNonTaxDebt,
        debtsCount,
        naturezas,
        receiptUrl,
        source: 'infosimples-pgfn-devedores',
        checkedAt,
      };
    }

    return {
      hasDebts: false,
      totalDebt: 0,
      totalDebtFormatted: null,
      totalTaxDebt: 0,
      totalNonTaxDebt: 0,
      debtsCount: 0,
      naturezas: [],
      unverified: true,
      issue: res.errors[0] || res.codeMessage || 'Consulta PGFN Dívida Aberta indisponível',
      receiptUrl,
      source: 'infosimples-pgfn-devedores',
      checkedAt,
    };
  }

  // Phase 3: Infosimples - SINTEGRA Unificada (sintegra/unificada)
  async querySintegra(cnpj: string, uf?: string | null): Promise<SintegraResult | null> {
    if (!isInfosimplesFeatureEnabled('INFOSIMPLES_ENABLE_SINTEGRA')) {
      return null;
    }

    const normalizedUf = String(uf || '').trim().toUpperCase();
    if (!normalizedUf) return null;

    const res = await callInfosimples('sintegra/unificada', {
      cnpj,
      uf: normalizedUf,
    });
    if (!res) return null;

    const checkedAt = new Date().toISOString();
    const item = res.data[0] || {};
    const receiptUrl = extractReceiptUrl(item, res.siteReceipts);

    if (res.code === 200) {
      return {
        status: 'found',
        inscricaoEstadual: item.inscricao_estadual || item.normalizado_inscricao_estadual || null,
        situacaoCadastral: item.situacao_cadastral || null,
        regimeApuracao: item.regime_apuracao || null,
        uf: normalizedUf,
        receiptUrl,
        source: 'infosimples-sintegra',
        checkedAt,
      };
    }

    if (res.code === 612) {
      return {
        status: 'not_registered',
        inscricaoEstadual: null,
        situacaoCadastral: 'Não contribuinte ICMS / Sem IE',
        regimeApuracao: null,
        uf: normalizedUf,
        receiptUrl,
        source: 'infosimples-sintegra',
        checkedAt,
      };
    }

    return {
      status: 'unverified',
      inscricaoEstadual: null,
      situacaoCadastral: null,
      regimeApuracao: null,
      uf: normalizedUf,
      issue: res.errors[0] || res.codeMessage || `SINTEGRA/${normalizedUf} indisponível`,
      receiptUrl,
      source: 'infosimples-sintegra',
      checkedAt,
    };
  }

  // Phase 3: Infosimples - Simples Nacional (receita-federal/simples)
  async querySimplesNacional(cnpj: string): Promise<SimplesNacionalResult | null> {
    if (!isInfosimplesFeatureEnabled('INFOSIMPLES_ENABLE_SIMPLES')) {
      return null;
    }

    const res = await callInfosimples('receita-federal/simples', { cnpj });
    if (!res) return null;

    const checkedAt = new Date().toISOString();
    const item = res.data[0] || {};
    const receiptUrl = extractReceiptUrl(item, res.siteReceipts);

    if (res.code === 200) {
      const simplesSituacao = String(item.simples_nacional_situacao || 'Não informado');
      const simeiSituacao = String(item.simei_situacao || 'Não informado');

      const optanteSimples =
        /optante/i.test(simplesSituacao) && !/n[aã]o\s+optante/i.test(simplesSituacao);
      const optanteMei =
        /(enquadrado|optante)/i.test(simeiSituacao) &&
        !/n[aã]o\s+(enquadrado|optante)/i.test(simeiSituacao);

      return {
        optanteSimples,
        optanteMei,
        simplesSituacao,
        simeiSituacao,
        receiptUrl,
        source: 'infosimples-simples',
        checkedAt,
      };
    }

    return {
      optanteSimples: false,
      optanteMei: false,
      simplesSituacao: 'Não verificado',
      simeiSituacao: 'Não verificado',
      unverified: true,
      issue: res.errors[0] || res.codeMessage || 'Consulta Simples Nacional indisponível',
      receiptUrl,
      source: 'infosimples-simples',
      checkedAt,
    };
  }

  // Phase 3: Infosimples - IBAMA Certificado de Regularidade (ibama/certificado-regularidade)
  async queryIbama(cnpj: string): Promise<IbamaResult | null> {
    if (!isInfosimplesFeatureEnabled('INFOSIMPLES_ENABLE_IBAMA')) {
      return null;
    }

    const res = await callInfosimples('ibama/certificado-regularidade', { cnpj });
    if (!res) return null;

    const checkedAt = new Date().toISOString();
    const item = res.data[0] || {};
    const receiptUrl = extractReceiptUrl(item, res.siteReceipts);

    if (res.code === 612) {
      return {
        status: 'not_registered',
        label: 'Sem registro na consulta ao IBAMA',
        receiptUrl,
        source: 'infosimples-ibama',
        checkedAt,
      };
    }

    if (res.code === 200) {
      const msg = String(item.mensagem || '').trim();
      const msgLower = msg.toLowerCase();

      const notIssued =
        msgLower.includes('não possui certificado de regularidade') ||
        msgLower.includes('nao possui certificado de regularidade') ||
        msgLower.includes('não possui registro') ||
        msgLower.includes('nao possui registro') ||
        (!item.validade_data &&
          (!Array.isArray(item.categorias) || item.categorias.length === 0) &&
          !msgLower.includes('constam impedimentos') &&
          !msgLower.includes('embargo'));

      if (notIssued) {
        return {
          status: 'unverified',
          label: 'Sem certificado emitido',
          registro: item.registro || null,
          validadeData: null,
          categorias: Array.isArray(item.categorias) ? item.categorias : [],
          mensagem: msg || null,
          receiptUrl,
          source: 'infosimples-ibama',
          checkedAt,
        };
      }

      const isIrregular =
        msgLower.includes('situação irregular') ||
        msgLower.includes('situacao irregular') ||
        msgLower.includes('constam impedimentos') ||
        msgLower.includes('há impedimentos') ||
        msgLower.includes('ha impedimentos') ||
        msgLower.includes('embargo') ||
        msgLower.includes('autuação') ||
        msgLower.includes('autuacao') ||
        msgLower.includes('não está regular') ||
        msgLower.includes('nao esta regular');

      if (isIrregular) {
        return {
          status: 'irregular',
          label: 'Pendência ambiental no IBAMA',
          registro: item.registro || null,
          validadeData: item.validade_data || null,
          categorias: Array.isArray(item.categorias) ? item.categorias : [],
          mensagem: msg || 'Irregularidade cadastral ou ambiental no IBAMA',
          receiptUrl,
          source: 'infosimples-ibama',
          checkedAt,
        };
      }

      return {
        status: 'regular',
        label: 'Regular no IBAMA',
        registro: item.registro || null,
        validadeData: item.validade_data || null,
        categorias: Array.isArray(item.categorias) ? item.categorias : [],
        mensagem: msg || null,
        receiptUrl,
        source: 'infosimples-ibama',
        checkedAt,
      };
    }

    return {
      status: 'unverified',
      label: 'Não verificado',
      issue: res.errors[0] || res.codeMessage || 'Consulta IBAMA indisponível',
      receiptUrl,
      source: 'infosimples-ibama',
      checkedAt,
    };
  }
}

export const supplierEnrichmentService = new SupplierEnrichmentService();

import { publicApisService } from './publicApisService.js';
import {
  callInfosimples,
  evaluateValidityStatus,
  extractReceiptUrl,
  hasInfosimplesToken,
  isInfosimplesFeatureEnabled,
  parseBrOrIsoDate,
  type InfosimplesResponse,
} from './infosimplesClient.js';

interface CertificateData {
  noDocument?: boolean;
  debtResult?: string;
  processCount?: number;
  status: 'valid' | 'invalid' | 'expired' | 'expiring' | 'unverified';
  expiryDate: Date | null;
  issue?: string;
  note?: string;
  source: string;
  documentNumber?: string;
  receiptUrl?: string;
  checkedAt?: string;
}

interface CertificatesResponse {
  federal: CertificateData;
  state: CertificateData;
  municipal: CertificateData;
  labor: CertificateData;
  fgts?: CertificateData;
  source: string;
}

const CERTIFICATES_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

class CertificatesService {
  private readonly certCache = new Map<string, { data: CertificateData; expiresAt: number }>();
  private readonly inFlight = new Map<string, Promise<CertificatesResponse>>();
  private readonly citiesRequiringIm = new Set<string>(['RIO DE JANEIRO:RJ']);

  private normalizeCityKey(municipio: string, uf: string): string {
    const cleanCity = municipio
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toUpperCase();
    return `${cleanCity}:${uf.trim().toUpperCase()}`;
  }

  private getToken(): boolean {
    return hasInfosimplesToken();
  }

  private isDefinitiveStatus(status: CertificateData['status']): boolean {
    return status === 'valid' || status === 'invalid' || status === 'expired' || status === 'expiring';
  }

  private async getOrFetchCertificate(
    cacheKey: string,
    useCache: boolean,
    fetcher: () => Promise<CertificateData>
  ): Promise<CertificateData> {
    if (useCache) {
      const cached = this.certCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        console.log(`⚡ Certificate cache hit [${cacheKey}] (${cached.data.status})`);
        return cached.data;
      }
    }
    const result = await fetcher();
    if (useCache && this.isDefinitiveStatus(result.status)) {
      this.certCache.set(cacheKey, {
        data: result,
        expiresAt: Date.now() + CERTIFICATES_CACHE_TTL_MS,
      });
    }
    return result;
  }

  private async callInfosimples(
    servicePath: string,
    params: Record<string, any>
  ): Promise<InfosimplesResponse | null> {
    return callInfosimples(servicePath, params);
  }

  private parseBrOrIsoDate(value?: string | null): Date | null {
    return parseBrOrIsoDate(value);
  }

  private evaluateValidityStatus(expiryDate: Date | null): CertificateData['status'] {
    if (!expiryDate) return 'unverified';
    return evaluateValidityStatus(expiryDate);
  }

  private extractReceiptUrl(item: any, siteReceipts: string[]): string | undefined {
    return extractReceiptUrl(item, siteReceipts);
  }

  async single(key: 'federal'|'state'|'municipal'|'labor'|'fgts', cnpj: string, city?: string|null, state?: string|null) {
    const id = cnpj.replace(/\D/g,'');
    const data = {endereco:{municipio:city, uf:state}};
    switch (key) {
      case 'federal': return this.getFederalCertificate(id,data);
      case 'state': return this.getStateCertificate(id,data);
      case 'municipal': return this.getMunicipalCertificate(id, (await publicApisService.getCnpjData(id).catch(() => null)) ?? data);
      case 'labor': return this.getLaborCertificate(id,data);
      case 'fgts': return this.getFgtsCertificate(id);
    }
  }

  async getCertificates(cnpj: string): Promise<CertificatesResponse> {
    const cleanCnpj = cnpj.replace(/\D/g, '');
    const hasToken = this.getToken();

    if (hasToken) {
      const pending = this.inFlight.get(cleanCnpj);
      if (pending) {
        return pending;
      }
    }

    const work = this.fetchCertificatesInternal(cleanCnpj, hasToken);
    if (hasToken) {
      this.inFlight.set(cleanCnpj, work);
    }

    try {
      return await work;
    } finally {
      this.inFlight.delete(cleanCnpj);
    }
  }

  private async fetchCertificatesInternal(
    cleanCnpj: string,
    hasToken: boolean
  ): Promise<CertificatesResponse> {
    console.log(`🏛️ Fetching real certificates data for CNPJ: ${cleanCnpj}`);

    try {
      const publicData = await publicApisService.getCnpjData(cleanCnpj).catch(() => null);

      // Consultar as 5 certidões (Federal, Trabalhista, Estadual, Municipal, FGTS) em paralelo com cache individual
      const [
        federalData,
        laborData,
        stateData,
        municipalData,
        fgtsData
      ] = await Promise.allSettled([
        this.getOrFetchCertificate(`${cleanCnpj}:federal`, hasToken, () => this.getFederalCertificate(cleanCnpj, publicData)),
        this.getOrFetchCertificate(`${cleanCnpj}:labor`, hasToken, () => this.getLaborCertificate(cleanCnpj, publicData)),
        this.getOrFetchCertificate(`${cleanCnpj}:state`, hasToken, () => this.getStateCertificate(cleanCnpj, publicData)),
        this.getOrFetchCertificate(`${cleanCnpj}:municipal`, hasToken, () => this.getMunicipalCertificate(cleanCnpj, publicData)),
        this.getOrFetchCertificate(`${cleanCnpj}:fgts`, hasToken, () => this.getFgtsCertificate(cleanCnpj)),
      ]);

      const result: CertificatesResponse = {
        federal: federalData.status === 'fulfilled' ? federalData.value : this.getDefaultCertificate('Federal'),
        labor: laborData.status === 'fulfilled' ? laborData.value : this.getDefaultCertificate('Trabalhista'),
        state: stateData.status === 'fulfilled' ? stateData.value : this.getDefaultCertificate('Estadual'),
        municipal: municipalData.status === 'fulfilled' ? municipalData.value : this.getDefaultCertificate('Municipal'),
        fgts: fgtsData.status === 'fulfilled' ? fgtsData.value : this.getDefaultCertificate('FGTS'),
        source: hasToken ? 'infosimples-api-v2' : 'public-analysis'
      };

      console.log(`✅ Certificates retrieved: Federal(${result.federal.status}), Labor(${result.labor.status}), State(${result.state.status}), Municipal(${result.municipal.status}), FGTS(${result.fgts?.status})`);

      return result;

    } catch (error) {
      console.error('❌ Error fetching certificates:', error);
      return this.getFallbackCertificates(cleanCnpj);
    }
  }

  // Federal - CND (Certidão Negativa de Débitos) via Infosimples Receita/PGFN
  private async getFederalCertificate(cnpj: string, _data: unknown) {
    return await this.queryOfficialCNDAPI(cnpj) ?? this.getDefaultCertificate('Federal');
  }

  private async getLaborCertificate(cnpj: string, _data: unknown) {
    return await this.queryTSTPortal(cnpj) ?? this.getDefaultCertificate('Trabalhista');
  }

  private async getStateCertificate(cnpj: string, data: any) {
    const uf = data?.endereco?.uf?.trim().toUpperCase();
    return (uf && await this.queryStateCertificateSystem(cnpj, uf)) || this.getDefaultCertificate('Estadual');
  }

  private async getMunicipalCertificate(cnpj: string, data: any) {
    const uf = data?.endereco?.uf?.trim().toUpperCase();
    const city = data?.endereco?.municipio?.trim();
    return (uf && city && await this.queryMunicipalCertificateSystem(cnpj, city, uf, data?.municipalRegistration)) || this.getDefaultCertificate('Municipal');
  }

  private buildInfosimplesStandardResult(
    item: any,
    siteReceipts: string[],
    source: string,
    defaultInvalidIssue: string
  ): CertificateData {
    const checkedAt = new Date().toISOString();
    const expiryDate =
      this.parseBrOrIsoDate(
        item?.validade_data || item?.validade || item?.data_validade
      ) || null;
    const documentNumber =
      item?.certidao_codigo || item?.numero_autenticacao || item?.numero_controle || item?.codigo_controle || item?.numero_certidao || item?.certidao || undefined;
    const receiptUrl = this.extractReceiptUrl(item, siteReceipts);

    const textCombined = [item?.certidao, item?.tipo_certidao, item?.comprovante_tipo, item?.descricao, item?.situacao, item?.mensagem]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    const hasPositiveWithEffect =
      textCombined.includes('efeitos de negativa') || textCombined.includes('efeito de negativa');

    if (hasPositiveWithEffect) {
      return {
        status: this.evaluateValidityStatus(expiryDate),
        expiryDate,
        note: 'Positiva com efeitos de negativa (regular)',
        source,
        documentNumber: documentNumber ? String(documentNumber) : undefined,
        receiptUrl,
        checkedAt,
      };
    }

    const explicitNegativa = item?.conseguiu_emitir_certidao_negativa === true ||
      (item?.debitos_pgfn === false && item?.debitos_rfb === false) ||
      /certid[aã]o negativa/.test(textCombined) && item?.conseguiu_emitir_certidao_negativa !== false;
    const explicitPositivaOrDebts = item?.debitos_pgfn === true || item?.debitos_rfb === true ||
      /certid[aã]o positiva/.test(textCombined) ||
      (!explicitNegativa && !/(?:n[aã]o|nada) consta/.test(textCombined) &&
        /consta(?:m|\(m\))? d[eé]bito|situa[cç][aã]o irregular/.test(textCombined));

    if (explicitPositivaOrDebts) {
      return {
        status: 'invalid',
        expiryDate,
        issue: String(item?.mensagem || item?.situacao || defaultInvalidIssue),
        source,
        documentNumber: documentNumber ? String(documentNumber) : undefined,
        receiptUrl,
        checkedAt,
      };
    }

    if (explicitNegativa) {
      return {
        status: this.evaluateValidityStatus(expiryDate),
        expiryDate,
        source,
        documentNumber: documentNumber ? String(documentNumber) : undefined,
        receiptUrl,
        checkedAt,
      };
    }

    return {
      status: 'unverified',
      expiryDate: null,
      issue: String(item?.mensagem || item?.situacao || 'Retorno inconclusivo do portal oficial'),
      source,
      documentNumber: documentNumber ? String(documentNumber) : undefined,
      receiptUrl,
      checkedAt,
    };
  }

  // API Federal CND Receita/PGFN (Infosimples: receita-federal/pgfn)
  private async queryOfficialCNDAPI(cnpj: string): Promise<CertificateData | null> {
    let res = await this.callInfosimples('receita-federal/pgfn', { cnpj });
    let source = 'infosimples-pgfn';
    if (!res || [609,611,615,619].includes(res.code)) {
      const copy = await this.callInfosimples('receita-federal/pgfn/2via', {cnpj});
      if (copy?.code === 612) return {
        status:'unverified', noDocument:true, expiryDate:null, source:'infosimples-pgfn-2via',
        issue:copy.errors[0] || 'Nenhuma certidão disponível para segunda via.',
        checkedAt:new Date().toISOString(), receiptUrl:this.extractReceiptUrl(null,copy.siteReceipts)
      };
      if (copy?.code === 200 && copy.data.length) { res = copy; source = 'infosimples-pgfn-2via'; }
    }
    if (!res) return null;

    const checkedAt = new Date().toISOString();
    if (res.code === 200 && res.data.length > 0) {
      return this.buildInfosimplesStandardResult(
        res.data[0],
        res.siteReceipts,
        source,
        'Débitos ou pendências federais na RFB/PGFN'
      );
    }

    const detail = res.errors[0] || res.codeMessage || 'Consulta RFB/PGFN indisponível';
    return {
      status: 'unverified',
      expiryDate: null,
      issue: `RFB/PGFN: ${detail}`,
      source: 'infosimples-pgfn',
      receiptUrl: this.extractReceiptUrl(null, res.siteReceipts),
      checkedAt,
    };
  }

  // Portal TST para CNDT Trabalhista (Infosimples: tribunal/tst/cndt)
  private async queryTSTPortal(cnpj: string): Promise<CertificateData | null> {
    const res = await this.callInfosimples('tribunal/tst/cndt', { cnpj });
    if (!res) return null;

    const checkedAt = new Date().toISOString();
    if (res.code === 200 && res.data.length > 0) {
      const item = res.data[0];
      const expiryDate =
        this.parseBrOrIsoDate(item?.validade_data || item?.validade) ||
        null;
      const documentNumber = item?.certidao_codigo || item?.certidao || undefined;
      const receiptUrl = this.extractReceiptUrl(item, res.siteReceipts);
      const constaText = String(item?.consta ?? '').toLowerCase().trim();
      const processosCount = Number(item?.total_de_processos || 0);
      const tstText = [item?.certidao, item?.mensagem, item?.situacao]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const hasPositiveWithEffect =
        tstText.includes('efeitos de negativa') || tstText.includes('efeito de negativa');

      if (hasPositiveWithEffect) {
        return {
          status: this.evaluateValidityStatus(expiryDate),
          expiryDate,
          note: 'Positiva com efeitos de negativa (regular)',
          source: 'infosimples-tst-cndt',
          documentNumber: documentNumber ? String(documentNumber) : undefined,
          receiptUrl,
          checkedAt,
        };
      }

      const hasLaborDebts =
        item?.consta === true ||
        (constaText === 'true' || (constaText.includes('consta') && !constaText.includes('não') && !constaText.includes('nao') && !constaText.includes('nada'))) ||
        tstText.includes('certidão positiva') ||
        (processosCount > 0 && item?.consta !== false);

      if (hasLaborDebts) {
        return {
          processCount: item.total_de_processos != null && Number.isFinite(processosCount) ? processosCount : undefined,
          status: 'invalid',
          expiryDate,
          issue:
            String(
              item?.mensagem ||
                (processosCount > 0
                  ? `${processosCount} processo(s) trabalhista(s) no BNDT/TST`
                  : 'Débitos trabalhistas encontrados no BNDT/TST')
            ),
          source: 'infosimples-tst-cndt',
          documentNumber: documentNumber ? String(documentNumber) : undefined,
          receiptUrl,
          checkedAt,
        };
      }

      if (
        item?.consta === false ||
        constaText === 'false' ||
        constaText.includes('não consta') ||
        constaText.includes('nao consta') ||
        constaText.includes('nada consta') ||
        item?.conseguiu_emitir_certidao_negativa === true
      ) {
        return {
          status: this.evaluateValidityStatus(expiryDate),
          expiryDate,
          source: 'infosimples-tst-cndt',
          documentNumber: documentNumber ? String(documentNumber) : undefined,
          receiptUrl,
          checkedAt,
        };
      }

      return {
        status: 'unverified',
        expiryDate: null,
        issue: String(item?.mensagem || 'Retorno inconclusivo no TST/CNDT'),
        source: 'infosimples-tst-cndt',
        documentNumber: documentNumber ? String(documentNumber) : undefined,
        receiptUrl,
        checkedAt,
      };
    }

    const detail = res.errors[0] || res.codeMessage || 'Consulta TST/CNDT indisponível';
    return {
      status: 'unverified',
      expiryDate: null,
      issue: `TST/CNDT: ${detail}`,
      source: 'infosimples-tst-cndt',
      receiptUrl: this.extractReceiptUrl(null, res.siteReceipts),
      checkedAt,
    };
  }

  // Fallback SP quando SEFAZ/SP está pausada por conta do SIDEB/gov.br (Infosimples: pge/sp/divida-ativa)
  private async queryPgeSpDividaAtiva(cnpj: string): Promise<CertificateData | null> {
    const res = await this.callInfosimples('pge/sp/divida-ativa', { cnpj });
    if (!res) return null;

    const checkedAt = new Date().toISOString();
    const item = res.data[0] || {};
    const receiptUrl = this.extractReceiptUrl(item, res.siteReceipts);
    const defaultExpiry = null;

    if (res.code === 612) {
      return {
        status: 'valid',
        expiryDate: defaultExpiry,
        note: 'Nada consta na Dívida Ativa Estadual (PGE/SP)',
        source: 'infosimples-pge-sp-divida-ativa',
        receiptUrl,
        checkedAt,
      };
    }

    if (res.code === 200) {
      const cdaCount = Number(
        item.cdas_quantidade ?? (Array.isArray(item.cdas_lista) ? item.cdas_lista.length : NaN)
      );

      if (!item.cda && cdaCount === 0) {
        return {
          status: 'valid',
          expiryDate: defaultExpiry,
          note: 'Nada consta na Dívida Ativa Estadual (PGE/SP)',
          source: 'infosimples-pge-sp-divida-ativa',
          receiptUrl,
          checkedAt,
        };
      }

      if (cdaCount > 0 || item.cda) {
        const totalValue = item.cdas_valor_total || item.normalizado_saldo || '';
        return {
          status: 'invalid',
          expiryDate: defaultExpiry,
          issue: `${cdaCount || 1} débito(s) inscrito(s) na Dívida Ativa de SP (PGE/SP)${totalValue ? ` (${totalValue})` : ''}`,
          source: 'infosimples-pge-sp-divida-ativa',
          documentNumber: item.cda ? String(item.cda) : undefined,
          receiptUrl,
          checkedAt,
        };
      }
    }

    return null;
  }

  // Fallback RJ quando SEFAZ/RJ está indisponível (Infosimples: pge/rj/divida-ativa)
  private async queryPgeRjDividaAtiva(cnpj: string): Promise<CertificateData | null> {
    const res = await this.callInfosimples('pge/rj/divida-ativa', { cnpj });
    if (!res) return null;

    const checkedAt = new Date().toISOString();
    const item = res.data[0] || {};
    const receiptUrl = this.extractReceiptUrl(item, res.siteReceipts);
    const defaultExpiry = null;

    if (res.code === 612) {
      return {
        status: 'valid',
        expiryDate: defaultExpiry,
        note: 'Nada consta na Dívida Ativa Estadual (PGE/RJ)',
        source: 'infosimples-pge-rj-divida-ativa',
        receiptUrl,
        checkedAt,
      };
    }

    if (res.code === 200) {
      const debitosList = Array.isArray(item.debitos)
        ? item.debitos
        : Array.isArray(item.cdas)
          ? item.cdas
          : [];
      const debitCount = Number(
        item.quantidade_debitos ?? (debitosList.length > 0 ? debitosList.length : res.data.length)
      );
      const rawTotal = item.normalizado_valor_total ?? item.valor_total ?? '';
      const numericTotal =
        typeof rawTotal === 'number'
          ? rawTotal
          : Number(String(rawTotal).replace(/[^\d.,-]/g, '').replace(/\./g, '').replace(',', '.')) || 0;

      const textCombined = [item.mensagem, item.situacao, res.codeMessage]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (
        (debitCount === 0 && numericTotal === 0) ||
        textCombined.includes('nada consta') ||
        textCombined.includes('não foram encontrados') ||
        textCombined.includes('nao foram encontrados')
      ) {
        return {
          status: 'valid',
          expiryDate: defaultExpiry,
          note: 'Nada consta na Dívida Ativa Estadual (PGE/RJ)',
          source: 'infosimples-pge-rj-divida-ativa',
          receiptUrl,
          checkedAt,
        };
      }

      if (debitCount > 0 || numericTotal > 0 || res.data.length > 0) {
        const formattedTotal =
          numericTotal > 0
            ? numericTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
            : String(item.valor_total || '');
        return {
          status: 'invalid',
          expiryDate: defaultExpiry,
          issue: `${debitCount || res.data.length} débito(s) inscrito(s) na Dívida Ativa do RJ (PGE/RJ)${formattedTotal ? ` (${formattedTotal})` : ''}`,
          source: 'infosimples-pge-rj-divida-ativa',
          documentNumber: item.certidao || item.cda ? String(item.certidao || item.cda) : undefined,
          receiptUrl,
          checkedAt,
        };
      }
    }

    return null;
  }

  // Sistema estadual específico por UF (Infosimples: sefaz/certidao-debitos)
  private async queryStateCertificateSystem(cnpj: string, uf: string): Promise<CertificateData | null> {
    if (process.env.INFOSIMPLES_ENABLE_STATE === 'false') {
      return null;
    }

    const normalizedUf = uf.trim().toUpperCase();
    const res = await this.callInfosimples('sefaz/certidao-debitos', {
      cnpj,
      uf: normalizedUf,
    });

    const checkedAt = new Date().toISOString();
    const source = `infosimples-sefaz-${normalizedUf.toLowerCase()}`;

    if (res && res.code === 200 && res.data.length > 0) {
      return this.buildInfosimplesStandardResult(
        res.data[0],
        res.siteReceipts,
        source,
        `Pendências fiscais na SEFAZ/${normalizedUf}`
      );
    }

    if (normalizedUf === 'SP') {
      const pgeFallback = await this.queryPgeSpDividaAtiva(cnpj);
      if (pgeFallback) {
        return { ...pgeFallback, status: 'unverified', debtResult: pgeFallback.issue || pgeFallback.note, issue: undefined, note: 'A consulta à PGE não substitui a certidão estadual.' };
      }
    }

    if (normalizedUf === 'RJ') {
      const pgeRjFallback = await this.queryPgeRjDividaAtiva(cnpj);
      if (pgeRjFallback) {
        return { ...pgeRjFallback, status: 'unverified', debtResult: pgeRjFallback.issue || pgeRjFallback.note, issue: undefined, note: 'A consulta à PGE não substitui a certidão estadual.' };
      }
    }

    if (!res) return null;

    const detail = res.errors[0] || res.codeMessage || `Portal SEFAZ/${normalizedUf} indisponível`;
    return {
      status: 'unverified',
      expiryDate: null,
      issue: `SEFAZ/${normalizedUf}: ${detail}`,
      source,
      receiptUrl: this.extractReceiptUrl(null, res.siteReceipts),
      checkedAt,
    };
  }

  // Sistema municipal específico (Infosimples: pref/cnd)
  private async queryMunicipalCertificateSystem(
    cnpj: string,
    municipio: string,
    uf: string,
    municipalRegistration?: string
  ): Promise<CertificateData | null> {
    if (process.env.INFOSIMPLES_ENABLE_MUNICIPAL === 'false') {
      return null;
    }

    const normalizedUf = uf.trim().toUpperCase();
    const cityKey = this.normalizeCityKey(municipio, normalizedUf);
    const defaultExpiry = null;
    const checkedAt = new Date().toISOString();
    let source = 'infosimples-pref-cnd';

    const registration = String(municipalRegistration || '').replace(/\D/g, '');
    const email = process.env.INFOSIMPLES_RECEIPT_EMAIL?.trim();
    if (this.citiesRequiringIm.has(cityKey) && (!registration || !email)) {
      return {
        status: 'unverified',
        expiryDate: defaultExpiry,
        issue: !registration ? 'A prefeitura exige a inscrição municipal. As fontes cadastrais consultadas não retornaram esse número para o CNPJ.' : 'A prefeitura exige e-mail de recebimento. Não há endereço de recebimento configurado.',
        source,
        checkedAt,
      };
    }

    let res = await this.callInfosimples('pref/cnd', {
      cnpj,
      uf: normalizedUf,
      municipio: municipio.trim(),
      ...(registration ? {inscricao_municipal:registration} : {}),
      ...(email && this.citiesRequiringIm.has(cityKey) ? {email} : {}),
    });
    if (cityKey === 'SAO PAULO:SP' && (!res || [609,615,619].includes(res.code))) {
      const local = await this.callInfosimples('pref/sp/sao-paulo/ctm', {cnpj});
      if (local?.code === 200 && local.data.length) { res = local; source = 'infosimples-pref-sp-ctm'; }
    }
    if (!res) return null;

    if (res.code === 200 && res.data.length > 0) {
      return this.buildInfosimplesStandardResult(
        res.data[0],
        res.siteReceipts,
        source,
        `Pendências fiscais na Prefeitura de ${municipio}/${normalizedUf}`
      );
    }

    const rawDetail = res.errors[0] || res.codeMessage || `Portal municipal ${municipio}/${normalizedUf} indisponível`;
    if (res.code === 606 && /inscricao_municipal|inscri[cç][aã]o\s+municipal/i.test(rawDetail)) {
      this.citiesRequiringIm.add(cityKey);
      return {
        status: 'unverified',
        expiryDate: defaultExpiry,
        issue: !registration ? 'A prefeitura exige a inscrição municipal. As fontes cadastrais consultadas não retornaram esse número para o CNPJ.' : 'A prefeitura exige e-mail de recebimento. Não há endereço de recebimento configurado.',
        source,
        receiptUrl: this.extractReceiptUrl(null, res.siteReceipts),
        checkedAt,
      };
    }

    return {
      status: 'unverified',
      expiryDate: defaultExpiry,
      issue: `Prefeitura ${municipio}/${normalizedUf}: ${rawDetail}`,
      source,
      receiptUrl: this.extractReceiptUrl(null, res.siteReceipts),
      checkedAt,
    };
  }

  // FGTS / CRF - Certificado de Regularidade do Empregador (Infosimples: caixa/regularidade)
  private async getFgtsCertificate(cnpj: string): Promise<CertificateData> {
    if (!isInfosimplesFeatureEnabled('INFOSIMPLES_ENABLE_FGTS')) {
      return {
        status: 'unverified',
        expiryDate: null,
        issue: 'Portal Caixa FGTS não integrado — configure INFOSIMPLES_API_TOKEN',
        source: 'fgts-default',
      };
    }

    const res = await this.callInfosimples('caixa/regularidade', { cnpj });
    const checkedAt = new Date().toISOString();
    const defaultExpiry = null;

    if (!res) {
      return {
        status: 'unverified',
        expiryDate: defaultExpiry,
        issue: 'Não foi possível verificar o FGTS/CRF na Caixa',
        source: 'infosimples-caixa-fgts',
        checkedAt,
      };
    }

    if (res.code === 200 && res.data.length > 0) {
      const item = res.data[0];
      const situacao = String(item?.situacao || '').toLowerCase();
      const isIrregular =
        situacao.includes('irregular') ||
        situacao.includes('não regular') ||
        situacao.includes('nao regular') ||
        situacao.includes('impedi');
      const isRegular = !isIrregular && situacao.includes('regular');

      const expiryDate =
        this.parseBrOrIsoDate(item?.validade_fim_data || item?.validade_data) || defaultExpiry;
      const documentNumber = item?.crf || item?.inscricao || undefined;
      const receiptUrl = this.extractReceiptUrl(item, res.siteReceipts);

      if (isRegular) {
        return {
          status: this.evaluateValidityStatus(expiryDate),
          expiryDate,
          source: 'infosimples-caixa-fgts',
          documentNumber: documentNumber ? String(documentNumber) : undefined,
          receiptUrl,
          checkedAt,
        };
      }

      if (isIrregular) {
        return {
          status: 'invalid',
          expiryDate,
          issue: String(item?.situacao || 'Irregularidade perante o FGTS (Caixa)'),
          source: 'infosimples-caixa-fgts',
          documentNumber: documentNumber ? String(documentNumber) : undefined,
          receiptUrl,
          checkedAt,
        };
      }

      return {
        status: 'unverified',
        expiryDate: null,
        issue: String(item?.situacao || 'Retorno inconclusivo no portal FGTS/Caixa'),
        source: 'infosimples-caixa-fgts',
        documentNumber: documentNumber ? String(documentNumber) : undefined,
        receiptUrl,
        checkedAt,
      };
    }

    const detail = res.errors[0] || res.codeMessage || 'Consulta FGTS/CRF indisponível';
    return {
      status: 'unverified',
      expiryDate: defaultExpiry,
      issue: `FGTS/Caixa: ${detail}`,
      source: 'infosimples-caixa-fgts',
      receiptUrl: this.extractReceiptUrl(null, res.siteReceipts),
      checkedAt,
    };
  }

  // Análise heurística melhorada para problemas trabalhistas
  private getDefaultCertificate(type: string): CertificateData {
    return {status: 'unverified', expiryDate: null, source: 'unavailable', note: type + ' sem comprovação'};
  }

  private getFallbackCertificates(_cnpj: string): CertificatesResponse {
    return {
      federal: this.getDefaultCertificate('Federal'), labor: this.getDefaultCertificate('Trabalhista'),
      state: this.getDefaultCertificate('Estadual'), municipal: this.getDefaultCertificate('Municipal'),
      fgts: this.getDefaultCertificate('FGTS'), source: 'unavailable'
    };
  }
}

export const certificatesService = new CertificatesService();
import { withBilling } from './infosimplesClient.js';
import axios from 'axios';
import { publicApisService, type PublicCnpjData } from './publicApisService.js';
import { judicialRecoveryService } from './judicialRecoveryService.js';
import { certificatesService } from './certificatesService.js';
import { riskAnalysisService, RiskAnalysisData } from './riskAnalysisService.js';
import { supplierEnrichmentService } from './supplierEnrichmentService.js';

interface SupplierData {
  companyName: string;
  tradeName?: string;
  legalStatus: string;
  legalSituation: string;
  companySize: string;
  cnaeCode: string;
  cnaeDescription: string;
  openingDate: Date | null;
  shareCapital: number;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  phone?: string;
  email?: string;
  naturezaJuridica: string;
  partners?: Array<{
    name: string;
    cpfCnpj: string;
    qualification: string;
    sharePercentage: number | null;
    entryDate?: Date;
  }>;
}

interface ComprehensiveAnalysis {
  cadastralStatus: any;
  financialHealth: any;
  certificates: any;
  legalIssues: any;
  riskAnalysis?: RiskAnalysisData;
  enrichmentData?: any;
  enrichedRiskAnalysis?: any;
  dataSource: string;
  apiCost: number;
  processingTime: number;
}

class CNPJService {
  private readonly apiKey: string;

  constructor() {
    // Use environment variables for API keys (optional - para APIs pagas futuras)
    this.apiKey = process.env.CNPJ_API_KEY ||
      process.env.DATASUTRA_API_KEY ||
      process.env.KRIPTOS_API_KEY ||
      '';

    if (!this.apiKey) {
      console.log('ℹ️ No paid CNPJ API key configured. Using free public APIs only.');
    }
  }

  async getSupplierData(cnpj: string): Promise<SupplierData> {
    try {
      // Tentar APIs públicas primeiro (OpenCNPJ, BrasilAPI, CNPJá e ReceitaWS)
      console.log(`🔍 Fetching CNPJ from public APIs...`);
      const publicData = await publicApisService.getCnpjData(cnpj);
      if (publicData) {
        console.log(`✅ Data retrieved from ${publicData.source}`);
        const supplierData = this.transformPublicDataToSupplierData(publicData);
        return supplierData;
      }

      // Se todas as APIs públicas falharam, tentar CNPJ.ws como último recurso
      const cleanCnpj = cnpj.replace(/\D/g, '');
      console.log(`🔍 Trying CNPJ.ws as last resort...`);

      const response = await axios.get(`https://publica.cnpj.ws/cnpj/${cleanCnpj}`, {
        timeout: 15000,
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'e-Supplier/1.0',
        },
      });

      const data = response.data;

      console.log(`✅ Data retrieved from CNPJ.ws`);
      return {
        companyName: data.razao_social || '',
        tradeName: data.nome_fantasia || undefined,
        legalStatus: this.mapCnpjWsStatus(data),
        legalSituation: 'REGULAR',
        companySize: this.mapCompanySize(data.porte?.descricao || ''),
        cnaeCode: data.estabelecimento?.atividade_principal?.id || data.cnae_principal?.codigo || '',
        cnaeDescription: data.estabelecimento?.atividade_principal?.descricao || data.cnae_principal?.descricao || '',
        openingDate: this.parseBrazilianDate(data.estabelecimento?.data_inicio_atividade),
        shareCapital: this.parseCapitalSocial(data.capital_social || '0'),
        address: this.formatCnpjWsAddress(data),
        city: data.estabelecimento?.cidade?.nome || data.municipio || 'N/A',
        state: this.normalizeState(data.estabelecimento?.estado?.sigla || data.uf),
        zipCode: this.formatZipCode(data.estabelecimento?.cep || data.cep || ''),
        phone: data.estabelecimento?.telefone1 || data.telefone_1 || undefined,
        email: data.estabelecimento?.email || data.email || undefined,
        naturezaJuridica: data.natureza_juridica?.descricao || data.natureza_juridica || '',
        partners: this.mapCnpjWsPartners(data.qsa || data.socios || []),
      };

    } catch (error) {
      console.error('❌ Error fetching supplier data - ALL APIs FAILED:', error);

      // Fornecer mensagens de erro específicas
      if (axios.isAxiosError(error)) {
        if (error.response?.status === 404) {
          throw new Error('CNPJ não encontrado nos registros da Receita Federal');
        } else if (error.response?.status === 429) {
          throw new Error('Limite de requisições excedido. Aguarde alguns minutos e tente novamente.');
        } else if (error.response && error.response.status >= 500) {
          throw new Error('Serviços de consulta CNPJ temporariamente indisponíveis. Tente novamente em alguns minutos.');
        }
      }

      // SEM FALLBACK PARA MOCK - apenas lançar erro
      throw new Error('Não foi possível obter dados do CNPJ. Todas as fontes de dados falharam. Verifique o CNPJ e tente novamente.');
    }
  }

  private normalizeLegalStatus(situacao: string): string {
    const upper = String(situacao || '').toUpperCase().trim();
    if (!upper) return 'DESCONHECIDA';
    if (upper.includes('BAIXAD')) return 'BAIXADA';
    if (upper.includes('INAPT')) return 'INAPTA';
    if (upper.includes('SUSPENS')) return 'SUSPENSA';
    if (upper.includes('NULA')) return 'NULA';
    if (upper === 'ATIVA' || upper === 'REGULAR') return 'ATIVA';
    return upper;
  }

  // Método para transformar dados da API pública para SupplierData
  private transformPublicDataToSupplierData(publicData: PublicCnpjData): SupplierData {
    return {
      companyName: publicData.razaoSocial,
      tradeName: publicData.nomeFantasia || undefined,
      legalStatus: this.normalizeLegalStatus(publicData.situacao),
      legalSituation: publicData.situacao,
      companySize: this.mapCompanySize(publicData.porte),
      cnaeCode: publicData.cnae.principal.codigo,
      cnaeDescription: publicData.cnae.principal.descricao,
      openingDate: this.parseBrazilianDate(publicData.dataAbertura),
      shareCapital: publicData.capitalSocial,
      address: `${publicData.endereco.logradouro}, ${publicData.endereco.numero} - ${publicData.endereco.bairro}`,
      city: publicData.endereco.municipio,
      state: publicData.endereco.uf,
      zipCode: publicData.endereco.cep,
      phone: publicData.telefones[0] || undefined,
      email: publicData.emails[0] || undefined,
      naturezaJuridica: publicData.naturezaJuridica,
      partners: publicData.socios.map(socio => ({
        name: socio.nome,
        cpfCnpj: '',
        qualification: socio.qualificacao,
        sharePercentage: null,
      })),
    };
  }

  async getComprehensiveAnalysis(cnpj: string, existing?: SupplierData): Promise<ComprehensiveAnalysis> {
    const startTime = Date.now();

    try {
      // Get supplier data first for risk analysis
      const supplierData = existing ?? await this.getSupplierData(cnpj);

      // Fetch data from multiple sources in parallel including public APIs + Infosimples enrichment
      const {result: [
        cadastralData,
        financialData,
        certificatesData,
        legalData,
        riskAnalysisData,
        supplierEnrichmentData
      ], usage} = await withBilling(() => Promise.allSettled([
        this.getCadastralStatus(cnpj, supplierData),
        this.getFinancialHealth(cnpj),
        this.getCertificates(cnpj),
        this.getLegalIssues(cnpj),
        riskAnalysisService.analyzeComplianceRisk(cnpj, supplierData),
        supplierEnrichmentService.enrichSupplier(cnpj, supplierData),
      ]));

      const processingTime = Date.now() - startTime;

      const supplierEnrichment =
        supplierEnrichmentData.status === 'fulfilled' ? supplierEnrichmentData.value : null;

      const baseCadastral = cadastralData.status === 'fulfilled' ? cadastralData.value : null;
      const mergedCadastral = {
        ...(baseCadastral || {}),
        sourceRequests: usage.requests,
        brasilApi: supplierEnrichment?.brasilApi || null,
        sintegra: supplierEnrichment?.sintegra || null,
        simplesNacional: supplierEnrichment?.simplesNacional || null,
      };

      const baseFinancial = financialData.status === 'fulfilled' ? financialData.value : null;
      const mergedFinancial = {
        ...(baseFinancial || {}),
        pgfnDebtors: supplierEnrichment?.pgfnDebtors || null,
      };

      const certificatesValue =
        certificatesData.status === 'fulfilled' ? certificatesData.value : null;

      const legalIssues = legalData.status === 'fulfilled' ? legalData.value : null;
      const labor = certificatesValue?.labor;
      if (legalIssues && labor?.processCount != null) {
        legalIssues.labor = {
          count: labor.processCount, source: labor.source, receiptUrl: labor.receiptUrl,
          checkedAt: labor.checkedAt
        };
      }

      let mergedRiskAnalysis: RiskAnalysisData | undefined =
        riskAnalysisData.status === 'fulfilled' ? riskAnalysisData.value : undefined;

      if (mergedRiskAnalysis) {
        if (supplierEnrichment?.ibama) {
          mergedRiskAnalysis = {
            ...mergedRiskAnalysis,
            esg: {
              ...(mergedRiskAnalysis.esg || {}),
              ibama: supplierEnrichment.ibama,
            },
            complianceReceipts: {
              ...(mergedRiskAnalysis.complianceReceipts || {}),
              ...(supplierEnrichment.ibama.receiptUrl
                ? { ibama: supplierEnrichment.ibama.receiptUrl }
                : {}),
            },
          };
        }

        mergedRiskAnalysis = riskAnalysisService.consolidateRiskAnalysis(
          mergedRiskAnalysis,
          {
            supplierData,
            cadastralStatus: mergedCadastral,
            financialHealth: mergedFinancial,
            certificates: certificatesValue,
          }
        );
      }

      return {
        cadastralStatus: mergedCadastral,
        financialHealth: mergedFinancial,
        certificates: certificatesValue,
        legalIssues,
        riskAnalysis: mergedRiskAnalysis,
        enrichmentData: null,
        enrichedRiskAnalysis: null,
        dataSource: 'multi-source-api-with-public-enrichment',
        apiCost: usage.cents / 100,
        processingTime,
      };

    } catch (error) {
      console.error('Error in comprehensive analysis:', error);
      throw new Error('Failed to complete comprehensive analysis');
    }
  }

  /**
   * Quick analysis: only fetches basic cadastral data from public APIs.
   * Skips financial health, certificates, legal issues, and compliance checks.
   * ~3-5x faster than full analysis.
   */
  async getQuickAnalysis(cnpj: string, existing?: SupplierData): Promise<ComprehensiveAnalysis> {
    const startTime = Date.now();

    // Only fetch cadastral data — skip all heavy sources
    const supplierData = existing ?? await this.getSupplierData(cnpj);
    const cadastralStatus = await this.getCadastralStatus(cnpj, supplierData);

    const processingTime = Date.now() - startTime;

    return {
      cadastralStatus,
      financialHealth: null,
      certificates: null,
      legalIssues: null,
      riskAnalysis: undefined,
      enrichmentData: null,
      enrichedRiskAnalysis: null,
      dataSource: 'quick-cadastral-only',
      apiCost: 0,
      processingTime,
    };
  }


  private async getCadastralStatus(_cnpj: string, supplierData?: SupplierData): Promise<any> {
    return {
      status: supplierData?.legalStatus || 'DESCONHECIDA',
      situation: supplierData?.legalSituation || 'NÃO INFORMADA',
      lastUpdate: new Date(),
      source: 'public-apis',
    };
  }

  private async getFinancialHealth(cnpj: string): Promise<any> {
    try {
      console.log('🏦 Getting financial health data...');
      const response = await this.checkJudicialRecovery(cnpj);

      return {
        protests: response.protests || [],
        protestsVerified: Boolean(response.protestsVerified),
        bankruptcies: response.bankruptcies || [],
        isBankrupt: Boolean(response.isBankrupt),
        bankruptciesVerified: Boolean(response.bankruptciesVerified),
        judicialRecovery: Boolean(response.judicialRecovery),
        judicialRecoveryVerified: Boolean(response.judicialRecoveryVerified),
        judicialRecoveryState: response.judicialRecoveryState,
        judicialRecoveryDetails: response.judicialRecoveryDetails,
        judicialRecoverySource: response.judicialRecoverySource,
        judicialRecoveryReceiptUrl: response.judicialRecoveryReceiptUrl,
        checkedSources: response.checkedSources || [],
        unavailableSources: response.unavailableSources || [],
        serasaScore: response.serasaScore ?? null,
        source: response.source || 'financial-analysis',
      };
    } catch (error) {
      console.error('Error in getFinancialHealth:', error);
      return {
        protests: [],
        protestsVerified: false,
        bankruptcies: [],
        isBankrupt: false,
        bankruptciesVerified: false,
        judicialRecovery: false,
        judicialRecoveryVerified: false,
        checkedSources: [],
        unavailableSources: [],
        serasaScore: null,
        source: 'financial-api-fallback',
      };
    }
  }

  private async getCertificates(cnpj: string): Promise<any> {
    try {
      // Usar o novo serviço de certificados reais
      console.log('📜 Getting real certificates data...');
      const certificates = await certificatesService.getCertificates(cnpj);

      return certificates;
    } catch (error) {
      console.error('Error getting certificates:', error);

      return null;
    }
  }

  private async getLegalIssues(cnpj: string): Promise<any> {
    const cleanCnpj = cnpj.replace(/\D/g, '');

    try {
      const recoveryData = await judicialRecoveryService.checkJudicialRecovery(cleanCnpj);
      const processes: any[] = [];

      if (Array.isArray(recoveryData.bankruptcies) && recoveryData.bankruptcies.length > 0) {
        for (const rec of recoveryData.bankruptcies) {
          processes.push({
            type: rec.type === 'liquidacao' ? 'Liquidação Judicial/Extrajudicial' : 'Falência',
            court: rec.court || rec.source,
            status: rec.description,
            processNumber: rec.processNumber,
          });
        }
      }

      if (
        recoveryData.recoveryState === 'confirmed' ||
        recoveryData.recoveryState === 'indication' ||
        recoveryData.recoveryState === 'closure_indicated' ||
        recoveryData.recoveryState === 'conflicting'
      ) {
        processes.push({
          type:
            recoveryData.recoveryState === 'confirmed'
              ? 'Recuperação Judicial'
              : 'Histórico ou indício de recuperação judicial',
          court: recoveryData.source,
          status: recoveryData.details || 'Detectada em fontes oficiais',
        });
      }

      if (processes.length > 0) {
        return {
          processes,
          sanctions: [],
          restrictions: [],
          source: recoveryData.source, scope: "insolvency",
        };
      }
    } catch (error) {
      console.warn('Legal issues check failed:', error);
    }

    return {
      processes: [],
      sanctions: [],
      restrictions: [],
      source: 'unavailable', verified: false,
    };
  }

  private async checkJudicialRecovery(cnpj: string): Promise<any> {
    const cleanCnpj = cnpj.replace(/\D/g, '');

    try {
      const recoveryData = await judicialRecoveryService.checkJudicialRecovery(cleanCnpj);
      const isInJudicialRecovery = Boolean(
        recoveryData.isInRecovery ||
        recoveryData.recoveryState === 'confirmed' ||
        recoveryData.recoveryState === 'indication'
      );
      const isBankrupt = recoveryData.isBankrupt || (recoveryData.bankruptcies?.length || 0) > 0;
      const hasOfficialCheck = Boolean(
        recoveryData.courtDatabaseVerified ||
        recoveryData.cvmVerified ||
        recoveryData.rfVerified
      );

      console.log(`🔍 Automated judicial recovery detection: ${recoveryData.recoveryState ?? 'unknown'} (Falência: ${isBankrupt ? 'SIM' : 'NÃO'})`);
      if (recoveryData.detectedBy.length > 0) {
        console.log(`📍 Detection sources: ${recoveryData.detectedBy.join(', ')}`);
      }

      return {
        protests: [],
        protestsVerified: false,
        bankruptcies: recoveryData.bankruptcies || [],
        isBankrupt,
        bankruptciesVerified: Boolean(isBankrupt || hasOfficialCheck),
        judicialRecovery: isInJudicialRecovery,
        judicialRecoveryVerified: Boolean(
          isInJudicialRecovery || recoveryData.recoveryState === 'no_record' || hasOfficialCheck
        ),
        judicialRecoveryState: recoveryData.recoveryState,
        judicialRecoveryDetails: recoveryData.details,
        judicialRecoverySource: recoveryData.detectedBy.join(', ') || recoveryData.source,
        judicialRecoveryReceiptUrl: recoveryData.receiptUrl,
        checkedSources: recoveryData.checkedSources || [],
        unavailableSources: recoveryData.unavailableSources || [],
        serasaScore: null,
        source: recoveryData.source,
        detectionSources: recoveryData.detectedBy,
      };
    } catch (error) {
      console.error('Automated judicial recovery detection failed:', error);

      return {
        protests: [],
        protestsVerified: false,
        bankruptcies: [],
        isBankrupt: false,
        bankruptciesVerified: false,
        judicialRecovery: false,
        judicialRecoveryVerified: false,
        serasaScore: null,
        source: 'judicial-recovery-unavailable',
      };
    }
  }


  private mapCompanySize(size: string): string {
    if (!size) return 'N/A';

    const sizeMap: { [key: string]: string } = {
      // Numeric codes (Brasil API)
      '01': 'MICRO EMPRESA',
      '03': 'PEQUENO PORTE',
      '05': 'DEMAIS',
      '07': 'GRANDE EMPRESA',
      // Text descriptions
      'MICROEMPRESA': 'MICRO EMPRESA',
      'ME': 'MICRO EMPRESA',
      'MICRO EMPRESA': 'MICRO EMPRESA',
      'EMPRESA DE PEQUENO PORTE': 'PEQUENO PORTE',
      'EPP': 'PEQUENO PORTE',
      'PEQUENO PORTE': 'PEQUENO PORTE',
      // DEMAIS = all other companies NOT classified as ME or EPP by Receita Federal
      'DEMAIS': 'DEMAIS',
      'GRANDE EMPRESA': 'GRANDE EMPRESA',
      'GRANDE': 'GRANDE EMPRESA',
    };

    const upperSize = size.toUpperCase().trim();
    if (sizeMap[upperSize]) {
      return sizeMap[upperSize];
    }

    // Return the raw value rather than defaulting to GRANDE
    return size;
  }


  private parseCapitalSocial(capitalStr: string): number {
    // Remove currency symbols and convert to number
    const cleaned = capitalStr.replace(/[R$\s.,]/g, '');
    const value = parseFloat(cleaned);
    return isNaN(value) ? 0 : value / 100; // Brasil API may return value in cents
  }

  private mapCnpjWsStatus(data: any): string {
    // If company data exists in CNPJ.ws, it's likely active
    if (data.razao_social && data.razao_social.trim() !== '') {
      return 'ATIVA';
    }
    return 'BAIXADA';
  }

  private formatCnpjWsAddress(data: any): string {
    const est = data.estabelecimento || {};
    const parts = [
      est.tipo_logradouro + ' ' + est.logradouro || data.logradouro,
      est.numero || data.numero,
      est.complemento || data.complemento,
      est.bairro || data.bairro,
    ].filter(Boolean);

    return parts.length > 0 ? parts.join(', ') : 'Endereço não disponível';
  }

  private mapCnpjWsPartners(socios: any[]): Array<any> {
    if (!socios || !Array.isArray(socios)) return [];

    return socios.map(socio => ({
      name: socio.nome || '',
      cpfCnpj: socio.cpf_cnpj || socio.cpf_cnpj_socio || '',
      qualification: socio.qualificacao || socio.qualificacao_socio?.descricao || socio.tipo || '',
      sharePercentage: socio.participacao ? parseFloat(socio.participacao) :
        socio.percentual_capital_social ? parseFloat(socio.percentual_capital_social) : null,
      entryDate: socio.data_entrada ? new Date(socio.data_entrada) : undefined,
      // Additional info from CNPJ.ws that might be useful
      ageRange: socio.faixa_etaria || undefined,
      personType: socio.tipo || undefined,
    }));
  }

  private formatZipCode(cep: string): string {
    if (!cep || cep === 'N/A') return '';

    // Remove all non-numeric characters
    const cleanCep = cep.replace(/\D/g, '');

    // Brazilian CEP should have 8 digits
    if (cleanCep.length === 8) {
      return `${cleanCep.slice(0, 5)}-${cleanCep.slice(5)}`;
    }

    // If not 8 digits, return as is but truncated to fit the field
    return cleanCep.slice(0, 8);
  }


  private parseBrazilianDate(input: string | null | undefined): Date | null {
    if (!input) return null;
    const iso = input.trim().replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1').split('T')[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const date = new Date(iso + 'T12:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso) ? date : null;
  }


  private normalizeState(uf: string | null | undefined): string {
    if (!uf) return 'SP'; // Default to São Paulo

    // Convert to uppercase and trim
    const normalizedUf = uf.toString().toUpperCase().trim();

    // List of valid Brazilian state abbreviations
    const validStates = [
      'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
      'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
      'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'
    ];

    // If it's already a valid state abbreviation, return it
    if (validStates.includes(normalizedUf)) {
      return normalizedUf;
    }

    // Map full state names to abbreviations
    const stateMap: { [key: string]: string } = {
      'ACRE': 'AC',
      'ALAGOAS': 'AL',
      'AMAPÁ': 'AP',
      'AMAZONAS': 'AM',
      'BAHIA': 'BA',
      'CEARÁ': 'CE',
      'DISTRITO FEDERAL': 'DF',
      'ESPÍRITO SANTO': 'ES',
      'GOIÁS': 'GO',
      'MARANHÃO': 'MA',
      'MATO GROSSO': 'MT',
      'MATO GROSSO DO SUL': 'MS',
      'MINAS GERAIS': 'MG',
      'PARÁ': 'PA',
      'PARAÍBA': 'PB',
      'PARANÁ': 'PR',
      'PERNAMBUCO': 'PE',
      'PIAUÍ': 'PI',
      'RIO DE JANEIRO': 'RJ',
      'RIO GRANDE DO NORTE': 'RN',
      'RIO GRANDE DO SUL': 'RS',
      'RONDÔNIA': 'RO',
      'RORAIMA': 'RR',
      'SANTA CATARINA': 'SC',
      'SÃO PAULO': 'SP',
      'SERGIPE': 'SE',
      'TOCANTINS': 'TO'
    };

    // Try to find a match in the state map
    const mappedState = stateMap[normalizedUf];
    if (mappedState) {
      return mappedState;
    }

    // If no match found, return SP as default
    return 'SP';
  }

}

export const cnpjService = new CNPJService();

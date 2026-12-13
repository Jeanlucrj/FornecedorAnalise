import axios from 'axios';

export interface PublicCnpjData {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia?: string;
  situacao: string;
  dataAbertura: string;
  endereco: {
    logradouro: string;
    numero: string;
    bairro: string;
    municipio: string;
    uf: string;
    cep: string;
  };
  telefones: string[];
  emails: string[];
  municipalRegistration?: string;
  cnae: {
    principal: {
      codigo: string;
      descricao: string;
    };
    secundarias: Array<{
      codigo: string;
      descricao: string;
    }>;
  };
  socios: Array<{
    nome: string;
    qualificacao: string;
  }>;
  capitalSocial: number;
  porte: string;
  naturezaJuridica: string;
  situacaoEspecial?: string;
  isJudicialRecovery: boolean;
  source: string;
}

class PublicApisService {
  private rateLimitDelay = 12000; // 12 segundos entre requisições para respeitar limites
  private cache = new Map<string, { data: PublicCnpjData; expiresAt: number }>();
  private inFlight = new Map<string, Promise<PublicCnpjData | null>>();
  private readonly cacheTtlMs = 5 * 60 * 1000; // 5 minutes

  async getCnpjData(cnpj: string): Promise<PublicCnpjData | null> {
    const cleanCnpj = cnpj.replace(/\D/g, '');
    if (!cleanCnpj) return null;

    const cached = this.cache.get(cleanCnpj);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const existingPromise = this.inFlight.get(cleanCnpj);
    if (existingPromise) {
      return existingPromise;
    }

    const fetchPromise = this.fetchCnpjDataWithFallback(cleanCnpj)
      .then((data) => {
        if (data) {
          this.cache.set(cleanCnpj, {
            data,
            expiresAt: Date.now() + this.cacheTtlMs,
          });
        }
        return data;
      })
      .finally(() => {
        this.inFlight.delete(cleanCnpj);
      });

    this.inFlight.set(cleanCnpj, fetchPromise);
    return fetchPromise;
  }

  private async fetchCnpjDataWithFallback(cleanCnpj: string): Promise<PublicCnpjData | null> {
    // 1. BrasilAPI primeiro (estável e open source)
    try {
      console.log('🔍 Trying BrasilAPI...');
      const brasilApiData = await this.getBrasilApiData(cleanCnpj);
      if (brasilApiData) return brasilApiData;
    } catch (error: any) {
      console.warn('❌ BrasilAPI failed:', error?.message || error);
    }

    // 2. Fallback: OpenCNPJ API
    try {
      console.log('🔍 Trying OpenCNPJ API...');
      const openCnpjData = await this.getOpenCnpjData(cleanCnpj);
      if (openCnpjData) return openCnpjData;
    } catch (error: any) {
      console.warn('❌ OpenCNPJ API failed:', error?.response?.status || error?.message || error);
    }

    // 3. Fallback: CNPJá API (5-10 req/min)
    try {
      console.log('🔍 Trying CNPJá API...');
      const cnpjaData = await this.getCnpjaData(cleanCnpj);
      if (cnpjaData) return cnpjaData;
    } catch (error: any) {
      console.warn('❌ CNPJá API failed:', error?.response?.status || error?.message || error);
    }

    // 4. Fallback: ReceitaWS (3 req/min)
    try {
      console.log('🔍 Trying ReceitaWS...');
      const receitaData = await this.getReceitaWsData(cleanCnpj);
      if (receitaData) return receitaData;
    } catch (error: any) {
      console.warn('❌ ReceitaWS API failed:', error?.response?.status || error?.message || error);
    }

    console.error('❌ All public APIs failed for CNPJ:', cleanCnpj);
    return null;
  }

  // OpenCNPJ API - 50 req/s, sem autenticação
  private async getOpenCnpjData(cnpj: string): Promise<PublicCnpjData | null> {
    const url = `https://api.opencnpj.org/v1/${cnpj}`;

    const response = await axios.get(url, {
      timeout: 15000,
      headers: {
        'User-Agent': 'ValidaFornecedor/1.0',
        'Accept': 'application/json',
      },
    });

    if (response.status !== 200 || !response.data) {
      return null;
    }

    const data = response.data;

    // Detectar recuperação judicial
    const situacao = data.descricao_situacao_cadastral || '';
    const situacaoEspecial = data.situacao_especial || '';
    const razaoSocial = data.razao_social || '';
    const socios = data.qsa || [];
    const isJudicialRecovery = this.detectJudicialRecovery(situacao, razaoSocial, socios, situacaoEspecial);

    return {
      cnpj: this.formatCnpj(cnpj),
      razaoSocial: data.razao_social || '',
      nomeFantasia: data.nome_fantasia || '',
      situacao: situacao,
      dataAbertura: data.data_inicio_atividade || '',
      endereco: {
        logradouro: data.logradouro || '',
        numero: data.numero || '',
        bairro: data.bairro || '',
        municipio: data.municipio || '',
        uf: data.uf || '',
        cep: data.cep || '',
      },
      telefones: data.ddd_telefone_1 ? [`(${data.ddd_telefone_1}) ${data.telefone_1}`] : [],
      emails: data.correio_eletronico ? [data.correio_eletronico] : [],
      municipalRegistration: data.inscricao_municipal || data.municipalRegistration || undefined,
      cnae: {
        principal: {
          codigo: data.cnae_fiscal || '',
          descricao: data.cnae_fiscal_descricao || '',
        },
        secundarias: [],
      },
      socios: (data.qsa || []).map((socio: any) => ({
        nome: socio.nome_socio || '',
        qualificacao: socio.qualificacao_socio || '',
      })),
      capitalSocial: parseFloat(data.capital_social?.toString().replace(/[^\d,]/g, '').replace(',', '.') || '0'),
      porte: data.porte || '',
      naturezaJuridica: data.natureza_juridica || '',
      situacaoEspecial,
      isJudicialRecovery,
      source: 'OpenCNPJ API',
    };
  }

  // BrasilAPI - API brasileira consolidada, open source
  private async getBrasilApiData(cnpj: string): Promise<PublicCnpjData | null> {
    const url = `https://brasilapi.com.br/api/cnpj/v1/${cnpj}`;

    const response = await axios.get(url, {
      timeout: 15000,
      headers: {
        'User-Agent': 'ValidaFornecedor/1.0',
        'Accept': 'application/json',
      },
    });

    if (response.status !== 200 || !response.data) {
      return null;
    }

    const data = response.data;

    // Detectar recuperação judicial
    const situacao = data.descricao_situacao_cadastral || '';
    const situacaoEspecial = data.situacao_especial || '';
    const razaoSocial = data.razao_social || '';
    const socios = data.qsa || [];
    const isJudicialRecovery = this.detectJudicialRecovery(situacao, razaoSocial, socios, situacaoEspecial);

    return {
      cnpj: this.formatCnpj(cnpj),
      razaoSocial: data.razao_social || '',
      nomeFantasia: data.nome_fantasia || '',
      situacao: situacao,
      dataAbertura: data.data_inicio_atividade || '',
      endereco: {
        logradouro: [data.descricao_tipo_de_logradouro, data.logradouro].filter(Boolean).join(' ').trim(),
        numero: data.numero || '',
        bairro: data.bairro || '',
        municipio: data.municipio || '',
        uf: data.uf || '',
        cep: data.cep || '',
      },
      telefones: [data.ddd_telefone_1, data.ddd_telefone_2]
        .map((t: any) => String(t || '').trim())
        .filter(Boolean),
      emails: data.email ? [String(data.email).trim()] : [],
      municipalRegistration: data.inscricao_municipal || data.municipalRegistration || undefined,
      cnae: {
        principal: {
          codigo: data.cnae_fiscal?.toString() || '',
          descricao: data.cnae_fiscal_descricao || '',
        },
        secundarias: (data.cnaes_secundarios || []).map((cnae: any) => ({
          codigo: cnae.codigo?.toString() || '',
          descricao: cnae.descricao || '',
        })),
      },
      socios: (data.qsa || []).map((socio: any) => ({
        nome: socio.nome_socio || '',
        qualificacao: socio.qualificacao_socio || '',
      })),
      capitalSocial: parseFloat(data.capital_social?.toString().replace(/[^\d,]/g, '').replace(',', '.') || '0'),
      porte: data.porte || '',
      naturezaJuridica: data.natureza_juridica || '',
      situacaoEspecial,
      isJudicialRecovery,
      source: 'BrasilAPI',
    };
  }

  // CNPJá API - 5-10 req/min
  private async getCnpjaData(cnpj: string): Promise<PublicCnpjData | null> {
    const url = `https://api.cnpja.com/office/${cnpj}`;

    const response = await axios.get(url, {
      timeout: 15000,
      headers: {
        'User-Agent': 'ValidaFornecedor/1.0',
        'Accept': 'application/json',
      },
    });

    if (response.status !== 200 || !response.data) {
      return null;
    }

    const data = response.data;

    // Detectar recuperação judicial pela situação, nome da empresa e sócios
    const situacao = data.status?.text || '';
    const situacaoEspecial = data.special?.text || '';
    const razaoSocial = data.company?.name || '';
    const socios = data.members || [];
    const isJudicialRecovery = this.detectJudicialRecovery(situacao, razaoSocial, socios, situacaoEspecial);

    return {
      cnpj: this.formatCnpj(cnpj),
      razaoSocial: data.company?.name || '',
      nomeFantasia: data.alias || '',
      situacao: situacao,
      dataAbertura: this.formatDate(data.founded),
      endereco: {
        logradouro: data.address?.street || '',
        numero: data.address?.number || '',
        bairro: data.address?.district || '',
        municipio: data.address?.city || '',
        uf: data.address?.state || '',
        cep: data.address?.zip || '',
      },
      telefones: data.phones || [],
      emails: data.emails || [],
      municipalRegistration: data.inscricao_municipal || data.municipalRegistration || undefined,
      cnae: {
        principal: {
          codigo: data.mainActivity?.id || '',
          descricao: data.mainActivity?.text || '',
        },
        secundarias: (data.sideActivities || []).map((activity: any) => ({
          codigo: activity.id || '',
          descricao: activity.text || '',
        })),
      },
      socios: (data.members || []).map((member: any) => ({
        nome: member.name || '',
        qualificacao: member.role?.text || '',
      })),
      capitalSocial: parseFloat(data.equity?.toString().replace(/[^\d,]/g, '').replace(',', '.') || '0'),
      porte: data.size?.acronym || '',
      naturezaJuridica: data.nature?.text || '',
      situacaoEspecial,
      isJudicialRecovery,
      source: 'CNPJá API',
    };
  }

  private async getReceitaWsData(cnpj: string): Promise<PublicCnpjData | null> {
    const url = `https://receitaws.com.br/v1/cnpj/${cnpj}`;
    
    const response = await axios.get(url, {
      timeout: 15000,
      headers: {
        'User-Agent': 'ValidaFornecedor/1.0',
        'Accept': 'application/json',
      },
    });

    if (response.status !== 200 || !response.data || response.data.status === 'ERROR') {
      return null;
    }

    const data = response.data;
    
    // Detectar recuperação judicial pela situação, nome da empresa e sócios
    const situacao = data.situacao || '';
    const situacaoEspecial = data.situacao_especial || '';
    const razaoSocial = data.nome || '';
    const socios = data.qsa || [];
    const isJudicialRecovery = this.detectJudicialRecovery(situacao, razaoSocial, socios, situacaoEspecial);

    return {
      cnpj: data.cnpj || this.formatCnpj(cnpj),
      razaoSocial: data.nome || '',
      nomeFantasia: data.fantasia || '',
      situacao: situacao,
      dataAbertura: data.abertura || '',
      endereco: {
        logradouro: data.logradouro || '',
        numero: data.numero || '',
        bairro: data.bairro || '',
        municipio: data.municipio || '',
        uf: data.uf || '',
        cep: data.cep || '',
      },
      telefones: data.telefone ? [data.telefone] : [],
      emails: data.email ? [data.email] : [],
      municipalRegistration: data.inscricao_municipal || data.municipalRegistration || undefined,
      cnae: {
        principal: {
          codigo: data.atividade_principal?.[0]?.code || '',
          descricao: data.atividade_principal?.[0]?.text || '',
        },
        secundarias: (data.atividades_secundarias || []).map((activity: any) => ({
          codigo: activity.code || '',
          descricao: activity.text || '',
        })),
      },
      socios: (data.qsa || []).map((socio: any) => ({
        nome: socio.nome || '',
        qualificacao: socio.qual || '',
      })),
      capitalSocial: parseFloat(data.capital_social?.replace(/[^\d,]/g, '').replace(',', '.') || '0'),
      porte: data.porte || '',
      naturezaJuridica: data.natureza_juridica || '',
      situacaoEspecial,
      isJudicialRecovery,
      source: 'ReceitaWS',
    };
  }

  detectJudicialRecovery(
    situacao: string,
    razaoSocial?: string,
    socios?: Array<any>,
    situacaoEspecial?: string
  ): boolean {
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

    const matchesAny = (text?: string) => {
      if (!text) return false;
      return patterns.some((re) => re.test(text));
    };

    const foundInSituacao = matchesAny(situacao);
    const foundInSituacaoEspecial = matchesAny(situacaoEspecial);
    const foundInRazaoSocial = matchesAny(razaoSocial);

    let foundInSocios = false;
    const sociosComRJ: string[] = [];

    if (socios && Array.isArray(socios)) {
      for (const socio of socios) {
        const nomeSocio = socio.nome || socio.nome_socio || '';
        if (matchesAny(nomeSocio)) {
          foundInSocios = true;
          sociosComRJ.push(nomeSocio);
        }
      }
    }

    console.log(`🔍 Judicial recovery detection:
      - Situação: "${situacao}" -> ${foundInSituacao}
      - Situação Especial: "${situacaoEspecial || ''}" -> ${foundInSituacaoEspecial}
      - Razão Social: "${razaoSocial}" -> ${foundInRazaoSocial}
      - Sócios em RJ: ${foundInSocios ? sociosComRJ.join(', ') : 'Nenhum'}`);

    return foundInSituacao || foundInSituacaoEspecial || foundInRazaoSocial || foundInSocios;
  }

  private formatCnpj(cnpj: string): string {
    const clean = cnpj.replace(/\D/g, '');
    return clean.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }

  private formatDate(dateString: string): string {
    if (!dateString) return '';
    
    // Se já está no formato brasileiro
    if (dateString.includes('/')) return dateString;
    
    // Se está no formato ISO, converter
    try {
      const date = new Date(dateString);
      return date.toLocaleDateString('pt-BR');
    } catch {
      return dateString;
    }
  }

  // Rate limiting - aguardar entre requisições
  async waitForRateLimit(): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, this.rateLimitDelay));
  }
}

export const publicApisService = new PublicApisService();
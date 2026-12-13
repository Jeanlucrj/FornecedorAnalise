import axios from "axios";
import type { Partner, Supplier, Validation, ErpIntegration } from "../../shared/schema.js";
import { validateExternalUrl } from "./cryptoService.js";

export type ErpProvider = "sap_ariba" | "totvs_protheus" | "sankhya";
export type PayloadFormat = "standard" | ErpProvider;
export type ErpDecision = "approve" | "review" | "block";

export interface ErpConnectionConfig {
  realm?: string;
  smVendorId?: string;
  aribaMode?: "supplier_risk_api" | "cig_managed_gateway";
  cigPayloadFormat?: "json" | "xml";
  oauthUrl?: string;
  tenantId?: string;
  username?: string;
  appKey?: string;
  fieldMapping?: Record<string, string>;
  autoBlockCritical?: boolean;
  externalId?: string;
}

export interface ErpSecrets {
  clientId?: string;
  clientSecret?: string;
  password?: string;
  token?: string;
  apiKey?: string;
}

export function deriveDecision(score: number, _status?: string): ErpDecision {
  if (_status === "inconclusive" || _status === "attention") return "review";
  if (score >= 80) return "approve";
  if (score >= 50) return "review";
  return "block";
}

function cleanDigits(value?: string | null): string {
  return (value || "").replace(/\D/g, "");
}

function formatCnpj(cnpj?: string | null): string {
  const d = cleanDigits(cnpj);
  if (d.length !== 14) return cnpj || "";
  return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

function buildRiskSummary(validation: Validation) {
  const risk = (validation.riskAnalysis as any) || null;
  const fh = (validation.financialHealth as any) || null;
  const certs = (validation.certificates as any) || null;
  return {
    complianceScore: risk?.complianceScore ?? null,
    riskLevel: risk?.riskLevel ?? null,
    complianceChecks: risk?.complianceChecks ?? null,
    riskFactors: risk?.riskFactors ?? [],
    recommendations: risk?.recommendations ?? [],
    judicialRecovery: fh?.judicialRecoveryVerified ? fh.judicialRecovery : null,
    judicialRecoveryState: fh?.judicialRecoveryState ?? 'unknown',
    evidence: risk?.evidence ?? null,
    protestsCount: fh?.protestsVerified ? fh.protests?.length ?? 0 : null,
    bankruptciesCount: fh?.bankruptciesVerified ? fh.bankruptcies?.length ?? 0 : null,
    certificates: certs
      ? {
          federal: certs.federal?.status ?? "unverified",
          state: certs.state?.status ?? "unverified",
          municipal: certs.municipal?.status ?? "unverified",
          labor: certs.labor?.status ?? "unverified",
          fgts: certs.fgts?.status ?? "unverified",
        }
      : null,
  };
}

export function mapToStandardErpPayload(
  validation: Validation,
  supplier: Supplier,
  partners: Partner[],
  options?: { event?: string; baseAppUrl?: string; externalId?: string }
) {
  const decision = deriveDecision(validation.score, validation.status);
  const cnpjDigits = cleanDigits(supplier.cnpj);
  const baseUrl = (options?.baseAppUrl || process.env.APP_URL || "http://localhost:5000").replace(/\/+$/, "");

  return {
    event: options?.event || "validation.completed",
    validationId: validation.id,
    externalId: options?.externalId || null,
    evaluatedAt: (validation.createdAt || new Date()).toISOString(),
    decision,
    blockRecommended: decision === "block",
    score: validation.score,
    status: validation.status,
    analysisType: validation.analysisType || "complete",
    supplier: {
      cnpj: cnpjDigits,
      cnpjFormatted: formatCnpj(cnpjDigits),
      companyName: supplier.companyName,
      tradeName: supplier.tradeName || null,
      legalStatus: supplier.legalStatus || null,
      legalSituation: supplier.legalSituation || null,
      companySize: supplier.companySize || null,
      cnaeCode: supplier.cnaeCode || null,
      cnaeDescription: supplier.cnaeDescription || null,
      openingDate: supplier.openingDate ? new Date(supplier.openingDate).toISOString().split("T")[0] : null,
      shareCapital: supplier.shareCapital ? Number(supplier.shareCapital) : 0,
      address: supplier.address || null,
      city: supplier.city || null,
      state: supplier.state || null,
      zipCode: cleanDigits(supplier.zipCode),
      phone: supplier.phone || null,
      email: supplier.email || null,
      legalNature: supplier.legalNature || null,
      ticker: supplier.ticker || null,
    },
    partners: partners.map((p) => ({
      name: p.name,
      cpfCnpj: p.cpfCnpj || null,
      qualification: p.qualification || null,
      sharePercentage: p.sharePercentage ? Number(p.sharePercentage) : null,
    })),
    riskSummary: buildRiskSummary(validation),
    reportPdfUrl: `${baseUrl}/api/v1/validations/${validation.id}/pdf`,
  };
}

function escapeXml(value?: string | null): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildSapAribaCigXml(
  validation: Validation,
  supplier: Supplier,
  config?: ErpConnectionConfig
): string {
  const decision = deriveDecision(validation.score, validation.status);
  const cnpjDigits = cleanDigits(supplier.cnpj);
  const riskLevel =
    validation.status === "inconclusive" ? "UNKNOWN" : validation.score >= 80 ? "LOW" : validation.score >= 50 ? "MEDIUM" : "HIGH";
  const blocked = decision === "block" && (config?.autoBlockCritical ?? true);
  const internalId = config?.externalId || config?.smVendorId || cnpjDigits;
  const createdIso = (validation.createdAt || new Date()).toISOString();

  return `<?xml version="1.0" encoding="UTF-8"?>
<n0:BusinessPartnerSUITEBulkReplicateRequest xmlns:n0="http://sap.com/xi/SAPGlobal20/Global">
  <MessageHeader>
    <ID>${escapeXml(validation.id)}</ID>
    <CreationDateTime>${escapeXml(createdIso)}</CreationDateTime>
    <SenderBusinessSystemID>FORNECEDORFLOW</SenderBusinessSystemID>
  </MessageHeader>
  <BusinessPartnerSUITEReplicateRequestMessage>
    <BusinessPartner>
      <InternalID>${escapeXml(internalId)}</InternalID>
      <CategoryCode>2</CategoryCode>
      <BlockedIndicator>${blocked ? "true" : "false"}</BlockedIndicator>
      <Common>
        <Organisation>
          <Name>
            <FirstLineName>${escapeXml(supplier.companyName)}</FirstLineName>
          </Name>
        </Organisation>
      </Common>
      <TaxNumber>
        <CountryCode>BR</CountryCode>
        <TaxIdentificationNumberTypeCode>BR1</TaxIdentificationNumberTypeCode>
        <PartyTaxID>${escapeXml(cnpjDigits)}</PartyTaxID>
      </TaxNumber>
      <AddressInformation>
        <Address>
          <PhysicalAddress>
            <CountryCode>BR</CountryCode>
            <RegionCode>${escapeXml(supplier.state || "")}</RegionCode>
            <CityName>${escapeXml(supplier.city || "")}</CityName>
            <StreetPostalCode>${escapeXml(cleanDigits(supplier.zipCode))}</StreetPostalCode>
            <StreetName>${escapeXml(supplier.address || "")}</StreetName>
          </PhysicalAddress>
        </Address>
      </AddressInformation>
      <SupplierRiskExtension>
        <Realm>${escapeXml(config?.realm || "default-realm")}</Realm>
        <RiskScore>${validation.score}</RiskScore>
        <RiskLevel>${riskLevel}</RiskLevel>
        <Decision>${decision.toUpperCase()}</Decision>
        <ValidationId>${escapeXml(validation.id)}</ValidationId>
      </SupplierRiskExtension>
    </BusinessPartner>
  </BusinessPartnerSUITEReplicateRequestMessage>
</n0:BusinessPartnerSUITEBulkReplicateRequest>`;
}

export function mapToSapAribaPayload(
  validation: Validation,
  supplier: Supplier,
  partners: Partner[],
  config?: ErpConnectionConfig
) {
  const decision = deriveDecision(validation.score, validation.status);
  const risk = buildRiskSummary(validation);
  const cnpjDigits = cleanDigits(supplier.cnpj);
  const riskLevel =
    validation.status === "inconclusive" ? "UNKNOWN" : validation.score >= 80 ? "LOW" : validation.score >= 50 ? "MEDIUM" : "HIGH";
  const aribaMode = config?.aribaMode || "supplier_risk_api";
  const smVendorId = config?.smVendorId || config?.externalId || cnpjDigits;
  const evaluatedAt = (validation.createdAt || new Date()).toISOString();

  if (aribaMode === "supplier_risk_api") {
    const scoreField = config?.fieldMapping?.score || "FIELD_01";
    const statusField = config?.fieldMapping?.status || "FIELD_02";
    const riskLevelField = config?.fieldMapping?.riskLevel || "FIELD_03";
    const summaryField = config?.fieldMapping?.obs || "FIELD_04";
    const summaryText = `FornecedorFlow Score=${validation.score}/100 Status=${validation.status.toUpperCase()} Decisao=${decision.toUpperCase()} CNPJ=${cnpjDigits}`;

    return {
      realm: config?.realm || "default-realm",
      suppliers: [
        {
          smVendorId,
          customFields: [
            { fieldName: scoreField, fieldValue: String(validation.score) },
            { fieldName: statusField, fieldValue: decision.toUpperCase() },
            { fieldName: riskLevelField, fieldValue: riskLevel },
            { fieldName: summaryField, fieldValue: summaryText },
          ],
        },
      ],
      _metadata: {
        api: "RiskCategoryInformationAPI",
        taxId: cnpjDigits,
        taxIdFormatted: formatCnpj(cnpjDigits),
        supplierName: supplier.companyName,
        decision,
        blockRecommended: decision === "block",
        validationId: validation.id,
        evaluatedAt,
      },
    };
  }

  // Managed Gateway (CIG) / Integration Suite mode
  if (config?.cigPayloadFormat === "xml") {
    return {
      contentType: "application/xml",
      integrationChannel: "SAP_MANAGED_GATEWAY_CIG",
      realm: config?.realm || "default-realm",
      taxId: cnpjDigits,
      riskScore: validation.score,
      decision,
      xml: buildSapAribaCigXml(validation, supplier, config),
    };
  }

  const customFields: Record<string, any> = {};
  if (config?.fieldMapping) {
    for (const [sourceKey, targetField] of Object.entries(config.fieldMapping)) {
      if (!targetField) continue;
      if (sourceKey === "score") customFields[targetField] = validation.score;
      else if (sourceKey === "decision") customFields[targetField] = decision;
      else if (sourceKey === "status") customFields[targetField] = validation.status;
      else if (sourceKey === "riskLevel") customFields[targetField] = riskLevel;
    }
  }

  return {
    integrationChannel: "SAP_MANAGED_GATEWAY_CIG",
    realm: config?.realm || "default-realm",
    smVendorId,
    externalVendorCode: config?.externalId || cnpjDigits,
    taxId: cnpjDigits,
    taxIdFormatted: formatCnpj(cnpjDigits),
    taxIdType: "CNPJ",
    countryCode: "BR",
    supplierName: supplier.companyName,
    tradeName: supplier.tradeName || supplier.companyName,
    riskScore: validation.score,
    riskLevel,
    decision,
    blockRecommended: decision === "block",
    slpQualificationStatus:
      decision === "approve" ? "QUALIFIED" : decision === "review" ? "PENDING_REVIEW" : "DISQUALIFIED",
    complianceStatus: supplier.legalStatus || "DESCONHECIDA",
    complianceChecks: risk.complianceChecks || {
      judicialRecovery: risk.judicialRecovery,
      protestsCount: risk.protestsCount,
      certificates: risk.certificates,
    },
    findings: risk.riskFactors,
    recommendations: risk.recommendations,
    address: {
      street: supplier.address || "",
      city: supplier.city || "",
      state: supplier.state || "",
      postalCode: cleanDigits(supplier.zipCode),
      country: "BR",
    },
    contacts: {
      email: supplier.email || "",
      phone: supplier.phone || "",
    },
    partners: partners.map((p) => ({
      name: p.name,
      role: p.qualification || "Sócio",
      document: p.cpfCnpj || "",
    })),
    evaluatedAt,
    validationId: validation.id,
    ...(Object.keys(customFields).length > 0 ? { customFields } : {}),
  };
}

export function mapToProtheusPayload(
  validation: Validation,
  supplier: Supplier,
  _partners: Partner[],
  config?: ErpConnectionConfig
) {
  const decision = deriveDecision(validation.score, validation.status);
  const cnpjDigits = cleanDigits(supplier.cnpj);
  const scoreField = config?.fieldMapping?.score || "A2_XSCORE";
  const statusField = config?.fieldMapping?.status || "A2_XSTATUS";
  const obsField = config?.fieldMapping?.obs || "A2_XOBS";
  const shouldBlock = decision === "block" && (config?.autoBlockCritical ?? true);

  const summaryObs = `FornecedorFlow Score=${validation.score}/100 Status=${validation.status.toUpperCase()} Decisao=${decision.toUpperCase()} Validacao=${validation.id}`;

  return {
    A2_CGC: cnpjDigits,
    A2_NOME: (supplier.companyName || "").slice(0, 40),
    A2_NREDUZ: (supplier.tradeName || supplier.companyName || "").slice(0, 20),
    A2_TIPO: "J",
    A2_END: (supplier.address || "").slice(0, 80),
    A2_MUN: (supplier.city || "").slice(0, 60),
    A2_EST: (supplier.state || "").slice(0, 2).toUpperCase(),
    A2_CEP: cleanDigits(supplier.zipCode).slice(0, 8),
    A2_TEL: (supplier.phone || "").slice(0, 15),
    A2_EMAIL: (supplier.email || "").slice(0, 100),
    A2_CNAE: cleanDigits(supplier.cnaeCode).slice(0, 7),
    A2_MSBLQL: shouldBlock ? "1" : "2",
    [scoreField]: validation.score,
    [statusField]: decision.toUpperCase(),
    [obsField]: summaryObs,
    _metadata: {
      fullName: supplier.companyName,
      validationId: validation.id,
      decision,
      blockRecommended: decision === "block",
      evaluatedAt: (validation.createdAt || new Date()).toISOString(),
    },
  };
}

export function mapToSankhyaPayload(
  validation: Validation,
  supplier: Supplier,
  _partners: Partner[],
  config?: ErpConnectionConfig
) {
  const decision = deriveDecision(validation.score, validation.status);
  const cnpjDigits = cleanDigits(supplier.cnpj);
  const scoreField = config?.fieldMapping?.score || "AD_SCORE_RISCO";
  const statusField = config?.fieldMapping?.status || "AD_STATUS_RISCO";
  const shouldBlock = decision === "block" && (config?.autoBlockCritical ?? true);
  const obs = `FornecedorFlow | Score: ${validation.score}/100 | Status: ${validation.status.toUpperCase()} | Decisao: ${decision.toUpperCase()} | ID: ${validation.id}`;

  return {
    serviceName: "CRUDServiceProvider.saveRecord",
    requestBody: {
      dataSet: {
        rootEntity: "Parceiro",
        includePresentationFields: "N",
        dataRow: {
          localFields: {
            CGC_CPF: { $: cnpjDigits },
            NOMEPARC: { $: (supplier.tradeName || supplier.companyName || "").slice(0, 40) },
            RAZAOSOCIAL: { $: (supplier.companyName || "").slice(0, 80) },
            FORNECEDOR: { $: "S" },
            TIPPESSOA: { $: "J" },
            ATIVO: { $: shouldBlock ? "N" : "S" },
            CEP: { $: cleanDigits(supplier.zipCode).slice(0, 8) },
            EMAIL: { $: supplier.email || "" },
            TELEFONE: { $: cleanDigits(supplier.phone).slice(0, 13) },
            OBSERVACOES: { $: obs },
            [scoreField]: { $: String(validation.score) },
            [statusField]: { $: decision.toUpperCase() },
          },
        },
      },
    },
  };
}

export function formatPayloadForProfile(
  format: PayloadFormat | string | null | undefined,
  validation: Validation,
  supplier: Supplier,
  partners: Partner[],
  config?: ErpConnectionConfig,
  options?: { event?: string; baseAppUrl?: string; externalId?: string }
) {
  switch (format) {
    case "sap_ariba":
      return mapToSapAribaPayload(validation, supplier, partners, {
        ...config,
        externalId: options?.externalId || config?.externalId,
      });
    case "totvs_protheus":
      return mapToProtheusPayload(validation, supplier, partners, config);
    case "sankhya":
      return mapToSankhyaPayload(validation, supplier, partners, config);
    case "standard":
    default:
      return mapToStandardErpPayload(validation, supplier, partners, options);
  }
}

function buildTargetUrl(baseUrl: string, endpointPath?: string | null): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  if (!endpointPath) return cleanBase;
  const cleanPath = endpointPath.startsWith("/") ? endpointPath : `/${endpointPath}`;
  return `${cleanBase}${cleanPath}`;
}

async function resolveAuthHeaders(
  provider: string,
  authType: string,
  config: ErpConnectionConfig,
  secrets: ErpSecrets,
  baseUrl: string
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };

  if (provider === "totvs_protheus" && config.tenantId) {
    headers["tenantId"] = config.tenantId;
  }

  if (authType === "oauth2" && config.oauthUrl && secrets.clientId && secrets.clientSecret) {
    const basic = Buffer.from(`${secrets.clientId}:${secrets.clientSecret}`).toString("base64");
    const tokenRes = await axios.post(
      config.oauthUrl,
      "grant_type=client_credentials",
      {
        timeout: 10000,
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
      }
    );
    const accessToken = tokenRes.data?.access_token;
    if (accessToken) {
      headers["Authorization"] = `Bearer ${accessToken}`;
    }
    if (secrets.apiKey) {
      headers["apiKey"] = secrets.apiKey;
    }
    return headers;
  }

  if (authType === "sankhya_gateway" && config.appKey && secrets.token) {
    const loginUrl = `${baseUrl.replace(/\/+$/, "")}/login`;
    const loginRes = await axios.post(
      loginUrl,
      {},
      {
        timeout: 10000,
        headers: {
          token: secrets.token,
          appkey: config.appKey,
          username: config.username || "",
          password: secrets.password || "",
        },
      }
    );
    const bearerToken = loginRes.data?.bearerToken;
    if (bearerToken) {
      headers["Authorization"] = `Bearer ${bearerToken}`;
    }
    return headers;
  }

  if (authType === "bearer" && secrets.token) {
    headers["Authorization"] = `Bearer ${secrets.token}`;
  } else if (authType === "basic" && config.username && secrets.password) {
    const basic = Buffer.from(`${config.username}:${secrets.password}`).toString("base64");
    headers["Authorization"] = `Basic ${basic}`;
  }

  if (secrets.apiKey) {
    if (provider === "sap_ariba") {
      headers["apiKey"] = secrets.apiKey;
    } else {
      headers["X-API-Key"] = secrets.apiKey;
    }
  }

  return headers;
}

export async function testErpConnection(
  integration: ErpIntegration,
  secrets: ErpSecrets
): Promise<{
  ok: boolean;
  httpStatus?: number;
  latencyMs: number;
  message: string;
}> {
  const start = Date.now();
  const config = ((integration.config as any) || {}) as ErpConnectionConfig;
  const targetUrl = buildTargetUrl(integration.baseUrl, integration.endpointPath);
  const check = validateExternalUrl(targetUrl);
  if (!check.valid) {
    return { ok: false, latencyMs: Date.now() - start, message: check.reason || "URL inválida" };
  }

  try {
    const headers = await resolveAuthHeaders(
      integration.provider,
      integration.authType,
      config,
      secrets,
      integration.baseUrl
    );

    const res = await axios.get(targetUrl, {
      timeout: 8000,
      headers,
      validateStatus: () => true,
    });

    const ok = res.status >= 200 && res.status < 400;
    return {
      ok,
      httpStatus: res.status,
      latencyMs: Date.now() - start,
      message: ok
        ? `Conexão verificada com sucesso (HTTP ${res.status})`
        : `Endpoint respondeu com HTTP ${res.status}`,
    };
  } catch (error: any) {
    return {
      ok: false,
      httpStatus: error?.response?.status,
      latencyMs: Date.now() - start,
      message: error?.message || "Falha ao conectar ao ERP",
    };
  }
}

export async function pushToErp(
  integration: ErpIntegration,
  secrets: ErpSecrets,
  validation: Validation,
  supplier: Supplier,
  partners: Partner[]
): Promise<{
  ok: boolean;
  httpStatus?: number;
  requestPayload: any;
  responseBody?: string;
  errorMessage?: string;
  durationMs: number;
}> {
  const start = Date.now();
  const config = ((integration.config as any) || {}) as ErpConnectionConfig;
  config.autoBlockCritical = integration.autoBlockCritical ?? false;

  const requestPayload = formatPayloadForProfile(
    integration.provider,
    validation,
    supplier,
    partners,
    config
  );

  let targetUrl = buildTargetUrl(integration.baseUrl, integration.endpointPath);
  const aribaMode = config.aribaMode || "supplier_risk_api";

  if (
    integration.provider === "sap_ariba" &&
    aribaMode === "supplier_risk_api" &&
    config.realm &&
    !targetUrl.includes("realm=")
  ) {
    const sep = targetUrl.includes("?") ? "&" : "?";
    targetUrl = `${targetUrl}${sep}realm=${encodeURIComponent(config.realm)}`;
  }

  const check = validateExternalUrl(targetUrl);
  if (!check.valid) {
    return {
      ok: false,
      requestPayload,
      errorMessage: check.reason || "URL inválida",
      durationMs: Date.now() - start,
    };
  }

  try {
    const headers = await resolveAuthHeaders(
      integration.provider,
      integration.authType,
      config,
      secrets,
      integration.baseUrl
    );

    const method =
      integration.provider === "sap_ariba" && aribaMode === "supplier_risk_api"
        ? "PATCH"
        : "POST";

    let bodyToSend: any = requestPayload;
    if (
      integration.provider === "sap_ariba" &&
      aribaMode === "cig_managed_gateway" &&
      config.cigPayloadFormat === "xml" &&
      typeof (requestPayload as any)?.xml === "string"
    ) {
      headers["Content-Type"] = "application/xml";
      headers["Accept"] = "application/xml, application/json";
      bodyToSend = (requestPayload as any).xml;
    }

    const res = await axios.request({
      url: targetUrl,
      method,
      data: bodyToSend,
      timeout: 10000,
      headers,
      validateStatus: () => true,
    });

    const responseText =
      typeof res.data === "string" ? res.data : JSON.stringify(res.data || {});
    const ok = res.status >= 200 && res.status < 300;

    return {
      ok,
      httpStatus: res.status,
      requestPayload,
      responseBody: responseText.slice(0, 2000),
      errorMessage: ok ? undefined : `ERP retornou HTTP ${res.status}`,
      durationMs: Date.now() - start,
    };
  } catch (error: any) {
    return {
      ok: false,
      httpStatus: error?.response?.status,
      requestPayload,
      responseBody: error?.response?.data
        ? JSON.stringify(error.response.data).slice(0, 2000)
        : undefined,
      errorMessage: error?.message || "Erro ao enviar análise para o ERP",
      durationMs: Date.now() - start,
    };
  }
}

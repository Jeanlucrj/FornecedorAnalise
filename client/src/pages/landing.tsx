import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Shield,
  Search,
  BarChart3,
  FileCheck,
  Users,
  Clock,
  CheckCircle,
  TrendingUp,
  Code2,
  Plug,
  Webhook,
  KeyRound,
  Lock,
  Copy,
  Check,
  ExternalLink,
  FileJson,
  FileText,
  MapPin,
  Globe,
  Scale,
  Building2,
  ArrowRight,
} from "lucide-react";
import { useLocation } from "wouter";
import { useState } from "react";
import CheckoutDialog from "@/components/CheckoutDialog";
import { useAuth } from "@/hooks/useAuth";

export default function Landing() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const apiOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://api.validafornecedor.com.br";

  const copySnippet = (key: string, text: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };

  const sapAribaCurl = `curl -X POST "${apiOrigin}/api/v1/validate" \\
  -H "Authorization: Bearer ff_live_SUA_CHAVE" \\
  -H "Content-Type: application/json" \\
  -d '{
    "cnpj": "33000167000101",
    "analysisType": "complete",
    "format": "sap_ariba",
    "externalId": "S1234567"
  }'`;

  const sapAribaRiskPayload = `PATCH /supplier-risk/v1/suppliers?realm=SUA_REALM
Authorization: Bearer <OAUTH_ACCESS_TOKEN>
apiKey: <SAP_ARIBA_APPLICATION_KEY>

{
  "realm": "SUA_REALM",
  "suppliers": [
    {
      "smVendorId": "S1234567",
      "customFields": [
        { "fieldName": "FIELD_01", "fieldValue": "92" },
        { "fieldName": "FIELD_02", "fieldValue": "APPROVE" },
        { "fieldName": "FIELD_03", "fieldValue": "LOW" },
        { "fieldName": "FIELD_04", "fieldValue": "FornecedorFlow Score=92/100 Status=APPROVED Decisao=APPROVE CNPJ=33000167000101" }
      ]
    }
  ]
}`;

  const sapAribaCigCurl = `curl -X POST "${apiOrigin}/api/v1/suppliers/33000167000101?format=sap_ariba" \\
  -H "Authorization: Bearer ff_live_SUA_CHAVE"`;

  const sapAribaCigXml = `POST /cig/inbound/business-partner
Content-Type: application/xml
Authorization: Basic <CIG_CREDENTIALS> (ou Bearer)

<?xml version="1.0" encoding="UTF-8"?>
<n0:BusinessPartnerSUITEBulkReplicateRequest xmlns:n0="http://sap.com/xi/SAPGlobal20/Global">
  <BusinessPartnerSUITEReplicateRequestMessage>
    <BusinessPartner>
      <InternalID>S1234567</InternalID>
      <BlockedIndicator>false</BlockedIndicator>
      <TaxNumber>
        <CountryCode>BR</CountryCode>
        <TaxIdentificationNumberTypeCode>BR1</TaxIdentificationNumberTypeCode>
        <PartyTaxID>33000167000101</PartyTaxID>
      </TaxNumber>
      <SupplierRiskExtension>
        <Realm>SUA_REALM</Realm>
        <RiskScore>92</RiskScore>
        <RiskLevel>LOW</RiskLevel>
        <Decision>APPROVE</Decision>
      </SupplierRiskExtension>
    </BusinessPartner>
  </BusinessPartnerSUITEReplicateRequestMessage>
</n0:BusinessPartnerSUITEBulkReplicateRequest>`;

  const protheusCurl = `curl -X POST "${apiOrigin}/api/v1/validate" \\
  -H "Authorization: Bearer ff_live_SUA_CHAVE" \\
  -H "Content-Type: application/json" \\
  -d '{
    "cnpj": "33000167000101",
    "analysisType": "complete",
    "format": "totvs_protheus",
    "externalId": "SA2-000145"
  }'`;

  const protheusPayload = `POST /rest/api/fornecedores
Content-Type: application/json
tenantId: 01,01

{
  "A2_CGC": "33000167000101",
  "A2_NOME": "PETROLEO BRASILEIRO S A PETROBRAS",
  "A2_NREDUZ": "PETROBRAS",
  "A2_TIPO": "J",
  "A2_MSBLQL": "2",
  "A2_XSCORE": 92,
  "A2_XSTATUS": "APPROVE",
  "A2_XOBS": "FornecedorFlow Score=92/100 Status=APPROVED Decisao=APPROVE"
}`;

  const sankhyaCurl = `curl -X POST "${apiOrigin}/api/v1/validate" \\
  -H "Authorization: Bearer ff_live_SUA_CHAVE" \\
  -H "Content-Type: application/json" \\
  -d '{
    "cnpj": "33000167000101",
    "analysisType": "complete",
    "format": "sankhya"
  }'`;

  const sankhyaPayload = `POST /gateway/v1/mge/service.sbr?serviceName=CRUDServiceProvider.saveRecord&outputType=json
Content-Type: application/json
Authorization: Bearer <TOKEN_GATEWAY>

{
  "serviceName": "CRUDServiceProvider.saveRecord",
  "requestBody": {
    "dataSet": {
      "rootEntity": "Parceiro",
      "includePresentationFields": "N",
      "dataRow": {
        "localFields": {
          "CGC_CPF": { "$": "33000167000101" },
          "NOMEPARC": { "$": "PETROBRAS" },
          "FORNECEDOR": { "$": "S" },
          "ATIVO": { "$": "S" },
          "AD_SCORE_RISCO": { "$": "92" },
          "AD_STATUS_RISCO": { "$": "APPROVE" }
        }
      }
    }
  }
}`;

  const webhookVerifySnippet = `// Verificação da assinatura enviada em X-FornecedorFlow-Signature
import crypto from "node:crypto";

const signature = req.headers["x-fornecedorflow-signature"]; // sha256=<hex>
const expected =
  "sha256=" +
  crypto.createHmac("sha256", process.env.WEBHOOK_SECRET!).update(rawBody).digest("hex");

const valid = crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));`;

  const handleLogin = () => {
    window.location.href = "/login";
  };

  const handleRegister = () => {
    window.location.href = "/register";
  };

  const handleSelectPlan = (planId: string) => {
    if (!user) {
      setLocation(`/register?plan=${planId}`);
      return;
    }

    if (planId === 'free') {
      setLocation("/dashboard");
      return;
    }

    setSelectedPlanId(planId);
    setCheckoutOpen(true);
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Navigation */}
      <nav className="bg-card border-b border-border sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <div className="flex items-center space-x-2">
              <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center">
                <Shield className="w-5 h-5 text-primary-foreground" />
              </div>
              <span className="text-xl font-bold text-foreground">ValidaFornecedor</span>
            </div>
            <div className="hidden md:flex items-center space-x-6 text-sm font-medium">
              <a href="#recursos" className="text-muted-foreground hover:text-foreground transition-colors">
                Recursos
              </a>
              <a href="#fontes" className="text-muted-foreground hover:text-foreground transition-colors">
                Fontes Oficiais
              </a>
              <a
                href="#apis"
                className="text-muted-foreground hover:text-foreground transition-colors inline-flex items-center gap-1.5"
              >
                APIs
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                  3 ERPs
                </Badge>
              </a>
              <a href="#planos" className="text-muted-foreground hover:text-foreground transition-colors">
                Planos
              </a>
              <a
                href="/api/v1/docs"
                target="_blank"
                rel="noopener noreferrer"
                className="text-muted-foreground hover:text-foreground transition-colors inline-flex items-center gap-1"
              >
                Docs API
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
            <div className="flex items-center space-x-2">
              <Button variant="ghost" onClick={handleLogin} data-testid="button-login">
                Entrar
              </Button>
              <Button onClick={handleRegister} data-testid="button-register">
                Criar Conta
              </Button>
            </div>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="relative py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto text-center">
          <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-6">
            <Search className="w-10 h-10 text-primary" />
          </div>

          <button
            type="button"
            onClick={() => scrollToSection("apis")}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-primary/10 text-primary text-xs sm:text-sm font-medium mb-6 hover:bg-primary/15 transition-colors cursor-pointer"
          >
            <Plug className="w-3.5 h-3.5" />
            API REST v1 nativa para SAP Ariba, TOTVS Protheus e Sankhya
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-foreground mb-6">
            Análise Completa de Fornecedores
          </h1>

          <p className="text-xl text-muted-foreground mb-8 max-w-3xl mx-auto">
            Insira o CNPJ e receba um dossiê completo e auditável: 5 certidões negativas em PDF,
            SINTEGRA, Simples Nacional, Dívida Ativa PGFN, Compliance &amp; ESG e integração direta aos maiores ERPs.
          </p>

          <div className="flex flex-col sm:flex-row gap-4 justify-center mb-12">
            <Button size="lg" onClick={handleRegister} data-testid="button-start-validation">
              Começar Validação
            </Button>
            <Button
              variant="outline"
              size="lg"
              onClick={() => scrollToSection("fontes")}
              data-testid="button-learn-more"
            >
              Ver Tudo que Analisamos
            </Button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 max-w-3xl mx-auto">
            <div className="text-center">
              <div className="text-2xl font-bold text-foreground">15+</div>
              <div className="text-sm text-muted-foreground">Fontes Oficiais</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold text-foreground">5</div>
              <div className="text-sm text-muted-foreground">Certidões com PDF</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold text-foreground">3 ERPs</div>
              <div className="text-sm text-muted-foreground">Ariba, Protheus e Sankhya</div>
            </div>
            <div className="text-center">
              <div className="text-2xl font-bold text-foreground">24/7</div>
              <div className="text-sm text-muted-foreground">Monitoramento + Webhooks</div>
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section id="recursos" className="py-20 bg-muted/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-16">
            <h2 className="text-3xl font-bold text-foreground mb-4">
              O que a IA vai analisar para você
            </h2>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              Análise completa e automática para garantir a confiabilidade dos seus fornecedores
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            <Card className="text-center" data-testid="card-feature-cadastral">
              <CardHeader>
                <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center mx-auto mb-4">
                  <FileCheck className="w-6 h-6 text-primary" />
                </div>
                <CardTitle className="text-lg">Status Cadastral &amp; Fiscal</CardTitle>
              </CardHeader>
              <CardContent>
                <CardDescription>
                  Receita Federal, SINTEGRA (Inscrição Estadual), Simples Nacional, validação de CEP com mapa e domínio corporativo.
                </CardDescription>
              </CardContent>
            </Card>

            <Card className="text-center" data-testid="card-feature-financial">
              <CardHeader>
                <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center mx-auto mb-4">
                  <BarChart3 className="w-6 h-6 text-primary" />
                </div>
                <CardTitle className="text-lg">Saúde Financeira &amp; PGFN</CardTitle>
              </CardHeader>
              <CardContent>
                <CardDescription>
                  Consulta à Lista de Devedores da União e FGTS (PGFN Dívida Aberta), recuperação judicial e falências.
                </CardDescription>
              </CardContent>
            </Card>

            <Card className="text-center" data-testid="card-feature-certificates">
              <CardHeader>
                <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center mx-auto mb-4">
                  <CheckCircle className="w-6 h-6 text-primary" />
                </div>
                <CardTitle className="text-lg">Certidões Negativas + FGTS</CardTitle>
              </CardHeader>
              <CardContent>
                <CardDescription>
                  Emissão automática com comprovante em PDF: Federal (RFB/PGFN), FGTS/CRF (Caixa), Trabalhista (TST), Estadual e Municipal.
                </CardDescription>
              </CardContent>
            </Card>

            <Card className="text-center" data-testid="card-feature-structure">
              <CardHeader>
                <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center mx-auto mb-4">
                  <Users className="w-6 h-6 text-primary" />
                </div>
                <CardTitle className="text-lg">Estrutura Societária</CardTitle>
              </CardHeader>
              <CardContent>
                <CardDescription>
                  Análise dos sócios e histórico de participação em outras empresas.
                </CardDescription>
              </CardContent>
            </Card>

            <Card className="text-center" data-testid="card-feature-market">
              <CardHeader>
                <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center mx-auto mb-4">
                  <TrendingUp className="w-6 h-6 text-primary" />
                </div>
                <CardTitle className="text-lg">Dados de Mercado</CardTitle>
              </CardHeader>
              <CardContent>
                <CardDescription>
                  Identifica se a empresa possui capital aberto e apresenta cotação das ações e valuation em tempo real.
                </CardDescription>
              </CardContent>
            </Card>

            <Card className="text-center" data-testid="card-feature-esg">
              <CardHeader>
                <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center mx-auto mb-4">
                  <Shield className="w-6 h-6 text-primary" />
                </div>
                <CardTitle className="text-lg">Compliance &amp; ESG</CardTitle>
              </CardHeader>
              <CardContent>
                <CardDescription>
                  Regularidade ambiental (IBAMA), CEIS, CNEP e Lista Suja do Trabalho Escravo (MTE) com comprovantes oficiais.
                </CardDescription>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Auditable Sources & Deep Verification Pillars */}
      <section id="fontes" className="py-20 bg-background">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-14">
            <Badge variant="outline" className="mb-4 px-3 py-1 text-xs font-semibold">
              Dossiê Auditável com Comprovantes Oficiais
            </Badge>
            <h2 className="text-3xl sm:text-4xl font-bold text-foreground mb-4">
              Tudo o que o sistema verifica em uma única consulta de CNPJ
            </h2>
            <p className="text-lg text-muted-foreground max-w-3xl mx-auto">
              Checagens em tempo real nas fontes oficiais do governo, com códigos de controle,
              validade e links diretos para os comprovantes em PDF/HTML.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Pillar 1 */}
            <Card data-testid="card-pillar-certificates">
              <CardHeader>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                    <FileText className="w-5 h-5 text-primary" />
                  </div>
                  <Badge variant="secondary">5 Esferas com PDF</Badge>
                </div>
                <CardTitle className="text-xl">Certidões Negativas &amp; Regularidade</CardTitle>
                <CardDescription>
                  Emissão automatizada com data de vencimento, código de controle e comprovante oficial
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Federal (RFB / PGFN):</strong> CND e Positiva com Efeitos de Negativa (CPEND), validade e PDF oficial.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>FGTS / CRF (Caixa Econômica):</strong> regularidade do empregador perante o FGTS com CRF e PDF.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Trabalhista (TST / CNDT):</strong> consulta ao BNDT com número da certidão e PDF oficial.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Estadual (27 UFs + Fallback PGE/SP):</strong> consulta unificada às SEFAZs com fallback automático na Dívida Ativa Estadual de São Paulo (PGE/SP).
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Municipal (Prefeituras Unificadas):</strong> emissão automática de CND municipal conforme UF e município.
                    </span>
                  </li>
                </ul>
              </CardContent>
            </Card>

            {/* Pillar 2 */}
            <Card data-testid="card-pillar-fiscal">
              <CardHeader>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                    <MapPin className="w-5 h-5 text-primary" />
                  </div>
                  <Badge variant="secondary">Fiscal &amp; Antifraude</Badge>
                </div>
                <CardTitle className="text-xl">Inteligência Fiscal, Cadastral &amp; Endereço</CardTitle>
                <CardDescription>
                  Dados tributários estaduais/federais combinados com validação geográfica contra empresas de fachada
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Receita Federal &amp; QSA:</strong> situação cadastral, porte, capital social, CNAE e quadro completo de sócios.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>SINTEGRA Unificada (IE):</strong> Inscrição Estadual, situação no ICMS e regime de apuração com comprovante.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Simples Nacional &amp; MEI:</strong> enquadramento oficial na Receita Federal (Simples e SIMEI) com comprovante.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>CEP &amp; Geolocalização (BrasilAPI v2):</strong> checagem do CEP da sede com link direto no Google Maps.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Domínio Corporativo (Registro.br):</strong> verificação automática de registro ativo para domínios <code className="text-xs bg-muted px-1 py-0.5 rounded">.br</code>.
                    </span>
                  </li>
                </ul>
              </CardContent>
            </Card>

            {/* Pillar 3 */}
            <Card data-testid="card-pillar-financial">
              <CardHeader>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                    <TrendingUp className="w-5 h-5 text-primary" />
                  </div>
                  <Badge variant="secondary">Risco &amp; Crédito</Badge>
                </div>
                <CardTitle className="text-xl">Saúde Financeira, Dívida Ativa &amp; Mercado</CardTitle>
                <CardDescription>
                  Identificação imediata de passivos federais, insolvência e indicadores financeiros
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Lista de Devedores (PGFN Dívida Aberta):</strong> consulta débitos inscritos na dívida ativa da União e FGTS com valores e comprovante.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Recuperação Judicial &amp; Falências:</strong> detecção automática com alerta crítico e reprovação no score.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Mercado Financeiro (B3):</strong> identificação de companhias listadas com cotação de ações e valuation (Market Cap).
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Score Ponderado (0 a 100) + Decisão ERP:</strong> gera recomendação objetiva de Aprovação, Revisão ou Bloqueio.
                    </span>
                  </li>
                </ul>
              </CardContent>
            </Card>

            {/* Pillar 4 */}
            <Card data-testid="card-pillar-esg">
              <CardHeader>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                    <Scale className="w-5 h-5 text-primary" />
                  </div>
                  <Badge variant="secondary">Compliance &amp; ESG</Badge>
                </div>
                <CardTitle className="text-xl">Compliance Governamental &amp; ESG Auditável</CardTitle>
                <CardDescription>
                  Blindagem jurídica e socioambiental para homologação segura com provas anexáveis
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>CEIS (CGU):</strong> Cadastro Nacional de Empresas Inidôneas e Suspensas com comprovante oficial.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>CNEP (CGU):</strong> Cadastro Nacional de Empresas Punidas pela Lei Anticorrupção com comprovante oficial.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Trabalho Escravo (SIT / MTE):</strong> consulta atualizada à Lista Suja do Ministério do Trabalho com PDF oficial.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>IBAMA (Ambiental / ESG):</strong> verificação do Certificado de Regularidade (CTF) e pendências ambientais com comprovante.
                    </span>
                  </li>
                </ul>
              </CardContent>
            </Card>
          </div>

          <div className="mt-8 bg-muted/50 border border-border rounded-lg p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                <Globe className="w-5 h-5 text-primary" />
              </div>
              <div>
                <div className="font-semibold text-foreground">
                  Dossiê completo exportável em PDF + Cache inteligente de 6h
                </div>
                <p className="text-sm text-muted-foreground">
                  Todos os comprovantes oficiais ficam salvos no histórico da validação para auditoria e envio direto ao seu ERP.
                </p>
              </div>
            </div>
            <Button onClick={() => (user ? setLocation("/validate") : handleRegister())} className="shrink-0">
              {user ? "Ir para Validação Completa" : "Testar Validação Completa"}
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        </div>
      </section>

      {/* Features List */}
      <section className="py-20 bg-muted/30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            <div>
              <h2 className="text-3xl font-bold text-foreground mb-8">
                Funcionalidades Avançadas
              </h2>

              <div className="space-y-6">
                <div className="flex items-start space-x-4">
                  <div className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center flex-shrink-0 mt-1">
                    <FileCheck className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground mb-2">Comprovantes Oficiais &amp; Dossiê PDF</h3>
                    <p className="text-muted-foreground">
                      Links diretos das certidões, SINTEGRA, Simples Nacional, PGFN e ESG salvos junto ao relatório em PDF.
                    </p>
                  </div>
                </div>

                <div className="flex items-start space-x-4">
                  <div className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center flex-shrink-0 mt-1">
                    <Plug className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground mb-2">Envio 1-Clique e Automático para ERPs</h3>
                    <p className="text-muted-foreground">
                      Sincronize análises diretamente para SAP Ariba (Risk API &amp; CIG), TOTVS Protheus (SA2) e Sankhya (TGFPAR).
                    </p>
                  </div>
                </div>

                <div className="flex items-start space-x-4">
                  <div className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center flex-shrink-0 mt-1">
                    <Clock className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground mb-2">Score de Risco 0–100 + Monitoramento Contínuo</h3>
                    <p className="text-muted-foreground">
                      Pontuação ponderada automática, alertas em tempo real no painel e notificações por Webhooks assinados.
                    </p>
                  </div>
                </div>

                <div className="flex items-start space-x-4">
                  <div className="w-8 h-8 bg-primary/10 rounded-lg flex items-center justify-center flex-shrink-0 mt-1">
                    <Search className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground mb-2">Validação Rápida e Completa</h3>
                    <p className="text-muted-foreground">
                      Escolha entre checagem cadastral expressa ou dossiê completo com 5 certidões, SINTEGRA, PGFN, ESG e exportação em PDF/Excel.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-card rounded-lg border border-border p-8">
              <h3 className="text-xl font-semibold text-foreground mb-6">
                Comece agora sua validação
              </h3>
              <p className="text-muted-foreground mb-6">
                Receba um dossiê completo e auditável para cada fornecedor em segundos.
              </p>

              <div className="space-y-4 mb-6">
                <div className="flex items-center space-x-2">
                  <CheckCircle className="w-5 h-5 text-primary" />
                  <span className="text-sm text-foreground">5 certidões negativas + FGTS com comprovante em PDF</span>
                </div>
                <div className="flex items-center space-x-2">
                  <CheckCircle className="w-5 h-5 text-primary" />
                  <span className="text-sm text-foreground">SINTEGRA, Simples Nacional, PGFN, CEIS, CNEP, MTE e IBAMA</span>
                </div>
                <div className="flex items-center space-x-2">
                  <CheckCircle className="w-5 h-5 text-primary" />
                  <span className="text-sm text-foreground">APIs nativas para SAP Ariba/CIG, TOTVS Protheus e Sankhya</span>
                </div>
                <div className="flex items-center space-x-2">
                  <CheckCircle className="w-5 h-5 text-primary" />
                  <span className="text-sm text-foreground">Conformidade com LGPD e criptografia AES-256-GCM</span>
                </div>
              </div>

              <Button className="w-full" onClick={handleRegister} data-testid="button-start-now">
                Começar Agora
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* APIs & ERP Integrations Section */}
      <section id="apis" className="py-20 bg-muted/40 border-y border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-14">
            <Badge variant="outline" className="mb-4 px-3 py-1 text-xs font-semibold">
              API REST v1 • OpenAPI 3.1 • Webhooks HMAC-SHA256
            </Badge>
            <h2 className="text-3xl sm:text-4xl font-bold text-foreground mb-4">
              APIs prontas para integrar nos maiores ERPs do mercado
            </h2>
            <p className="text-lg text-muted-foreground max-w-3xl mx-auto">
              Leve o score de risco, o status de homologação e o bloqueio automático de fornecedores
              direto para o cadastro do seu ERP — sem digitação manual e com documentação aberta para sua equipe de TI.
            </p>
          </div>

          {/* 3 ERP Connector Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
            <Card className="flex flex-col" data-testid="card-api-sap-ariba">
              <CardHeader>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                    <Building2 className="w-5 h-5 text-primary" />
                  </div>
                  <div className="flex flex-wrap gap-1.5 justify-end">
                    <Badge variant="secondary">Supplier Risk API</Badge>
                    <Badge variant="outline">Managed Gateway (CIG)</Badge>
                  </div>
                </div>
                <CardTitle className="text-xl">SAP Ariba</CardTitle>
                <CardDescription>
                  Integração direta com o Risk Category Information API e SAP Managed Gateway (CIG)
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1">
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Risk API:</strong> envia <code className="text-xs bg-muted px-1 py-0.5 rounded">PATCH ?realm=</code> com OAuth2 + <code className="text-xs bg-muted px-1 py-0.5 rounded">apiKey</code> atualizando <code className="text-xs bg-muted px-1 py-0.5 rounded">smVendorId</code> e <code className="text-xs bg-muted px-1 py-0.5 rounded">customFields</code>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Managed Gateway (CIG):</strong> suporta <code className="text-xs bg-muted px-1 py-0.5 rounded">POST</code> em JSON ou XML (<code className="text-xs bg-muted px-1 py-0.5 rounded">BusinessPartnerSUITEBulkReplicateRequest</code>).
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      Payload <code className="text-xs bg-muted px-1 py-0.5 rounded">format=sap_ariba</code> pronto para qualificação SLP e bloqueio de risco.
                    </span>
                  </li>
                </ul>
              </CardContent>
            </Card>

            <Card className="flex flex-col" data-testid="card-api-totvs-protheus">
              <CardHeader>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                    <Plug className="w-5 h-5 text-primary" />
                  </div>
                  <div className="flex flex-wrap gap-1.5 justify-end">
                    <Badge variant="secondary">REST FWRest</Badge>
                    <Badge variant="outline">Tabela SA2</Badge>
                  </div>
                </div>
                <CardTitle className="text-xl">TOTVS Protheus</CardTitle>
                <CardDescription>
                  Mapeamento nativo para o cadastro de fornecedores (tabela SA2) via API REST
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1">
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      Campos padrão preenchidos: <code className="text-xs bg-muted px-1 py-0.5 rounded">A2_CGC</code>, <code className="text-xs bg-muted px-1 py-0.5 rounded">A2_NOME</code>, <code className="text-xs bg-muted px-1 py-0.5 rounded">A2_NREDUZ</code>, endereço e CNAE.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      Bloqueio automático via <code className="text-xs bg-muted px-1 py-0.5 rounded">A2_MSBLQL</code> (<code className="text-xs bg-muted px-1 py-0.5 rounded">"1"</code> bloqueado / <code className="text-xs bg-muted px-1 py-0.5 rounded">"2"</code> liberado) conforme score.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      Grava <code className="text-xs bg-muted px-1 py-0.5 rounded">A2_XSCORE</code>, <code className="text-xs bg-muted px-1 py-0.5 rounded">A2_XSTATUS</code> e <code className="text-xs bg-muted px-1 py-0.5 rounded">A2_XOBS</code> com suporte a header <code className="text-xs bg-muted px-1 py-0.5 rounded">tenantId</code>.
                    </span>
                  </li>
                </ul>
              </CardContent>
            </Card>

            <Card className="flex flex-col" data-testid="card-api-sankhya">
              <CardHeader>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                    <Code2 className="w-5 h-5 text-primary" />
                  </div>
                  <div className="flex flex-wrap gap-1.5 justify-end">
                    <Badge variant="secondary">API Gateway</Badge>
                    <Badge variant="outline">Parceiro (TGFPAR)</Badge>
                  </div>
                </div>
                <CardTitle className="text-xl">Sankhya</CardTitle>
                <CardDescription>
                  Envio direto via Gateway / MGE usando CRUDServiceProvider.saveRecord
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1">
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      Persiste na entidade <code className="text-xs bg-muted px-1 py-0.5 rounded">Parceiro</code> (<code className="text-xs bg-muted px-1 py-0.5 rounded">TGFPAR</code>) com <code className="text-xs bg-muted px-1 py-0.5 rounded">CGC_CPF</code>, <code className="text-xs bg-muted px-1 py-0.5 rounded">FORNECEDOR: "S"</code> e contato.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      Controla <code className="text-xs bg-muted px-1 py-0.5 rounded">ATIVO</code> (<code className="text-xs bg-muted px-1 py-0.5 rounded">"S"</code> / <code className="text-xs bg-muted px-1 py-0.5 rounded">"N"</code>) e grava campos customizados <code className="text-xs bg-muted px-1 py-0.5 rounded">AD_SCORE_RISCO</code> e <code className="text-xs bg-muted px-1 py-0.5 rounded">AD_STATUS_RISCO</code>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      Autenticação transparente no Gateway Sankhya (<code className="text-xs bg-muted px-1 py-0.5 rounded">POST /login</code> + <code className="text-xs bg-muted px-1 py-0.5 rounded">X-Token</code>) ou Bearer Token.
                    </span>
                  </li>
                </ul>
              </CardContent>
            </Card>
          </div>

          {/* Interactive API & Payload Documentation Preview */}
          <Card className="overflow-hidden border-border" data-testid="card-api-interactive-docs">
            <CardHeader className="border-b border-border bg-card">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  <CardTitle className="text-lg sm:text-xl flex items-center gap-2">
                    <Code2 className="w-5 h-5 text-primary" />
                    Documentação Interativa — API v1 & Payloads dos 3 ERPs
                  </CardTitle>
                  <CardDescription className="mt-1">
                    Inspecione abaixo os endpoints e os payloads exatos recebidos ou enviados para cada sistema.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <a href="/api/v1/docs" target="_blank" rel="noopener noreferrer" data-testid="link-api-docs-top">
                      <ExternalLink className="w-4 h-4 mr-1.5" />
                      Ver Docs Completas
                    </a>
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <a
                      href="/api/v1/openapi.json"
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="link-openapi-top"
                    >
                      <FileJson className="w-4 h-4 mr-1.5" />
                      OpenAPI 3.1
                    </a>
                  </Button>
                </div>
              </div>
            </CardHeader>

            <CardContent className="pt-6">
              <Tabs defaultValue="sap_ariba_risk">
                <TabsList className="flex flex-wrap h-auto gap-1 justify-start mb-6">
                  <TabsTrigger value="sap_ariba_risk">SAP Ariba (Risk API)</TabsTrigger>
                  <TabsTrigger value="sap_ariba_cig">SAP Ariba (CIG XML)</TabsTrigger>
                  <TabsTrigger value="totvs_protheus">TOTVS Protheus (SA2)</TabsTrigger>
                  <TabsTrigger value="sankhya">Sankhya (TGFPAR)</TabsTrigger>
                  <TabsTrigger value="endpoints">Endpoints & Webhooks</TabsTrigger>
                </TabsList>

                <TabsContent value="sap_ariba_risk">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-foreground">
                          1. Chamada REST API v1 (format=sap_ariba)
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copySnippet("sap-curl", sapAribaCurl)}
                        >
                          {copiedKey === "sap-curl" ? (
                            <Check className="w-4 h-4 mr-1 text-primary" />
                          ) : (
                            <Copy className="w-4 h-4 mr-1" />
                          )}
                          {copiedKey === "sap-curl" ? "Copiado" : "Copiar"}
                        </Button>
                      </div>
                      <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto leading-relaxed">
                        <code>{sapAribaCurl}</code>
                      </pre>
                    </div>

                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-foreground">
                          2. Payload entregue ao SAP Ariba Supplier Risk API
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copySnippet("sap-payload", sapAribaRiskPayload)}
                        >
                          {copiedKey === "sap-payload" ? (
                            <Check className="w-4 h-4 mr-1 text-primary" />
                          ) : (
                            <Copy className="w-4 h-4 mr-1" />
                          )}
                          {copiedKey === "sap-payload" ? "Copiado" : "Copiar"}
                        </Button>
                      </div>
                      <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto leading-relaxed">
                        <code>{sapAribaRiskPayload}</code>
                      </pre>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="sap_ariba_cig">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-foreground">
                          1. Consulta por CNPJ ou disparo via conector CIG
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copySnippet("cig-curl", sapAribaCigCurl)}
                        >
                          {copiedKey === "cig-curl" ? (
                            <Check className="w-4 h-4 mr-1 text-primary" />
                          ) : (
                            <Copy className="w-4 h-4 mr-1" />
                          )}
                          {copiedKey === "cig-curl" ? "Copiado" : "Copiar"}
                        </Button>
                      </div>
                      <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto leading-relaxed">
                        <code>{sapAribaCigCurl}</code>
                      </pre>
                      <p className="text-xs text-muted-foreground pt-1">
                        No painel <strong>Integrações & ERP</strong>, selecione o modo{" "}
                        <code className="bg-muted px-1 rounded">Managed Gateway (CIG)</code> com formato{" "}
                        <code className="bg-muted px-1 rounded">XML</code> ou <code className="bg-muted px-1 rounded">JSON</code>{" "}
                        para envio direto ao endpoint do SAP Integration Suite.
                      </p>
                    </div>

                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-foreground">
                          2. XML BusinessPartnerSUITEBulkReplicateRequest (CIG)
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copySnippet("cig-xml", sapAribaCigXml)}
                        >
                          {copiedKey === "cig-xml" ? (
                            <Check className="w-4 h-4 mr-1 text-primary" />
                          ) : (
                            <Copy className="w-4 h-4 mr-1" />
                          )}
                          {copiedKey === "cig-xml" ? "Copiado" : "Copiar"}
                        </Button>
                      </div>
                      <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto leading-relaxed">
                        <code>{sapAribaCigXml}</code>
                      </pre>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="totvs_protheus">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-foreground">
                          1. Chamada REST API v1 (format=totvs_protheus)
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copySnippet("protheus-curl", protheusCurl)}
                        >
                          {copiedKey === "protheus-curl" ? (
                            <Check className="w-4 h-4 mr-1 text-primary" />
                          ) : (
                            <Copy className="w-4 h-4 mr-1" />
                          )}
                          {copiedKey === "protheus-curl" ? "Copiado" : "Copiar"}
                        </Button>
                      </div>
                      <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto leading-relaxed">
                        <code>{protheusCurl}</code>
                      </pre>
                    </div>

                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-foreground">
                          2. Payload mapeado para tabela SA2 (Protheus FWRest)
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copySnippet("protheus-payload", protheusPayload)}
                        >
                          {copiedKey === "protheus-payload" ? (
                            <Check className="w-4 h-4 mr-1 text-primary" />
                          ) : (
                            <Copy className="w-4 h-4 mr-1" />
                          )}
                          {copiedKey === "protheus-payload" ? "Copiado" : "Copiar"}
                        </Button>
                      </div>
                      <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto leading-relaxed">
                        <code>{protheusPayload}</code>
                      </pre>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="sankhya">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-foreground">
                          1. Chamada REST API v1 (format=sankhya)
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copySnippet("sankhya-curl", sankhyaCurl)}
                        >
                          {copiedKey === "sankhya-curl" ? (
                            <Check className="w-4 h-4 mr-1 text-primary" />
                          ) : (
                            <Copy className="w-4 h-4 mr-1" />
                          )}
                          {copiedKey === "sankhya-curl" ? "Copiado" : "Copiar"}
                        </Button>
                      </div>
                      <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto leading-relaxed">
                        <code>{sankhyaCurl}</code>
                      </pre>
                    </div>

                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-foreground">
                          2. Payload CRUDServiceProvider.saveRecord (Parceiro)
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copySnippet("sankhya-payload", sankhyaPayload)}
                        >
                          {copiedKey === "sankhya-payload" ? (
                            <Check className="w-4 h-4 mr-1 text-primary" />
                          ) : (
                            <Copy className="w-4 h-4 mr-1" />
                          )}
                          {copiedKey === "sankhya-payload" ? "Copiado" : "Copiar"}
                        </Button>
                      </div>
                      <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto leading-relaxed">
                        <code>{sankhyaPayload}</code>
                      </pre>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="endpoints">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-3">
                      <h4 className="text-sm font-semibold text-foreground">
                        Endpoints Públicos da API REST v1
                      </h4>
                      <div className="space-y-2.5 text-sm">
                        <div className="p-3 rounded-lg border border-border bg-muted/40">
                          <div className="flex items-center gap-2 mb-1">
                            <Badge>POST</Badge>
                            <code className="text-xs font-mono font-semibold">/api/v1/validate</code>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Analisa o CNPJ em tempo real e retorna a decisão (<code className="bg-muted px-1 rounded">approve | review | block</code>) + payload no formato escolhido (<code className="bg-muted px-1 rounded">standard</code>, <code className="bg-muted px-1 rounded">sap_ariba</code>, <code className="bg-muted px-1 rounded">totvs_protheus</code>, <code className="bg-muted px-1 rounded">sankhya</code>).
                          </p>
                        </div>
                        <div className="p-3 rounded-lg border border-border bg-muted/40">
                          <div className="flex items-center gap-2 mb-1">
                            <Badge variant="secondary">GET</Badge>
                            <code className="text-xs font-mono font-semibold">/api/v1/suppliers/:cnpj?format=...</code>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Recupera a última análise do fornecedor no formato do ERP sem consumir nova consulta.
                          </p>
                        </div>
                        <div className="p-3 rounded-lg border border-border bg-muted/40">
                          <div className="flex items-center gap-2 mb-1">
                            <Badge variant="secondary">GET</Badge>
                            <code className="text-xs font-mono font-semibold">/api/v1/validations/:id?format=...</code>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Consulta os dados completos de uma validação específica por ID.
                          </p>
                        </div>
                        <div className="p-3 rounded-lg border border-border bg-muted/40">
                          <div className="flex items-center gap-2 mb-1">
                            <Badge variant="secondary">GET</Badge>
                            <code className="text-xs font-mono font-semibold">/api/v1/validations/:id/pdf</code>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Download direto do dossiê em PDF para anexar automaticamente em pedidos de compra ou workflows.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-foreground">
                          Webhooks Assinados (HMAC-SHA256)
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copySnippet("webhook-verify", webhookVerifySnippet)}
                        >
                          {copiedKey === "webhook-verify" ? (
                            <Check className="w-4 h-4 mr-1 text-primary" />
                          ) : (
                            <Copy className="w-4 h-4 mr-1" />
                          )}
                          {copiedKey === "webhook-verify" ? "Copiado" : "Copiar"}
                        </Button>
                      </div>
                      <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto leading-relaxed">
                        <code>{webhookVerifySnippet}</code>
                      </pre>
                      <p className="text-xs text-muted-foreground pt-1">
                        Eventos suportados: <code className="bg-muted px-1 rounded">validation.completed</code>,{" "}
                        <code className="bg-muted px-1 rounded">supplier.critical_risk</code> e{" "}
                        <code className="bg-muted px-1 rounded">monitoring.status_changed</code> com headers{" "}
                        <code className="bg-muted px-1 rounded">X-FornecedorFlow-Event</code> e{" "}
                        <code className="bg-muted px-1 rounded">X-FornecedorFlow-Signature</code>.
                      </p>
                    </div>
                  </div>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          {/* Security & Architecture Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-8">
            <div className="bg-card border border-border rounded-lg p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4 text-primary" />
              </div>
              <div>
                <div className="text-sm font-semibold text-foreground">API Keys seguras</div>
                <p className="text-xs text-muted-foreground">
                  Chaves <code className="bg-muted px-1 rounded">ff_live_...</code> armazenadas com hash SHA-256.
                </p>
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                <Webhook className="w-4 h-4 text-primary" />
              </div>
              <div>
                <div className="text-sm font-semibold text-foreground">Webhooks HMAC-SHA256</div>
                <p className="text-xs text-muted-foreground">
                  Notificações assinadas em tempo real com histórico de entregas.
                </p>
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4 text-primary" />
              </div>
              <div>
                <div className="text-sm font-semibold text-foreground">Credenciais AES-256-GCM</div>
                <p className="text-xs text-muted-foreground">
                  Tokens e senhas do seu ERP protegidos por criptografia autenticada.
                </p>
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                <Plug className="w-4 h-4 text-primary" />
              </div>
              <div>
                <div className="text-sm font-semibold text-foreground">Envio 1-clique + Automático</div>
                <p className="text-xs text-muted-foreground">
                  Sincronize automaticamente na análise ou clique em Enviar para ERP.
                </p>
              </div>
            </div>
          </div>

          {/* Bottom CTA inside #apis */}
          <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button
              size="lg"
              onClick={() => (user ? setLocation("/integrations") : handleRegister())}
              data-testid="button-apis-cta"
            >
              {user ? "Configurar Integrações no Painel" : "Criar Conta e Testar API"}
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
            <Button variant="outline" size="lg" asChild>
              <a href="/api/v1/docs" target="_blank" rel="noopener noreferrer" data-testid="button-apis-docs-bottom">
                <ExternalLink className="w-4 h-4 mr-2" />
                Abrir Documentação Completa
              </a>
            </Button>
            <Button variant="outline" size="lg" asChild>
              <a
                href="/api/v1/openapi.json"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="button-apis-openapi-bottom"
              >
                <FileJson className="w-4 h-4 mr-2" />
                Baixar OpenAPI 3.1
              </a>
            </Button>
          </div>
        </div>
      </section>

      {/* Pricing Preview */}
      <section id="planos" className="py-20 bg-muted/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-3xl font-bold text-foreground mb-4">
            Planos para todos os tamanhos
          </h2>
          <p className="text-lg text-muted-foreground mb-12">
            Escolha o plano ideal para suas necessidades de validação
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 max-w-7xl mx-auto">
            <Card data-testid="card-plan-free">
              <CardHeader>
                <CardTitle>Gratuito</CardTitle>
                <CardDescription>Ideal para testes</CardDescription>
                <div className="text-3xl font-bold text-foreground">R$ 0</div>
                <div className="text-sm text-muted-foreground">/mês</div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm text-muted-foreground">
                  <li>• 10 validações/mês</li>
                  <li>• Relatórios básicos</li>
                  <li>• Suporte por email</li>
                </ul>
              </CardContent>
              <CardFooter>
                <Button
                  className="w-full"
                  variant="outline"
                  onClick={() => handleSelectPlan('free')}
                  data-testid="button-plan-free"
                >
                  Começar Grátis
                </Button>
              </CardFooter>
            </Card>

            <Card data-testid="card-plan-basic">
              <CardHeader>
                <CardTitle>Básico</CardTitle>
                <CardDescription>Para empresas em crescimento</CardDescription>
                <div className="text-3xl font-bold text-foreground">R$ 147</div>
                <div className="text-sm text-muted-foreground">/mês</div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm text-muted-foreground">
                  <li>• 500 validações/mês</li>
                  <li>• 5 Certidões oficiais + FGTS (PDF)</li>
                  <li>• SINTEGRA, Simples Nacional e PGFN</li>
                  <li>• Compliance &amp; ESG (CEIS, CNEP, MTE, IBAMA)</li>
                  <li>• API REST v1 + Webhooks HMAC</li>
                </ul>
              </CardContent>
              <CardFooter>
                <Button
                  className="w-full"
                  onClick={() => handleSelectPlan('basic')}
                  data-testid="button-plan-basic"
                >
                  Assinar Agora
                </Button>
              </CardFooter>
            </Card>

            <Card className="border-primary relative" data-testid="card-plan-pro">
              {/* Badge for most popular */}
              <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                <Badge className="bg-primary text-primary-foreground">Mais Popular</Badge>
              </div>
              <CardHeader>
                <CardTitle>Profissional</CardTitle>
                <CardDescription>Para empresas em crescimento</CardDescription>
                <div className="text-3xl font-bold text-foreground">R$ 297</div>
                <div className="text-sm text-muted-foreground">/mês</div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm text-muted-foreground">
                  <li>• 1.000 validações/mês</li>
                  <li>• Tudo do plano Básico + relatórios PDF/Excel</li>
                  <li>• Conectores SAP Ariba/CIG, Protheus e Sankhya</li>
                  <li>• Monitoramento contínuo 24/7</li>
                  <li>• Suporte prioritário</li>
                </ul>
              </CardContent>
              <CardFooter>
                <Button
                  className="w-full"
                  onClick={() => handleSelectPlan('professional')}
                  data-testid="button-plan-pro"
                >
                  Assinar Agora
                </Button>
              </CardFooter>
            </Card>

            <Card data-testid="card-plan-enterprise">
              <CardHeader>
                <CardTitle>Empresarial</CardTitle>
                <CardDescription>Para grandes volumes</CardDescription>
                <div className="text-3xl font-bold text-foreground">R$ 997</div>
                <div className="text-sm text-muted-foreground">/mês</div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm text-muted-foreground">
                  <li>• Validações ilimitadas</li>
                  <li>• Dossiê completo + White-label</li>
                  <li>• Integração ERP dedicada (Ariba/CIG, Protheus, Sankhya)</li>
                  <li>• Suporte dedicado</li>
                  <li>• Treinamento incluso</li>
                </ul>
              </CardContent>
              <CardFooter>
                <Button
                  className="w-full"
                  variant="outline"
                  onClick={() => handleSelectPlan('enterprise')}
                  data-testid="button-plan-enterprise"
                >
                  Falar com Vendas
                </Button>
              </CardFooter>
            </Card>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-card border-t border-border py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row justify-between items-center">
            <div className="flex items-center space-x-2 mb-4 md:mb-0">
              <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center">
                <Shield className="w-5 h-5 text-primary-foreground" />
              </div>
              <span className="text-xl font-bold text-foreground">ValidaFornecedor</span>
            </div>
            <div className="text-sm text-muted-foreground">
              © {new Date().getFullYear()} ValidaFornecedor. Todos os direitos reservados.
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-border/60 text-center text-sm text-muted-foreground space-y-1">
            <p>
              Desenvolvido pela <strong className="font-semibold text-foreground">Redsun Tecnologia</strong>
            </p>
            <p>CNPJ 34.381.044/0001-20</p>
          </div>
        </div>
      </footer>

      <CheckoutDialog
        open={checkoutOpen}
        onOpenChange={setCheckoutOpen}
        planId={selectedPlanId}
      />
    </div>
  );
}

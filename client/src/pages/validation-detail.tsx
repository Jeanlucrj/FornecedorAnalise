import { FinancialFindings, ComplianceFindings, Coverage } from "@/components/validation/evidence";
import { useEffect } from "react";
import { useParams, useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/hooks/use-toast";
import { downloadPDF } from "@/lib/pdfExport";
import { apiRequest } from "@/lib/queryClient";
import { SendToErpButton } from "@/components/validation/send-to-erp-button";
import { ArrowLeft, Building, Download, RefreshCw, Calendar, MapPin, Phone, Mail, Eye, FileText, Shield, TrendingUp, Users, CheckCircle, XCircle, AlertTriangle, ExternalLink } from "lucide-react";
import { isUnauthorizedError } from "@/lib/authUtils";

export default function ValidationDetail() {
  const { id } = useParams<{ id: string }>();
  const [location, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: validation, isLoading, error } = useQuery<any>({
    queryKey: [`/api/validations/${id}`],
    enabled: !!id,
    retry: false,
  });

  // Mutation for revalidation
  const revalidateMutation = useMutation({
    mutationFn: async () => {
      if (!validation?.supplier?.cnpj) {
        throw new Error('CNPJ não encontrado para revalidação');
      }

      const response = await apiRequest('POST', '/api/validate', {
        cnpj: validation.supplier.cnpj,
        analysisType: 'complete',
      });

      return response.json();
    },
    onSuccess: (newValidation: any) => {
      queryClient.invalidateQueries({ queryKey: ['/api/validations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/dashboard/stats'] });
      queryClient.invalidateQueries({ queryKey: ['/api/dashboard/recent'] });

      toast({
        title: "Revalidação concluída",
        description: "Consulta atualizada com as fontes oficiais mais recentes.",
      });

      if (newValidation?.validation?.id) {
        setLocation(`/validation/${newValidation.validation.id}`);
      }
    },
    onError: (error: any) => {
      toast({
        title: "Erro na Revalidação",
        description: error.message || "Não foi possível atualizar os dados.",
        variant: "destructive",
      });
    },
  });

  // Determine analysis type based on database data and URL
  const urlHasQuickView = location.includes('view=quick');
  const isQuickAnalysisType = validation?.validation?.analysisType === 'quick';

  // Set the correct view based on analysis type from database
  const isQuickView = isQuickAnalysisType || urlHasQuickView;

  // Handle unauthorized error safely inside useEffect
  useEffect(() => {
    if (error && isUnauthorizedError(error as Error)) {
      toast({
        title: "Sessão expirada",
        description: "Você foi desconectado. Faça login novamente.",
        variant: "destructive",
      });
      if (!isLoading) {
        setLocation("/");
      }
    }
  }, [error, isLoading, toast, setLocation]);

  const handleExportPDF = async () => {
    if (!validation) return;

    try {
      await downloadPDF(validation.validation.id, validation.supplier?.companyName);
      toast({
        title: "PDF Exportado",
        description: "Relatório baixado com sucesso!",
      });
    } catch (error) {
      toast({
        title: "Erro na Exportação",
        description: "Não foi possível gerar o relatório PDF.",
        variant: "destructive",
      });
    }
  };

  const handleGoBack = () => {
    window.history.back();
  };

  const handleToggleView = () => {
    // If this is a quick analysis type, we can't show complete view - it doesn't have that data
    if (isQuickAnalysisType) {
      toast({
        title: "Visualização não disponível",
        description: "Esta é uma análise rápida e não possui dados completos para exibir.",
        variant: "destructive",
      });
      return;
    }

    const newLocation = urlHasQuickView
      ? `/validation/${id}`
      : `/validation/${id}?view=quick`;
    window.location.href = newLocation;
  };

  const handleRefreshValidation = () => {
    if (revalidateMutation.isPending) {
      return;
    }

    revalidateMutation.mutate();
  };

  const formatDate = (dateString: string) => {
    if (!dateString) return "Data não disponível";
    try {
      const date = new Date(dateString);
      return date.toLocaleDateString('pt-BR');
    } catch {
      return "Data inválida";
    }
  };

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <div className="flex items-center space-x-4">
          <Skeleton className="h-10 w-10" />
          <Skeleton className="h-8 w-64" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
          <div className="space-y-6">
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !validation) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="p-12 text-center">
            <Building className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-foreground mb-2">
              Validação não encontrada
            </h3>
            <p className="text-muted-foreground mb-4">
              A validação solicitada não foi encontrada ou você não tem permissão para visualizá-la.
            </p>
            <Button onClick={handleGoBack} variant="outline">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Voltar
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { validation: validationData, supplier, analysis } = validation;

  return (
    <div className="p-6 space-y-6" data-testid="validation-detail">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-4">
          <Button variant="ghost" size="sm" onClick={handleGoBack} data-testid="button-back">
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-foreground">
              {supplier?.companyName || 'Empresa'}
            </h1>
            <p className="text-muted-foreground">
              {isQuickAnalysisType ? 'Análise Rápida' : 'Análise Completa'} - realizada em {formatDate(validationData.createdAt)}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          <Button
            variant="outline"
            onClick={() => revalidateMutation.mutate()}
            disabled={revalidateMutation.isPending || !supplier?.cnpj}
            data-testid="button-revalidate"
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${revalidateMutation.isPending ? 'animate-spin' : ''}`} />
            {revalidateMutation.isPending ? 'Revalidando...' : 'Revalidar'}
          </Button>
          <SendToErpButton validationId={validationData.id} />
          <Button variant="outline" onClick={handleExportPDF} data-testid="button-export-pdf">
            <Download className="w-4 h-4 mr-2" />
            Exportar PDF
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">

          {/* Quick Analysis View - Basic Info Only */}
          {isQuickAnalysisType || urlHasQuickView ? (
            <Card data-testid="card-quick-analysis">
              <CardHeader>
                <CardTitle className="flex items-center space-x-2">
                  <Building className="w-5 h-5" />
                  <span>Análise Rápida</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Nome da Empresa</label>
                    <p className="text-foreground font-medium">{supplier?.companyName || 'N/A'}</p>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">CNPJ</label>
                    <p className="text-foreground">{supplier?.cnpj || 'N/A'}</p>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Data de Abertura</label>
                    <p className="text-foreground">{formatDate(supplier?.openingDate)}</p>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Score de Risco</label>
                    <p className={`font-medium text-lg ${validationData.score >= 80 ? 'text-green-600' :
                      validationData.score >= 50 ? 'text-yellow-600' : 'text-red-600'
                      }`}>
                      {validationData.score}/100
                    </p>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Status</label>
                    <div className="mt-1">
                      <Coverage assessment={validationData.cadastralStatus?.assessment} />
              <StatusBadge status={validationData.status} />
                    </div>
                  </div>
                </div>

                {/* Market Data for Quick View */}
                <div className="mt-6 pt-6 border-t">
                  <h4 className="text-sm font-semibold text-primary mb-3 flex items-center">
                    <TrendingUp className="w-4 h-4 mr-2" />
                    Informações de Mercado (B3)
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Ticker</label>
                      <p className="text-foreground font-bold text-primary">{validationData.financialMarketData?.ticker || 'N/D'}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Preço da Ação</label>
                      <p className="text-foreground">
                        {validationData.financialMarketData?.price ? `${validationData.financialMarketData.currency || 'BRL'} ${validationData.financialMarketData.price.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'N/D'}
                      </p>
                    </div>
                    <div className="md:col-span-2">
                      <label className="text-sm font-medium text-muted-foreground">Valuation (Market Cap)</label>
                      <p className="text-foreground">
                        {validationData.financialMarketData?.marketCap ? `${validationData.financialMarketData.currency || 'BRL'} ${validationData.financialMarketData.marketCap.toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 2 })}` : 'N/D'}
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : (
            /* Complete Analysis View - All Information */
            <>
              {/* Company Information */}
              <Card data-testid="card-company-info">
                <CardHeader>
                  <CardTitle className="flex items-center space-x-2">
                    <Building className="w-5 h-5" />
                    <span>Informações da Empresa</span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Razão Social</label>
                      <p className="text-foreground">{supplier?.companyName || 'N/A'}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Nome Fantasia</label>
                      <p className="text-foreground">{supplier?.tradeName || 'N/A'}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">CNPJ</label>
                      <p className="font-mono text-foreground">{supplier?.cnpj || 'N/A'}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Situação Legal</label>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5">
                        <p className="text-foreground">{supplier?.legalStatus || 'N/A'}</p>
                        {validationData.financialHealth?.isBankrupt && (
                          <span className="px-2 py-0.5 text-xs font-semibold rounded bg-red-600 text-white">
                            FALIDA
                          </span>
                        )}
                        {!validationData.financialHealth?.isBankrupt &&
                          validationData.financialHealth?.judicialRecovery && (
                            <span className="px-2 py-0.5 text-xs font-semibold rounded bg-red-600 text-white">
                              EM RECUPERAÇÃO JUDICIAL
                            </span>
                          )}
                      </div>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Porte da Empresa</label>
                      <p className="text-foreground">{supplier?.companySize || 'N/A'}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Data de Abertura</label>
                      <p className="text-foreground">
                        {supplier?.openingDate ? new Date(supplier.openingDate).toLocaleDateString('pt-BR') : 'N/A'}
                      </p>
                    </div>
                  </div>

                  {supplier?.address && (
                    <div className="flex items-start space-x-2 pt-4">
                      <MapPin className="w-4 h-4 text-muted-foreground mt-1" />
                      <div>
                        <p className="text-foreground">{supplier.address}</p>
                        <p className="text-sm text-muted-foreground">
                          {supplier.city}, {supplier.state} - {supplier.zipCode}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center space-x-6 pt-4">
                    {supplier?.phone && (
                      <div className="flex items-center space-x-2">
                        <Phone className="w-4 h-4 text-muted-foreground" />
                        <span className="text-foreground">{supplier.phone}</span>
                      </div>
                    )}
                    {supplier?.email && (
                      <div className="flex items-center space-x-2">
                        <Mail className="w-4 h-4 text-muted-foreground" />
                        <span className="text-foreground">{supplier.email}</span>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Informações de Mercado (B3) - Complete View */}
              <Card data-testid="card-market-data">
                <CardHeader>
                  <CardTitle className="flex items-center space-x-2">
                    <TrendingUp className="w-5 h-5 text-primary" />
                    <span>Informações de Mercado (B3)</span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Ticker</label>
                      <p className="text-lg font-bold text-primary">{validationData.financialMarketData?.ticker || 'N/D'}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Preço da Ação</label>
                      <p className="text-foreground font-medium">
                        {validationData.financialMarketData?.price ? `${validationData.financialMarketData.currency || 'BRL'} ${validationData.financialMarketData.price.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'N/D'}
                      </p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Valuation (Market Cap)</label>
                      <p className="text-foreground font-medium">
                        {validationData.financialMarketData?.marketCap ? `${validationData.financialMarketData.currency || 'BRL'} ${validationData.financialMarketData.marketCap.toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 2 })}` : 'N/D'}
                      </p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Fonte</label>
                      <p className="text-sm text-muted-foreground">{validationData.financialMarketData?.source || 'B3 / HG Brasil / Brapi'}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Status Cadastral */}
              {validationData.cadastralStatus && (
                <Card data-testid="card-cadastral-status">
                  <CardHeader>
                    <CardTitle className="flex items-center space-x-2">
                      <FileText className="w-5 h-5" />
                      <span>Status Cadastral</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-sm font-medium text-muted-foreground">Situação RF</label>
                        {(() => {
                          const rfStatus =
                            validationData.cadastralStatus?.status || supplier?.legalStatus || 'N/A';
                          const isRfActive = ['ATIVA', 'REGULAR', 'APROVADO'].includes(
                            String(rfStatus).toUpperCase().trim()
                          );
                          return (
                            <p className={`font-medium ${isRfActive ? 'text-green-600' : 'text-red-600'}`}>
                              {rfStatus}
                            </p>
                          );
                        })()}
                      </div>
                      <div>
                        <label className="text-sm font-medium text-muted-foreground">Data de Abertura</label>
                        <p className="text-foreground">{formatDate(supplier?.openingDate)}</p>
                      </div>
                      <div>
                        <label className="text-sm font-medium text-muted-foreground">CNAE Principal</label>
                        <p className="text-foreground">{supplier?.cnaeCode || 'N/A'}</p>
                      </div>
                      <div>
                        <label className="text-sm font-medium text-muted-foreground">Capital Social</label>
                        <p className="text-foreground">
                          {supplier?.shareCapital ? `R$ ${Number(supplier.shareCapital).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'N/A'}
                        </p>
                      </div>
                    </div>

                    {(validationData.cadastralStatus?.simplesNacional ||
                      validationData.cadastralStatus?.sintegra ||
                      validationData.cadastralStatus?.brasilApi?.cepVerification ||
                      validationData.cadastralStatus?.brasilApi?.domainVerification) && (
                      <div className="pt-4 border-t border-border/60">
                        <h4 className="text-sm font-semibold text-foreground mb-3">
                          Dados Fiscais, Endereço &amp; Domínio
                        </h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                          {validationData.cadastralStatus?.simplesNacional && !validationData.cadastralStatus.simplesNacional.unverified && (
                            <div className="p-3 rounded-lg border border-border/60 bg-muted/20 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-muted-foreground font-medium">Simples Nacional / MEI</span>
                                <span className="font-semibold text-foreground">
                                  {validationData.cadastralStatus.simplesNacional.optanteMei
                                    ? 'MEI (Optante)'
                                    : validationData.cadastralStatus.simplesNacional.optanteSimples
                                      ? 'Optante'
                                      : 'Não Optante'}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground">
                                {validationData.cadastralStatus.simplesNacional.simplesSituacao}
                              </p>
                              {validationData.cadastralStatus.simplesNacional.receiptUrl && (
                                <a
                                  href={validationData.cadastralStatus.simplesNacional.receiptUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                >
                                  Ver comprovante
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          )}

                          {validationData.cadastralStatus?.sintegra && (
                            <div className="p-3 rounded-lg border border-border/60 bg-muted/20 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-muted-foreground font-medium">
                                  SINTEGRA / IE {validationData.cadastralStatus.sintegra.uf ? `(${validationData.cadastralStatus.sintegra.uf})` : ''}
                                </span>
                                <span className="font-semibold text-foreground">
                                  {validationData.cadastralStatus.sintegra.status === 'found'
                                    ? validationData.cadastralStatus.sintegra.inscricaoEstadual || 'Habilitada'
                                    : validationData.cadastralStatus.sintegra.status === 'not_registered'
                                      ? 'Sem IE / Não contribuinte'
                                      : 'Não verificada'}
                                </span>
                              </div>
                              {(validationData.cadastralStatus.sintegra.situacaoCadastral || validationData.cadastralStatus.sintegra.issue) && (
                                <p className="text-xs text-muted-foreground">
                                  {validationData.cadastralStatus.sintegra.situacaoCadastral || validationData.cadastralStatus.sintegra.issue}
                                </p>
                              )}
                              {validationData.cadastralStatus.sintegra.receiptUrl && (
                                <a
                                  href={validationData.cadastralStatus.sintegra.receiptUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                >
                                  Ver comprovante
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          )}

                          {validationData.cadastralStatus?.brasilApi?.cepVerification && (
                            <div className="p-3 rounded-lg border border-border/60 bg-muted/20 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-muted-foreground font-medium">CEP &amp; Geolocalização (BrasilAPI)</span>
                                <span
                                  className={`font-semibold ${
                                    validationData.cadastralStatus.brasilApi.cepVerification.addressMatch
                                      ? 'text-green-600'
                                      : 'text-amber-600'
                                  }`}
                                >
                                  {validationData.cadastralStatus.brasilApi.cepVerification.addressMatch
                                    ? 'VALIDADO'
                                    : 'DIVERGENTE'}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground">
                                {validationData.cadastralStatus.brasilApi.cepVerification.city}/{validationData.cadastralStatus.brasilApi.cepVerification.state} — CEP {validationData.cadastralStatus.brasilApi.cepVerification.cep}
                              </p>
                              {validationData.cadastralStatus.brasilApi.cepVerification.googleMapsUrl && (
                                <a
                                  href={validationData.cadastralStatus.brasilApi.cepVerification.googleMapsUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                >
                                  Abrir no Google Maps
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          )}

                          {validationData.cadastralStatus?.brasilApi?.domainVerification && (
                            <div className="p-3 rounded-lg border border-border/60 bg-muted/20 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-muted-foreground font-medium">Domínio Corporativo (Registro.br)</span>
                                <span
                                  className={`font-semibold ${
                                    validationData.cadastralStatus.brasilApi.domainVerification.active
                                      ? 'text-green-600'
                                      : 'text-amber-600'
                                  }`}
                                >
                                  {validationData.cadastralStatus.brasilApi.domainVerification.active
                                    ? 'ATIVO'
                                    : validationData.cadastralStatus.brasilApi.domainVerification.status}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground">
                                {validationData.cadastralStatus.brasilApi.domainVerification.domain}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Saúde Financeira */}
              {validationData.financialHealth && (
                <Card data-testid="card-financial-health">
                  <CardHeader>
                    <CardTitle className="flex items-center space-x-2">
                      <TrendingUp className="w-5 h-5" />
                      <span>Saúde Financeira</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <FinancialFindings data={validationData.financialHealth} />
                      {validationData.financialHealth?.pgfnDebtors && (
                        <div>
                          <label className="text-sm font-medium text-muted-foreground">Dívida Ativa Federal (PGFN)</label>
                          <p
                            className={`font-medium ${
                              validationData.financialHealth.pgfnDebtors.unverified
                                ? 'text-amber-600'
                                : validationData.financialHealth.pgfnDebtors.hasDebts
                                  ? 'text-red-600'
                                  : 'text-green-600'
                            }`}
                          >
                            {validationData.financialHealth.pgfnDebtors.unverified
                              ? 'NÃO VERIFICADA'
                              : validationData.financialHealth.pgfnDebtors.hasDebts
                                ? validationData.financialHealth.pgfnDebtors.totalDebtFormatted || 'CONSTA DÉBITO'
                                : 'NADA CONSTA'}
                          </p>
                          {validationData.financialHealth.pgfnDebtors.receiptUrl && (
                            <a
                              href={validationData.financialHealth.pgfnDebtors.receiptUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-primary hover:underline mt-0.5"
                            >
                              Ver comprovante
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      )}

                  </CardContent>
                </Card>
              )}

              {/* Certidões Negativas */}
              {validationData.certificates && (
                <Card data-testid="card-certificates">
                  <CardHeader>
                    <CardTitle className="flex items-center space-x-2">
                      <Shield className="w-5 h-5" />
                      <span>Certidões Negativas</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {[
                        { key: 'federal', label: 'Federal' },
                        { key: 'state', label: 'Estadual' },
                        { key: 'municipal', label: 'Municipal' },
                        { key: 'labor', label: 'Trabalhista' },
                        ...(validationData.certificates?.fgts
                          ? [{ key: 'fgts', label: 'FGTS / CRF (Caixa)' }]
                          : []),
                      ].map(({ key, label }) => {
                        const cert = validationData.certificates?.[key];
                        const status = cert?.status;
                        const isValid = status === 'valid';
                        const isUnverified = !status || status === 'unverified';
                        const isExpiring = status === 'expiring';

                        return (
                          <div key={key} className="p-3 rounded-lg border border-border/60 bg-muted/20 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-sm font-medium text-muted-foreground">{label}</label>
                              <div className="flex items-center space-x-2">
                                {isValid ? (
                                  <CheckCircle className="w-4 h-4 text-green-600" />
                                ) : isUnverified || isExpiring ? (
                                  <AlertTriangle className="w-4 h-4 text-amber-500" />
                                ) : (
                                  <XCircle className="w-4 h-4 text-red-600" />
                                )}
                                <span
                                  className={`font-medium text-sm ${
                                    isValid
                                      ? 'text-green-600'
                                      : isUnverified || isExpiring
                                        ? 'text-amber-600'
                                        : 'text-red-600'
                                  }`}
                                >
                                  {isValid
                                    ? 'VÁLIDA'
                                    : isUnverified
                                      ? 'NÃO VERIFICADA'
                                      : isExpiring
                                        ? 'VENCENDO'
                                        : cert?.status === 'expired' ? 'VENCIDA' : 'COM PENDÊNCIA'}
                                </span>
                              </div>
                            </div>
                            {!isUnverified && (cert?.expiryDate || cert?.documentNumber) && (
                              <p className="text-xs text-muted-foreground">
                                {cert?.expiryDate ? `Validade: ${formatDate(cert.expiryDate)}` : ''}
                                {cert?.expiryDate && cert?.documentNumber ? ' • ' : ''}
                                {cert?.documentNumber ? `Cód: ${cert.documentNumber}` : ''}
                              </p>
                            )}
                            {cert?.processCount != null && <p className="text-sm">{cert.processCount} processo(s) na CNDT</p>}
                            {cert?.note && (
                              <p className="text-xs text-muted-foreground">{cert.note}</p>
                            )}
                            {!isValid && cert?.issue && (
                              <p className="text-xs text-muted-foreground line-clamp-2">{cert.issue}</p>
                            )}
                            {cert?.receiptUrl && (
                              <a
                                href={cert.receiptUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                              >
                                Ver comprovante
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Análise de Risco e Compliance */}
              {validationData.riskAnalysis && (
                <Card data-testid="card-risk-analysis">
                  <CardHeader>
                    <CardTitle className="flex items-center space-x-2">
                      <AlertTriangle className="w-5 h-5" />
                      <span>Análise de Risco e Compliance</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <ComplianceFindings data={validationData.riskAnalysis} />
                    {validationData.riskAnalysis?.complianceChecks && (
                      <div><div className="space-y-2">
                          {validationData.riskAnalysis.esg?.ibama && (
                            <div className="p-3 rounded-lg border border-border/60 bg-muted/20 flex items-center justify-between gap-2">
                              <div>
                                <div className="text-foreground font-medium">IBAMA (Ambiental / ESG)</div>
                                {(validationData.riskAnalysis.esg.ibama.receiptUrl ||
                                  validationData.riskAnalysis.complianceReceipts?.ibama) && (
                                  <a
                                    href={
                                      validationData.riskAnalysis.esg.ibama.receiptUrl ||
                                      validationData.riskAnalysis.complianceReceipts?.ibama
                                    }
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline mt-0.5"
                                  >
                                    Ver comprovante
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                              <span
                                className={`font-semibold text-xs ${
                                  validationData.riskAnalysis.esg.ibama.status === 'regular'
                                    ? 'text-green-600'
                                    : validationData.riskAnalysis.esg.ibama.status === 'irregular'
                                      ? 'text-red-600'
                                      : validationData.riskAnalysis.esg.ibama.status === 'not_applicable' ||
                                          validationData.riskAnalysis.esg.ibama.status === 'not_registered'
                                        ? 'text-muted-foreground'
                                        : 'text-amber-600'
                                }`}
                              >
                                {validationData.riskAnalysis.esg.ibama.status === 'regular'
                                  ? 'REGULAR'
                                  : validationData.riskAnalysis.esg.ibama.status === 'irregular'
                                    ? 'IRREGULAR'
                                    : validationData.riskAnalysis.esg.ibama.status === 'not_applicable' ||
                                        validationData.riskAnalysis.esg.ibama.status === 'not_registered'
                                      ? 'Sem registro'
                                      : 'NÃO VERIFICADO'}
                              </span>
                            </div>
                          )}

                          {validationData.financialHealth?.pgfnDebtors && (
                            <div className="p-3 rounded-lg border border-border/60 bg-muted/20 flex items-center justify-between gap-2">
                              <div>
                                <div className="text-foreground font-medium">Dívida Ativa Federal (PGFN)</div>
                                {validationData.financialHealth.pgfnDebtors.receiptUrl && (
                                  <a
                                    href={validationData.financialHealth.pgfnDebtors.receiptUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline mt-0.5"
                                  >
                                    Ver comprovante
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                              <span
                                className={`font-semibold text-xs ${
                                  validationData.financialHealth.pgfnDebtors.unverified
                                    ? 'text-amber-600'
                                    : validationData.financialHealth.pgfnDebtors.hasDebts
                                      ? 'text-red-600'
                                      : 'text-green-600'
                                }`}
                              >
                                {validationData.financialHealth.pgfnDebtors.unverified
                                  ? 'NÃO VERIFICADA'
                                  : validationData.financialHealth.pgfnDebtors.hasDebts
                                    ? 'CONSTA'
                                    : 'NADA CONSTA'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {Array.isArray(validationData.riskAnalysis?.riskFactors) &&
                      validationData.riskAnalysis.riskFactors.length > 0 && (
                        <div className="space-y-2">
                          <label className="text-sm font-medium text-foreground flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-amber-500" />
                            Fatores de Risco Identificados
                          </label>
                          <div className="space-y-1.5">
                            {validationData.riskAnalysis.riskFactors.map((factor: any, idx: number) => (
                              <div
                                key={idx}
                                className="text-xs text-amber-800 dark:text-amber-200 bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-md"
                              >
                                • {typeof factor === 'string' ? factor : factor?.description}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                    {Array.isArray(validationData.riskAnalysis?.recommendations) &&
                      validationData.riskAnalysis.recommendations.length > 0 && (
                        <div className="space-y-2">
                          <label className="text-sm font-medium text-foreground block">
                            Recomendações
                          </label>
                          <div className="space-y-1.5">
                            {validationData.riskAnalysis.recommendations.map((rec: string, idx: number) => (
                              <div
                                key={idx}
                                className="text-xs text-blue-800 dark:text-blue-200 bg-blue-500/10 border border-blue-500/20 p-2.5 rounded-md"
                              >
                                • {rec}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                    {Array.isArray(validationData.riskAnalysis?.dataSourcers) &&
                      validationData.riskAnalysis.dataSourcers.length > 0 && (
                        <p className="text-xs text-muted-foreground pt-2 border-t border-border/60">
                          Fontes consultadas: {validationData.riskAnalysis.dataSourcers.join(', ')}
                        </p>
                      )}
                  </CardContent>
                </Card>
              )}

              {/* Ocorrências Jurídicas / Processos */}
              {((validationData.legalIssues?.processes?.length || 0) > 0 ||
                (validationData.legalIssues?.sanctions?.length || 0) > 0 ||
                (validationData.legalIssues?.restrictions?.length || 0) > 0) && (
                <Card data-testid="card-legal-issues">
                  <CardHeader>
                    <CardTitle className="flex items-center space-x-2">
                      <Shield className="w-5 h-5 text-red-600" />
                      <span>Ocorrências Jurídicas / Processos</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {(validationData.legalIssues.processes || []).map((proc: any, idx: number) => (
                      <div
                        key={`proc-${idx}`}
                        className="p-3 rounded-lg border border-red-500/30 bg-red-500/5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-foreground">{proc.type}</span>
                          {proc.court && (
                            <span className="text-xs text-muted-foreground">{proc.court}</span>
                          )}
                        </div>
                        {proc.status && (
                          <p className="text-xs text-muted-foreground">{proc.status}</p>
                        )}
                      </div>
                    ))}
                    {(validationData.legalIssues.sanctions || []).map((sanc: any, idx: number) => (
                      <div
                        key={`sanc-${idx}`}
                        className="p-3 rounded-lg border border-red-500/30 bg-red-500/5 text-xs text-foreground"
                      >
                        {sanc.type} {sanc.agency ? `— ${sanc.agency}` : ''}
                      </div>
                    ))}
                    {(validationData.legalIssues.restrictions || []).map((rest: any, idx: number) => (
                      <div
                        key={`rest-${idx}`}
                        className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/5 text-xs text-foreground"
                      >
                        {rest.type} {rest.agency ? `— ${rest.agency}` : ''}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}

              {/* Estrutura Societária */}
              {validation.partners && validation.partners.length > 0 && (() => {
                // Remover duplicatas baseado em nome
                const uniquePartners = validation.partners.reduce((acc: any[], current: any) => {
                  const exists = acc.find((p: any) => p.name === current.name);

                  if (!exists) {
                    acc.push(current);
                  } else {
                    const existingIndex = acc.findIndex((p: any) => p.name === current.name);

                    // Manter o que tem mais informações (CPF/CNPJ, sharePercentage ou qualificação com código)
                    const hasMoreInfo =
                      (current.cpfCnpj && !exists.cpfCnpj) ||
                      (current.sharePercentage > 0 && !exists.sharePercentage) ||
                      (/\d/.test(current.qualification || '') && !/\d/.test(exists.qualification || ''));

                    if (hasMoreInfo) {
                      acc[existingIndex] = current;
                    }
                  }

                  return acc;
                }, []);

                // Detectar sócios em recuperação judicial
                const checkRecoveryKeywords = (name: string) => {
                  const keywords = ['recuperação judicial', 'recuperacao judicial', 'em recuperação', 'em rj'];
                  return keywords.some(keyword => name.toLowerCase().includes(keyword));
                };

                return (
                  <Card data-testid="card-corporate-structure">
                    <CardHeader>
                      <CardTitle className="flex items-center space-x-2">
                        <Users className="w-5 h-5" />
                        <span>Estrutura Societária</span>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {uniquePartners.map((partner: any, index: number) => {
                        const isInRecovery = checkRecoveryKeywords(partner.name);

                        return (
                          <div
                            key={`${partner.name}-${index}`}
                            className={`p-3 rounded-lg border ${isInRecovery
                              ? 'bg-red-50 border-red-300 dark:bg-red-950/20 dark:border-red-800'
                              : 'bg-muted border-border'
                              }`}
                          >
                            <div className="flex items-start justify-between">
                              <div className="flex-1">
                                <h4 className="font-medium text-foreground flex items-center gap-2">
                                  {partner.name}
                                  {isInRecovery && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-red-600 text-white">
                                      <AlertTriangle className="w-3 h-3 mr-1" />
                                      RJ
                                    </span>
                                  )}
                                </h4>
                                <p className="text-sm text-muted-foreground mt-1">
                                  {partner.qualification}
                                </p>
                              </div>
                              {partner.sharePercentage && partner.sharePercentage > 0 && (
                                <div className="text-right">
                                  <p className="text-sm font-medium text-foreground">
                                    {Number(partner.sharePercentage).toFixed(2)}%
                                  </p>
                                  <p className="text-xs text-muted-foreground">Participação</p>
                                </div>
                              )}
                            </div>
                            {partner.cpfCnpj && (
                              <p className="text-xs text-muted-foreground mt-2 font-mono">
                                {partner.cpfCnpj}
                              </p>
                            )}
                            {partner.entryDate && (
                              <p className="text-xs text-muted-foreground mt-1">
                                Desde: {formatDate(partner.entryDate)}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </CardContent>
                  </Card>
                );
              })()}

              {/* Analysis Details */}
              {(analysis || validationData) && (() => {
                const rawMs = Number(analysis?.processingTime || validationData?.processingTime || 0);
                const formattedDuration =
                  rawMs >= 1000 ? `${(rawMs / 1000).toFixed(1)}s` : rawMs > 0 ? `${rawMs}ms` : 'N/A';
                return (
                  <Card data-testid="card-analysis-details">
                    <CardHeader>
                      <CardTitle>Detalhes da Análise</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="text-sm font-medium text-muted-foreground">Fonte dos Dados</label>
                          <p className="text-foreground">{analysis?.dataSource || validationData?.dataSource || 'N/A'}</p>
                        </div>
                        <div>
                          <label className="text-sm font-medium text-muted-foreground">Tempo de Processamento</label>
                          <p className="text-foreground">{formattedDuration}</p>
                        </div>
                        <div>
                          <label className="text-sm font-medium text-muted-foreground">Tipo de Análise</label>
                          <p className="text-foreground">
                            {isQuickAnalysisType ? 'Rápida (Cadastral)' : 'Completa (Todas as Fontes)'}
                          </p>
                        </div>
                        <div>
                          <label className="text-sm font-medium text-muted-foreground">Data da Análise</label>
                          <p className="text-foreground">{formatDate(validationData?.createdAt)}</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })()}
            </>
          )}
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Score Card */}
          <Card data-testid="card-score">
            <CardHeader>
              <CardTitle>Score de Risco</CardTitle>
            </CardHeader>
            <CardContent className="text-center space-y-4">
              <div className="text-6xl font-bold text-foreground">
                {validationData.score}
              </div>
              <div className="w-full h-3 bg-muted rounded-full overflow-hidden">
                <div
                  className={`h-3 rounded-full transition-all ${validationData.score >= 80 ? 'bg-success' :
                    validationData.score >= 50 ? 'bg-warning' :
                      'bg-destructive'
                    }`}
                  style={{ width: `${validationData.score}%` }}
                />
              </div>
              <Coverage assessment={validationData.cadastralStatus?.assessment} />
              <StatusBadge status={validationData.status} size="lg" />
            </CardContent>
          </Card>

          {/* Action Card */}
          <Card data-testid="card-actions">
            <CardHeader>
              <CardTitle>Ações</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button
                className="w-full"
                onClick={handleExportPDF}
                data-testid="button-export-report"
              >
                <Download className="w-4 h-4 mr-2" />
                Baixar Relatório
              </Button>
              <Button
                variant="outline"
                className="w-full"
                onClick={handleRefreshValidation}
                disabled={revalidateMutation.isPending}
                data-testid="button-refresh"
              >
                <RefreshCw className={`w-4 h-4 mr-2 ${revalidateMutation.isPending ? 'animate-spin' : ''}`} />
                {revalidateMutation.isPending ? 'Atualizando...' : 'Atualizar Validação'}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
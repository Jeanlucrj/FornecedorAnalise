import { FinancialFindings, ComplianceFindings, Coverage } from "@/components/validation/evidence";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { downloadPDF } from "@/lib/pdfExport";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import ScoreCircle from "./score-circle";
import { SendToErpButton } from "./send-to-erp-button";
import { Download, Bell, FileCheck, BarChart3, CheckCircle, Users, Shield, AlertTriangle, TrendingUp, ExternalLink } from "lucide-react";

interface AnalysisResultsProps {
  result: any;
  onNewValidation: () => void;
}

export default function AnalysisResults({ result, onNewValidation }: AnalysisResultsProps) {
  const { toast } = useToast();
  const { validation, supplier, partners, analysis } = result;
  const [isMonitoring, setIsMonitoring] = useState(Boolean(validation?.monitoringEnabled));
  const [isTogglingMonitoring, setIsTogglingMonitoring] = useState(false);

  const handleExportPDF = async () => {
    try {
      await downloadPDF(validation.id, supplier?.companyName || 'Fornecedor');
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

  const handleScheduleMonitoring = async () => {
    if (!validation?.id || isTogglingMonitoring) return;
    setIsTogglingMonitoring(true);
    const nextEnabled = !isMonitoring;
    try {
      await apiRequest("PATCH", `/api/validations/${validation.id}/monitoring`, {
        enabled: nextEnabled,
      });
      setIsMonitoring(nextEnabled);
      toast({
        title: nextEnabled ? "Monitoramento Ativado" : "Monitoramento Pausado",
        description: nextEnabled
          ? "Você receberá alertas sobre mudanças neste fornecedor."
          : "Monitoramento automático desativado para esta validação.",
      });
    } catch (error: any) {
      toast({
        title: "Erro ao atualizar monitoramento",
        description: error?.message || "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setIsTogglingMonitoring(false);
    }
  };

  const formatDate = (date: string | Date) => {
    if (!date) return 'N/A';
    return new Date(date).toLocaleDateString('pt-BR');
  };

  const formatCurrency = (value: number | string) => {
    if (!value) return 'R$ 0,00';
    const numValue = typeof value === 'string' ? parseFloat(value) : value;
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    }).format(numValue);
  };

  return (
    <div id="analysis-results" data-testid="analysis-results">
      {/* Score and Company Info */}
      <Card className="mb-6">
        <CardContent className="p-8">
          <div className="flex flex-col lg:flex-row items-center lg:items-start space-y-6 lg:space-y-0 lg:space-x-8">
            {/* Score Visualization */}
            <div className="flex flex-col items-center">
              <ScoreCircle score={validation.score} />
              <Coverage assessment={analysis?.cadastralStatus?.assessment} />
              <StatusBadge
                status={validation.status}
                className="mt-4 px-3 py-1 text-sm font-medium"
              />
            </div>

            {/* Company Info */}
            <div className="flex-1 text-center lg:text-left">
              <div className="mb-4">
                <h2 className="text-2xl font-bold text-foreground" data-testid="company-name">
                  {supplier?.companyName || 'Nome não disponível'}
                </h2>
                <p className="text-muted-foreground" data-testid="company-cnpj">
                  {supplier?.cnpj || '00.000.000/0000-00'}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Status</p>
                  <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2">
                    <p className="font-medium text-foreground" data-testid="company-status">
                      {supplier?.legalStatus || 'N/A'}
                    </p>
                    {analysis?.financialHealth?.isBankrupt && (
                      <span className="px-2 py-0.5 text-xs font-semibold rounded bg-red-600 text-white">
                        FALIDA
                      </span>
                    )}
                    {!analysis?.financialHealth?.isBankrupt &&
                      analysis?.financialHealth?.judicialRecovery && (
                        <span className="px-2 py-0.5 text-xs font-semibold rounded bg-red-600 text-white">
                          EM RECUPERAÇÃO JUDICIAL
                        </span>
                      )}
                  </div>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Situação</p>
                  <p className="font-medium text-foreground" data-testid="company-situation">
                    {supplier?.legalSituation || 'N/A'}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Porte</p>
                  <p className="font-medium text-foreground" data-testid="company-size">
                    {supplier?.companySize || 'N/A'}
                  </p>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-col space-y-2">
              <Button
                onClick={handleExportPDF}
                data-testid="button-export-pdf"
              >
                <Download className="w-4 h-4 mr-2" />
                Exportar PDF
              </Button>
              <Button
                variant={isMonitoring ? "default" : "secondary"}
                onClick={handleScheduleMonitoring}
                disabled={isTogglingMonitoring || !validation?.id}
                data-testid="button-schedule-monitoring"
              >
                <Bell className="w-4 h-4 mr-2" />
                {isTogglingMonitoring ? 'Salvando...' : isMonitoring ? 'Monitorando' : 'Monitorar'}
              </Button>
              {validation?.id && <SendToErpButton validationId={validation.id} />}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Detailed Analysis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* Status Cadastral */}
        <Card>
          <CardContent className="p-6">
            <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center">
              <FileCheck className="w-5 h-5 text-primary mr-2" />
              Status Cadastral
            </h3>
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Situação RF</span>
                <StatusBadge
                  status={supplier?.legalStatus === 'ATIVA' ? 'approved' : 'critical'}
                  size="sm"
                  text={supplier?.legalStatus || 'N/A'}
                />
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Data de Abertura</span>
                <span className="text-sm text-foreground">
                  {formatDate(supplier?.openingDate)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">CNAE Principal</span>
                <span className="text-sm text-foreground">
                  {supplier?.cnaeCode || 'N/A'}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Capital Social</span>
                <span className="text-sm text-foreground">
                  {formatCurrency(supplier?.shareCapital || 0)}
                </span>
              </div>

              {analysis?.cadastralStatus?.simplesNacional && !analysis.cadastralStatus.simplesNacional.unverified && (
                <div className="flex justify-between items-center gap-2 pt-1 border-t border-border/50">
                  <span className="text-sm text-muted-foreground">Simples Nacional</span>
                  <div className="flex items-center gap-2">
                    {analysis.cadastralStatus.simplesNacional.receiptUrl && (
                      <a
                        href={analysis.cadastralStatus.simplesNacional.receiptUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                      >
                        Comprovante
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <StatusBadge
                      status={analysis.cadastralStatus.simplesNacional.optanteSimples ? 'approved' : 'neutral'}
                      size="sm"
                      text={
                        analysis.cadastralStatus.simplesNacional.optanteMei
                          ? 'MEI'
                          : analysis.cadastralStatus.simplesNacional.optanteSimples
                            ? 'OPTANTE'
                            : 'NÃO OPTANTE'
                      }
                    />
                  </div>
                </div>
              )}

              {analysis?.cadastralStatus?.sintegra && (
                <div className="flex justify-between items-center gap-2">
                  <span className="text-sm text-muted-foreground">
                    IE / SINTEGRA {analysis.cadastralStatus.sintegra.uf ? `(${analysis.cadastralStatus.sintegra.uf})` : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    {analysis.cadastralStatus.sintegra.receiptUrl && (
                      <a
                        href={analysis.cadastralStatus.sintegra.receiptUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                      >
                        Comprovante
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <span className="text-xs font-medium text-foreground">
                      {analysis.cadastralStatus.sintegra.status === 'found'
                        ? analysis.cadastralStatus.sintegra.inscricaoEstadual || 'Habilitada'
                        : analysis.cadastralStatus.sintegra.status === 'not_registered'
                          ? 'Sem IE / Não contribuinte'
                          : 'Não verificada'}
                    </span>
                  </div>
                </div>
              )}

              {analysis?.cadastralStatus?.brasilApi?.cepVerification && (
                <div className="flex justify-between items-center gap-2">
                  <span className="text-sm text-muted-foreground">CEP &amp; Localização</span>
                  <div className="flex items-center gap-2">
                    {analysis.cadastralStatus.brasilApi.cepVerification.googleMapsUrl && (
                      <a
                        href={analysis.cadastralStatus.brasilApi.cepVerification.googleMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                      >
                        Ver no Mapa
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <StatusBadge
                      status={analysis.cadastralStatus.brasilApi.cepVerification.addressMatch ? 'approved' : 'attention'}
                      size="sm"
                      text={analysis.cadastralStatus.brasilApi.cepVerification.addressMatch ? 'VALIDADO' : 'DIVERGENTE'}
                    />
                  </div>
                </div>
              )}

              {analysis?.cadastralStatus?.brasilApi?.domainVerification && (
                <div className="flex justify-between items-center gap-2">
                  <span className="text-sm text-muted-foreground">
                    Domínio ({analysis.cadastralStatus.brasilApi.domainVerification.domain})
                  </span>
                  <StatusBadge
                    status={analysis.cadastralStatus.brasilApi.domainVerification.active ? 'approved' : 'attention'}
                    size="sm"
                    text={analysis.cadastralStatus.brasilApi.domainVerification.active ? 'ATIVO (.BR)' : analysis.cadastralStatus.brasilApi.domainVerification.status}
                  />
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Saúde Financeira */}
        <Card>
          <CardContent className="p-6">
            <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center">
              <BarChart3 className="w-5 h-5 text-primary mr-2" />
              Saúde Financeira
            </h3>
            {analysis?.financialHealth ? (
              <div className="space-y-3">
                <FinancialFindings data={analysis.financialHealth} />
                {analysis.financialHealth.pgfnDebtors && (
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-sm text-muted-foreground">Dívida Ativa Federal (PGFN)</span>
                    <div className="flex items-center gap-2">
                      {analysis.financialHealth.pgfnDebtors.receiptUrl && (
                        <a
                          href={analysis.financialHealth.pgfnDebtors.receiptUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                        >
                          Comprovante
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      <StatusBadge
                        status={
                          analysis.financialHealth.pgfnDebtors.unverified
                            ? 'neutral'
                            : analysis.financialHealth.pgfnDebtors.hasDebts
                              ? 'critical'
                              : 'approved'
                        }
                        size="sm"
                        text={
                          analysis.financialHealth.pgfnDebtors.unverified
                            ? 'NÃO VERIFICADA'
                            : analysis.financialHealth.pgfnDebtors.hasDebts
                              ? analysis.financialHealth.pgfnDebtors.totalDebtFormatted || 'CONSTA DÉBITO'
                              : 'NADA CONSTA'
                        }
                      />
                    </div>
                  </div>
                )}
                {analysis.financialHealth.serasaScore && (
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">Score Serasa</span>
                    <span className="text-sm text-foreground">
                      {analysis.financialHealth.serasaScore}/1000
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  ⚡ Análise rápida — saúde financeira não consultada.
                </p>
                <p className="text-xs text-muted-foreground">
                  Utilize a <strong>Validação Completa CNPJ</strong> para consultar protestos, falências e recuperação judicial.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Certidões */}
        <Card>
          <CardContent className="p-6">
            <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center">
              <CheckCircle className="w-5 h-5 text-primary mr-2" />
              Certidões Negativas
            </h3>
            {analysis?.certificates ? (
              <div className="space-y-3">
                {['federal', 'state', 'municipal', 'labor', 'fgts']
                  .filter((certType) => certType !== 'fgts' || Boolean(analysis.certificates?.fgts))
                  .map((certType) => {
                  const cert = analysis.certificates[certType];
                  const isValid = cert?.status === 'valid';
                  const isExpiring = cert?.status === 'expiring';
                  const isUnverified = !cert?.status || cert.status === 'unverified';
                  const label =
                    certType === 'federal'
                      ? 'Federal'
                      : certType === 'state'
                        ? 'Estadual'
                        : certType === 'municipal'
                          ? 'Municipal'
                          : certType === 'fgts'
                            ? 'FGTS / CRF (Caixa)'
                            : 'Trabalhista';

                  return (
                    <div key={certType} className="space-y-1">
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-sm text-muted-foreground capitalize">{label}</span>
                        <div className="flex items-center gap-2">
                          {cert?.receiptUrl && (
                            <a
                              href={cert.receiptUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                            >
                              Ver certidão
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <StatusBadge
                            status={isValid ? 'approved' : isExpiring ? 'attention' : isUnverified ? 'neutral' : 'critical'}
                            size="sm"
                            text={isValid ? 'VÁLIDA' : isExpiring ? 'VENCENDO' : isUnverified ? 'NÃO VERIFICADA' : cert?.status === 'expired' ? 'VENCIDA' : 'COM PENDÊNCIA'}
                          />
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
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  ⚡ Análise rápida — certidões não consultadas.
                </p>
                <p className="text-xs text-muted-foreground">
                  Utilize a <strong>Validação Completa CNPJ</strong> para verificar certidões negativas.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Análise de Risco e Compliance */}
        <Card>
          <CardContent className="p-6">
            <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center">
              <Shield className="w-5 h-5 text-primary mr-2" />
              Análise de Risco e Compliance
            </h3>

            {analysis?.riskAnalysis ? (
              <div className="space-y-4">
                <ComplianceFindings data={analysis.riskAnalysis} />
                <div className="space-y-2">
                  {analysis.riskAnalysis.esg?.ibama && (
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-sm text-muted-foreground">IBAMA (Ambiental / ESG)</span>
                      <div className="flex items-center gap-2">
                        {(analysis.riskAnalysis.esg.ibama.receiptUrl || analysis.riskAnalysis.complianceReceipts?.ibama) && (
                          <a
                            href={analysis.riskAnalysis.esg.ibama.receiptUrl || analysis.riskAnalysis.complianceReceipts?.ibama}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                          >
                            Comprovante
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <StatusBadge
                          status={
                            analysis.riskAnalysis.esg.ibama.status === 'regular'
                              ? 'approved'
                              : analysis.riskAnalysis.esg.ibama.status === 'irregular'
                                ? 'critical'
                                : 'neutral'
                          }
                          size="sm"
                          text={
                            analysis.riskAnalysis.esg.ibama.status === 'regular'
                              ? 'REGULAR'
                              : analysis.riskAnalysis.esg.ibama.status === 'irregular'
                                ? 'IRREGULAR'
                                : analysis.riskAnalysis.esg.ibama.status === 'not_applicable' ||
                                    analysis.riskAnalysis.esg.ibama.status === 'not_registered'
                                  ? 'Sem registro'
                                  : 'NÃO VERIFICADO'
                          }
                        />
                      </div>
                    </div>
                  )}

                  {analysis.financialHealth?.pgfnDebtors && (
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-sm text-muted-foreground">Dívida Ativa Federal (PGFN)</span>
                      <div className="flex items-center gap-2">
                        {analysis.financialHealth.pgfnDebtors.receiptUrl && (
                          <a
                            href={analysis.financialHealth.pgfnDebtors.receiptUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                          >
                            Comprovante
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <StatusBadge
                          status={
                            analysis.financialHealth.pgfnDebtors.unverified
                              ? 'attention'
                              : analysis.financialHealth.pgfnDebtors.hasDebts
                                ? 'critical'
                                : 'approved'
                          }
                          size="sm"
                          text={
                            analysis.financialHealth.pgfnDebtors.unverified
                              ? 'NÃO VERIFICADA'
                              : analysis.financialHealth.pgfnDebtors.hasDebts
                                ? 'CONSTA'
                                : 'NADA CONSTA'
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Risk Factors */}
                {analysis.riskAnalysis.riskFactors && analysis.riskAnalysis.riskFactors.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-sm font-medium text-foreground flex items-center">
                      <AlertTriangle className="w-4 h-4 text-yellow-500 mr-1" />
                      Fatores de Risco Identificados
                    </h4>
                    <div className="space-y-1">
                      {analysis.riskAnalysis.riskFactors.map((risk: any, index: number) => (
                        <div key={index} className="text-xs text-yellow-700 dark:text-yellow-300 bg-yellow-50 dark:bg-yellow-900/20 p-2 rounded">
                          • {typeof risk === 'string' ? risk : risk.description}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Recommendations */}
                {analysis.riskAnalysis.recommendations && analysis.riskAnalysis.recommendations.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-sm font-medium text-foreground">Recomendações</h4>
                    <div className="space-y-1">
                      {analysis.riskAnalysis.recommendations.map((rec: string, index: number) => (
                        <div key={index} className="text-xs text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/20 p-2 rounded">
                          • {rec}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="text-xs text-muted-foreground pt-1 border-t border-border">
                  Fontes: {analysis.riskAnalysis.dataSourcers?.join(', ') || 'Portal da Transparência'}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  ⚡ Análise rápida — verificações governamentais não executadas.
                </p>
                <p className="text-xs text-muted-foreground">
                  Utilize a <strong>Validação Completa CNPJ</strong> para verificar CEIS, CNEP e Lista de Trabalho Escravo.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Estrutura Societária */}
        <Card>
          <CardContent className="p-6">
            <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center">
              <Users className="w-5 h-5 text-primary mr-2" />
              Estrutura Societária
            </h3>
            <div className="space-y-3">
              {partners && partners.length > 0 ? (
                partners.reduce((acc: any[], current: any) => {
                  const existing = acc.find(item => item.name === current.name);
                  if (!existing) {
                    return [...acc, current];
                  }
                  if (current.qualification && existing.qualification) {
                    if (/\d/.test(current.qualification) && !/\d/.test(existing.qualification)) {
                      return acc.map(item => item.name === current.name ? current : item);
                    }
                  }
                  return acc;
                }, []).map((partner: any, index: number) => (
                  <div key={index} className="p-3 bg-muted rounded-lg">
                    <div className="flex justify-between items-start">
                      <div className="flex-1">
                        <p className="font-medium text-foreground">{partner.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {partner.cpfCnpj ? `CPF: ${partner.cpfCnpj.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '***.$2.$3-**')}` : ''}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {partner.qualification || 'Sócio'}
                        </p>
                        {partner.ageRange && (
                          <p className="text-xs text-muted-foreground">
                            Faixa etária: {partner.ageRange}
                          </p>
                        )}
                        {partner.entryDate && (
                          <p className="text-xs text-muted-foreground">
                            Entrada: {formatDate(partner.entryDate)}
                          </p>
                        )}
                      </div>
                      {partner.sharePercentage !== null && partner.sharePercentage !== undefined && partner.sharePercentage > 0 && (
                        <div className="text-right">
                          <span className="text-sm font-medium text-primary">
                            {Number(partner.sharePercentage).toFixed(2)}%
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground text-center py-4">
                  Informações de sócios não disponíveis
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Informações de Mercado (B3) */}
        <Card className="border-primary/20 bg-primary/5">
          <CardContent className="p-6">
            <h3 className="text-lg font-semibold text-foreground mb-4 flex items-center">
              <TrendingUp className="w-5 h-5 text-primary mr-2" />
              Informações de Mercado (B3)
            </h3>
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Ticker</span>
                <span className="text-sm font-bold text-primary">{validation.financialMarketData?.ticker || 'N/D'}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Preço da Ação</span>
                <span className="text-sm font-medium text-foreground">
                  {validation.financialMarketData?.price ? `${validation.financialMarketData.currency || 'BRL'} ${validation.financialMarketData.price.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'N/D'}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">Valuation (Market Cap)</span>
                <span className="text-sm font-medium text-foreground">
                  {validation.financialMarketData?.marketCap ? `${validation.financialMarketData.currency || 'BRL'} ${validation.financialMarketData.marketCap.toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 2 })}` : 'N/D'}
                </span>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-primary/10">
                <span className="text-[10px] text-muted-foreground">
                  Fonte: {validation.financialMarketData?.source || 'B3 / HG Brasil / Brapi'}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  {validation.financialMarketData?.updatedAt ? `Atualizado: ${formatDate(validation.financialMarketData.updatedAt)}` : 'Empresa sem capital aberto'}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* New Validation Button */}
      <div className="text-center">
        <Button
          variant="outline"
          onClick={onNewValidation}
          data-testid="button-new-validation"
        >
          Nova Validação
        </Button>
      </div>
    </div>
  );
}

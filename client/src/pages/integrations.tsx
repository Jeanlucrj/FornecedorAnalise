import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import Navbar from "@/components/layout/navbar";
import Sidebar from "@/components/layout/sidebar";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plug,
  Key,
  Webhook,
  BookOpen,
  Plus,
  Trash2,
  Copy,
  CheckCircle2,
  XCircle,
  Play,
  Code2,
  ExternalLink,
  RefreshCw,
} from "lucide-react";

type ErpProvider = "sap_ariba" | "totvs_protheus" | "sankhya";

const PROVIDER_META: Record<
  ErpProvider,
  {
    label: string;
    subtitle: string;
    defaultAuth: "oauth2" | "basic" | "bearer" | "sankhya_gateway";
    defaultBaseUrl: string;
    defaultPath: string;
    defaultFields: Record<string, string>;
  }
> = {
  sap_ariba: {
    label: "SAP Ariba",
    subtitle: "Supplier Risk API & Managed Gateway (CIG) / Integration Suite",
    defaultAuth: "oauth2",
    defaultBaseUrl: "https://openapi.ariba.com",
    defaultPath: "/api/supplier-risk-category-information/v1/prod/suppliers",
    defaultFields: { score: "FIELD_01", status: "FIELD_02", riskLevel: "FIELD_03" },
  },
  totvs_protheus: {
    label: "TOTVS Protheus",
    subtitle: "REST FWRest / Tabela SA2 (Fornecedores)",
    defaultAuth: "basic",
    defaultBaseUrl: "https://protheus.suaempresa.com.br:8084/rest",
    defaultPath: "/api/crm/v1/customerVendor",
    defaultFields: { score: "A2_XSCORE", status: "A2_XSTATUS", obs: "A2_XOBS" },
  },
  sankhya: {
    label: "Sankhya",
    subtitle: "API Gateway / CRUDServiceProvider (Entidade Parceiro)",
    defaultAuth: "sankhya_gateway",
    defaultBaseUrl: "https://api.sankhya.com.br",
    defaultPath: "/gateway/v1/mge/service.sbr?serviceName=CRUDServiceProvider.saveRecord&outputType=json",
    defaultFields: { score: "AD_SCORE_RISCO", status: "AD_STATUS_RISCO" },
  },
};

export default function IntegrationsPage() {
  const [, setLocation] = useLocation();
  const { isAuthenticated, isLoading } = useAuth();
  const { toast } = useToast();

  // ERP modal state
  const [erpModalOpen, setErpModalOpen] = useState(false);
  const [erpForm, setErpForm] = useState({
    provider: "sap_ariba" as ErpProvider,
    name: "",
    baseUrl: "",
    endpointPath: "",
    authType: "oauth2" as "oauth2" | "basic" | "bearer" | "sankhya_gateway",
    aribaMode: "supplier_risk_api" as "supplier_risk_api" | "cig_managed_gateway",
    cigPayloadFormat: "json" as "json" | "xml",
    realm: "",
    smVendorId: "",
    oauthUrl: "",
    tenantId: "",
    username: "",
    appKey: "",
    scoreField: "",
    statusField: "",
    obsField: "",
    clientId: "",
    clientSecret: "",
    password: "",
    token: "",
    apiKey: "",
    autoSync: true,
    autoBlockCritical: true,
  });

  // Payload preview modal
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState<any>(null);
  const [previewAribaMode, setPreviewAribaMode] = useState<"supplier_risk_api" | "cig_managed_gateway">("supplier_risk_api");
  const [previewCigFormat, setPreviewCigFormat] = useState<"json" | "xml">("json");

  // API Key modal state
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [createdPlainKey, setCreatedPlainKey] = useState<string | null>(null);

  // Webhook modal state
  const [webhookModalOpen, setWebhookModalOpen] = useState(false);
  const [webhookForm, setWebhookForm] = useState({
    name: "",
    url: "",
    payloadFormat: "standard" as "standard" | ErpProvider,
    events: ["validation.completed", "supplier.risk_alert"],
  });
  const [createdWebhookSecret, setCreatedWebhookSecret] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      toast({
        title: "Sessão expirada",
        description: "Faça login para gerenciar integrações.",
        variant: "destructive",
      });
      setLocation("/");
    }
  }, [isLoading, isAuthenticated, toast, setLocation]);

  const { data: erps = [] } = useQuery<any[]>({
    queryKey: ["/api/integrations/erps"],
    enabled: isAuthenticated,
  });

  const { data: erpLogs = [] } = useQuery<any[]>({
    queryKey: ["/api/integrations/erps/logs"],
    enabled: isAuthenticated,
  });

  const { data: apiKeys = [] } = useQuery<any[]>({
    queryKey: ["/api/integrations/api-keys"],
    enabled: isAuthenticated,
  });

  const { data: webhooks = [] } = useQuery<any[]>({
    queryKey: ["/api/integrations/webhooks"],
    enabled: isAuthenticated,
  });

  const { data: webhookDeliveries = [] } = useQuery<any[]>({
    queryKey: ["/api/integrations/webhooks/deliveries"],
    enabled: isAuthenticated,
  });

  const openErpPreset = (provider: ErpProvider) => {
    const meta = PROVIDER_META[provider];
    setErpForm({
      provider,
      name: `${meta.label} Produção`,
      baseUrl: meta.defaultBaseUrl,
      endpointPath: meta.defaultPath,
      authType: meta.defaultAuth,
      aribaMode: "supplier_risk_api",
      cigPayloadFormat: "json",
      realm: provider === "sap_ariba" ? "meu-realm-ariba" : "",
      smVendorId: "",
      oauthUrl: provider === "sap_ariba" ? "https://api.ariba.com/v2/oauth/token" : "",
      tenantId: provider === "totvs_protheus" ? "01,01" : "",
      username: "",
      appKey: "",
      scoreField: meta.defaultFields.score || "",
      statusField: meta.defaultFields.status || "",
      obsField: meta.defaultFields.obs || "",
      clientId: "",
      clientSecret: "",
      password: "",
      token: "",
      apiKey: "",
      autoSync: true,
      autoBlockCritical: true,
    });
    setErpModalOpen(true);
  };

  const createErpMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/integrations/erps", {
        provider: erpForm.provider,
        name: erpForm.name,
        baseUrl: erpForm.baseUrl,
        endpointPath: erpForm.endpointPath,
        authType: erpForm.authType,
        config: {
          realm: erpForm.realm || undefined,
          smVendorId: erpForm.smVendorId || undefined,
          aribaMode: erpForm.provider === "sap_ariba" ? erpForm.aribaMode : undefined,
          cigPayloadFormat:
            erpForm.provider === "sap_ariba" && erpForm.aribaMode === "cig_managed_gateway"
              ? erpForm.cigPayloadFormat
              : undefined,
          oauthUrl: erpForm.oauthUrl || undefined,
          tenantId: erpForm.tenantId || undefined,
          username: erpForm.username || undefined,
          appKey: erpForm.appKey || undefined,
          fieldMapping: {
            score: erpForm.scoreField,
            status: erpForm.statusField,
            ...(erpForm.obsField ? { obs: erpForm.obsField } : {}),
          },
        },
        secrets: {
          clientId: erpForm.clientId || undefined,
          clientSecret: erpForm.clientSecret || undefined,
          password: erpForm.password || undefined,
          token: erpForm.token || undefined,
          apiKey: erpForm.apiKey || undefined,
        },
        autoSync: erpForm.autoSync,
        autoBlockCritical: erpForm.autoBlockCritical,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/integrations/erps"] });
      setErpModalOpen(false);
      toast({ title: "Conector ERP salvo", description: "Credenciais armazenadas com criptografia AES-256." });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao salvar ERP", description: err.message, variant: "destructive" });
    },
  });

  const toggleErpMutation = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Record<string, any> }) => {
      const res = await apiRequest("PATCH", `/api/integrations/erps/${id}`, patch);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/integrations/erps"] });
    },
  });

  const deleteErpMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/integrations/erps/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/integrations/erps"] });
      toast({ title: "Integração removida" });
    },
  });

  const testErpMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/integrations/erps/${id}/test`);
      return res.json();
    },
    onSuccess: (data) => {
      toast({
        title: data.ok ? "Conexão OK" : "Falha na conexão",
        description: `${data.message} (${data.latencyMs}ms)`,
        variant: data.ok ? "default" : "destructive",
      });
    },
  });

  const openPayloadPreview = async (
    provider: string,
    aribaMode?: "supplier_risk_api" | "cig_managed_gateway",
    cigFormat?: "json" | "xml"
  ) => {
    try {
      const mode = aribaMode || "supplier_risk_api";
      const fmt = cigFormat || "json";
      setPreviewAribaMode(mode);
      setPreviewCigFormat(fmt);
      const params = new URLSearchParams({ provider });
      if (provider === "sap_ariba") {
        params.set("aribaMode", mode);
        if (mode === "cig_managed_gateway") {
          params.set("cigPayloadFormat", fmt);
        }
      }
      const res = await fetch(`/api/integrations/payload-preview?${params.toString()}`, {
        credentials: "include",
      });
      const data = await res.json();
      setPreviewData(data);
      setPreviewOpen(true);
    } catch {
      toast({ title: "Erro ao carregar preview", variant: "destructive" });
    }
  };

  const createKeyMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/integrations/api-keys", { name: newKeyName });
      return res.json();
    },
    onSuccess: (data) => {
      setCreatedPlainKey(data.apiKey);
      setNewKeyName("");
      queryClient.invalidateQueries({ queryKey: ["/api/integrations/api-keys"] });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao gerar API Key", description: err.message, variant: "destructive" });
    },
  });

  const deleteKeyMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/integrations/api-keys/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/integrations/api-keys"] });
      toast({ title: "API Key revogada" });
    },
  });

  const createWebhookMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/integrations/webhooks", webhookForm);
      return res.json();
    },
    onSuccess: (data) => {
      setCreatedWebhookSecret(data.signingSecret);
      setWebhookForm({
        name: "",
        url: "",
        payloadFormat: "standard",
        events: ["validation.completed", "supplier.risk_alert"],
      });
      queryClient.invalidateQueries({ queryKey: ["/api/integrations/webhooks"] });
    },
    onError: (err: any) => {
      toast({ title: "Erro ao criar webhook", description: err.message, variant: "destructive" });
    },
  });

  const testWebhookMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/integrations/webhooks/${id}/test`);
      return res.json();
    },
    onSuccess: (delivery) => {
      queryClient.invalidateQueries({ queryKey: ["/api/integrations/webhooks/deliveries"] });
      toast({
        title: delivery.status === "success" ? "Webhook entregue!" : "Falha na entrega",
        description: `HTTP ${delivery.httpStatus || "ERR"} (${delivery.durationMs}ms)`,
        variant: delivery.status === "success" ? "default" : "destructive",
      });
    },
  });

  const deleteWebhookMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/integrations/webhooks/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/integrations/webhooks"] });
      toast({ title: "Webhook excluído" });
    },
  });

  const copyText = (text: string, label = "Copiado") => {
    navigator.clipboard.writeText(text);
    toast({ title: label });
  };

  if (isLoading || !isAuthenticated) return null;

  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:5000";

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="flex pt-16">
        <Sidebar />
        <main className="flex-1 lg:ml-64 transition-all duration-300">
          <div className="p-6 max-w-6xl mx-auto space-y-6">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h1 className="text-3xl font-bold text-foreground flex items-center gap-2">
                  <Plug className="w-7 h-7 text-primary" />
                  Integrações & API ERP
                </h1>
                <p className="text-muted-foreground mt-1">
                  Conecte análises de fornecedores diretamente ao <strong>SAP Ariba</strong>,{" "}
                  <strong>TOTVS Protheus</strong>, <strong>Sankhya</strong> ou qualquer middleware REST.
                </p>
              </div>
              <Button variant="outline" onClick={() => window.open("/api/v1/docs", "_blank")}>
                <ExternalLink className="w-4 h-4 mr-2" />
                Abrir Documentação API v1
              </Button>
            </div>

            <Tabs defaultValue="erps" className="space-y-6">
              <TabsList className="grid w-full grid-cols-2 lg:grid-cols-4">
                <TabsTrigger value="erps" className="gap-2">
                  <Plug className="w-4 h-4" /> Conectores ERP
                </TabsTrigger>
                <TabsTrigger value="apikeys" className="gap-2">
                  <Key className="w-4 h-4" /> API Keys (v1)
                </TabsTrigger>
                <TabsTrigger value="webhooks" className="gap-2">
                  <Webhook className="w-4 h-4" /> Webhooks
                </TabsTrigger>
                <TabsTrigger value="docs" className="gap-2">
                  <BookOpen className="w-4 h-4" /> Exemplos ERP
                </TabsTrigger>
              </TabsList>

              {/* TAB 1: CONECTORES ERP */}
              <TabsContent value="erps" className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {(Object.keys(PROVIDER_META) as ErpProvider[]).map((provider) => {
                    const meta = PROVIDER_META[provider];
                    return (
                      <Card key={provider} className="border-border">
                        <CardHeader className="pb-3">
                          <CardTitle className="text-lg">{meta.label}</CardTitle>
                          <CardDescription>{meta.subtitle}</CardDescription>
                        </CardHeader>
                        <CardContent className="flex gap-2">
                          <Button className="flex-1" onClick={() => openErpPreset(provider)}>
                            <Plus className="w-4 h-4 mr-2" />
                            Conectar
                          </Button>
                          <Button variant="outline" onClick={() => openPayloadPreview(provider)}>
                            <Code2 className="w-4 h-4" />
                          </Button>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle>ERPs Configurados ({erps.length})</CardTitle>
                    <CardDescription>
                      Ative o envio automático após cada análise ou envie manualmente pelo botão "Enviar para ERP".
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {erps.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-6">
                        Nenhum conector ERP configurado ainda. Clique em "Conectar" em um dos cards acima.
                      </p>
                    ) : (
                      erps.map((erp) => (
                        <div
                          key={erp.id}
                          className="p-4 border border-border rounded-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold">{erp.name}</span>
                              <Badge variant="secondary">
                                {PROVIDER_META[erp.provider as ErpProvider]?.label || erp.provider}
                              </Badge>
                              {erp.provider === "sap_ariba" && (
                                <Badge variant="outline">
                                  {erp.config?.aribaMode === "cig_managed_gateway"
                                    ? `Managed Gateway CIG (${(erp.config?.cigPayloadFormat || "json").toUpperCase()})`
                                    : "Supplier Risk API (PATCH)"}
                                </Badge>
                              )}
                              <Badge variant={erp.isActive ? "default" : "outline"}>
                                {erp.isActive ? "Ativo" : "Pausado"}
                              </Badge>
                              {erp.lastStatus && (
                                <Badge variant={erp.lastStatus === "success" ? "default" : "destructive"}>
                                  Último envio: {erp.lastStatus}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground break-all">
                              {erp.baseUrl}
                              {erp.endpointPath || ""}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-4">
                            <div className="flex items-center gap-2">
                              <Switch
                                checked={!!erp.autoSync}
                                onCheckedChange={(val) =>
                                  toggleErpMutation.mutate({ id: erp.id, patch: { autoSync: val } })
                                }
                              />
                              <span className="text-xs">Auto-Sync</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Switch
                                checked={!!erp.autoBlockCritical}
                                onCheckedChange={(val) =>
                                  toggleErpMutation.mutate({
                                    id: erp.id,
                                    patch: { autoBlockCritical: val },
                                  })
                                }
                              />
                              <span className="text-xs">Bloquear Crítico</span>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => testErpMutation.mutate(erp.id)}
                              disabled={testErpMutation.isPending}
                            >
                              <Play className="w-3.5 h-3.5 mr-1" /> Testar
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                openPayloadPreview(
                                  erp.provider,
                                  erp.config?.aribaMode,
                                  erp.config?.cigPayloadFormat
                                )
                              }
                            >
                              <Code2 className="w-3.5 h-3.5 mr-1" /> Payload
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => deleteErpMutation.mutate(erp.id)}
                            >
                              <Trash2 className="w-4 h-4 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between">
                      <span>Histórico de Envios para ERPs</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          queryClient.invalidateQueries({ queryKey: ["/api/integrations/erps/logs"] })
                        }
                      >
                        <RefreshCw className="w-4 h-4" />
                      </Button>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {erpLogs.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-4">
                        Nenhuma sincronização realizada ainda.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {erpLogs.slice(0, 10).map((log) => (
                          <div
                            key={log.id}
                            className="p-3 bg-muted/50 rounded-md flex items-center justify-between text-xs"
                          >
                            <div className="flex items-center gap-2">
                              {log.status === "success" ? (
                                <CheckCircle2 className="w-4 h-4 text-green-500" />
                              ) : (
                                <XCircle className="w-4 h-4 text-destructive" />
                              )}
                              <span className="font-medium">
                                {PROVIDER_META[log.provider as ErpProvider]?.label || log.provider}
                              </span>
                              <span className="text-muted-foreground">
                                HTTP {log.httpStatus || "ERR"} • {log.durationMs}ms
                              </span>
                              {log.errorMessage && (
                                <span className="text-destructive">{log.errorMessage}</span>
                              )}
                            </div>
                            <span className="text-muted-foreground">
                              {new Date(log.createdAt).toLocaleString("pt-BR")}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* TAB 2: API KEYS */}
              <TabsContent value="apikeys" className="space-y-6">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between">
                    <div>
                      <CardTitle>Chaves de API Pública (/api/v1/*)</CardTitle>
                      <CardDescription>
                        Use no SAP CPI, ADVPL (TOTVS Protheus), Sankhya ou scripts para consultar CNPJs diretamente.
                      </CardDescription>
                    </div>
                    <Button
                      onClick={() => {
                        setCreatedPlainKey(null);
                        setKeyModalOpen(true);
                      }}
                    >
                      <Plus className="w-4 h-4 mr-2" /> Gerar API Key
                    </Button>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {apiKeys.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-6">
                        Nenhuma chave de API gerada ainda.
                      </p>
                    ) : (
                      apiKeys.map((k) => (
                        <div
                          key={k.id}
                          className="p-4 border border-border rounded-lg flex items-center justify-between"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-medium">{k.name}</span>
                              <code className="text-xs bg-muted px-2 py-0.5 rounded">
                                {k.keyPrefix}...
                              </code>
                            </div>
                            <p className="text-xs text-muted-foreground mt-1">
                              Criada em {new Date(k.createdAt).toLocaleDateString("pt-BR")} •{" "}
                              {k.lastUsedAt
                                ? `Último uso: ${new Date(k.lastUsedAt).toLocaleString("pt-BR")}`
                                : "Nunca utilizada"}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => deleteKeyMutation.mutate(k.id)}
                          >
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* TAB 3: WEBHOOKS */}
              <TabsContent value="webhooks" className="space-y-6">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between">
                    <div>
                      <CardTitle>Webhooks de Saída (Assinados HMAC-SHA256)</CardTitle>
                      <CardDescription>
                        Receba notificações automáticas sempre que uma análise terminar ou um risco crítico surgir.
                      </CardDescription>
                    </div>
                    <Button
                      onClick={() => {
                        setCreatedWebhookSecret(null);
                        setWebhookModalOpen(true);
                      }}
                    >
                      <Plus className="w-4 h-4 mr-2" /> Novo Webhook
                    </Button>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {webhooks.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-6">
                        Nenhum webhook cadastrado ainda.
                      </p>
                    ) : (
                      webhooks.map((wh) => (
                        <div
                          key={wh.id}
                          className="p-4 border border-border rounded-lg flex flex-col md:flex-row md:items-center md:justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-medium">{wh.name}</span>
                              <Badge variant="secondary">{wh.payloadFormat}</Badge>
                            </div>
                            <p className="text-xs text-muted-foreground break-all mt-1">{wh.url}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => testWebhookMutation.mutate(wh.id)}
                              disabled={testWebhookMutation.isPending}
                            >
                              <Play className="w-3.5 h-3.5 mr-1" /> Testar envio
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => deleteWebhookMutation.mutate(wh.id)}
                            >
                              <Trash2 className="w-4 h-4 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Entregas Recentes de Webhooks</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {webhookDeliveries.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-4">
                        Nenhuma entrega registrada.
                      </p>
                    ) : (
                      webhookDeliveries.slice(0, 10).map((d) => (
                        <div
                          key={d.id}
                          className="p-3 bg-muted/50 rounded-md flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center gap-2">
                            {d.status === "success" ? (
                              <CheckCircle2 className="w-4 h-4 text-green-500" />
                            ) : (
                              <XCircle className="w-4 h-4 text-destructive" />
                            )}
                            <span className="font-medium">{d.event}</span>
                            <span className="text-muted-foreground">
                              HTTP {d.httpStatus || "ERR"} • {d.durationMs}ms
                            </span>
                          </div>
                          <span className="text-muted-foreground">
                            {new Date(d.createdAt).toLocaleString("pt-BR")}
                          </span>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* TAB 4: DOCS & EXEMPLOS */}
              <TabsContent value="docs" className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Endpoints & Exemplos Prontos</CardTitle>
                    <CardDescription>
                      Especificação OpenAPI 3.1 disponível em <code>{origin}/api/v1/openapi.json</code>
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <Label>TOTVS Protheus (layout SA2 via API v1)</Label>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            copyText(
                              `curl -X POST "${origin}/api/v1/validate" -H "Authorization: Bearer ff_live_SUA_CHAVE" -H "Content-Type: application/json" -d '{"cnpj":"33000167000101","analysisType":"complete","format":"totvs_protheus"}'`
                            )
                          }
                        >
                          <Copy className="w-3.5 h-3.5 mr-1" /> Copiar cURL
                        </Button>
                      </div>
                      <pre className="p-3 bg-muted rounded-md text-xs overflow-x-auto">
{`POST ${origin}/api/v1/validate
Authorization: Bearer ff_live_SUA_CHAVE
Content-Type: application/json

{"cnpj": "33000167000101", "analysisType": "complete", "format": "totvs_protheus"}`}
                      </pre>
                    </div>

                    <div>
                      <Label>SAP Ariba / SAP CPI (Supplier Risk & SLP)</Label>
                      <pre className="p-3 bg-muted rounded-md text-xs overflow-x-auto mt-1">
{`GET ${origin}/api/v1/suppliers/33000167000101?format=sap_ariba
Authorization: Bearer ff_live_SUA_CHAVE`}
                      </pre>
                    </div>

                    <div>
                      <Label>Sankhya (CRUDServiceProvider.saveRecord - Entidade Parceiro)</Label>
                      <pre className="p-3 bg-muted rounded-md text-xs overflow-x-auto mt-1">
{`GET ${origin}/api/v1/suppliers/33000167000101?format=sankhya
Authorization: Bearer ff_live_SUA_CHAVE`}
                      </pre>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </div>
        </main>
      </div>

      {/* Modal: Configurar ERP */}
      <Dialog open={erpModalOpen} onOpenChange={setErpModalOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Configurar {PROVIDER_META[erpForm.provider].label}
            </DialogTitle>
            <DialogDescription>
              As credenciais são armazenadas criptografadas (AES-256-GCM) e nunca são exibidas novamente.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Nome da Conexão</Label>
                <Input
                  value={erpForm.name}
                  onChange={(e) => setErpForm({ ...erpForm, name: e.target.value })}
                />
              </div>
              <div>
                <Label>Autenticação</Label>
                <Select
                  value={erpForm.authType}
                  onValueChange={(v: any) => setErpForm({ ...erpForm, authType: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="oauth2">OAuth2 (SAP Ariba / CPI)</SelectItem>
                    <SelectItem value="basic">Basic Auth (Protheus REST)</SelectItem>
                    <SelectItem value="bearer">Bearer Token</SelectItem>
                    <SelectItem value="sankhya_gateway">Sankhya API Gateway</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <Label>Base URL</Label>
              <Input
                value={erpForm.baseUrl}
                onChange={(e) => setErpForm({ ...erpForm, baseUrl: e.target.value })}
                placeholder="https://..."
              />
            </div>

            <div>
              <Label>Endpoint Path</Label>
              <Input
                value={erpForm.endpointPath}
                onChange={(e) => setErpForm({ ...erpForm, endpointPath: e.target.value })}
                placeholder="/api/..."
              />
            </div>

            {erpForm.provider === "sap_ariba" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <Label>Modo de Integração SAP Ariba</Label>
                    <Select
                      value={erpForm.aribaMode}
                      onValueChange={(v: "supplier_risk_api" | "cig_managed_gateway") =>
                        setErpForm({
                          ...erpForm,
                          aribaMode: v,
                          endpointPath:
                            v === "supplier_risk_api"
                              ? "/api/supplier-risk-category-information/v1/prod/suppliers"
                              : "/cig/bp/replicate",
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="supplier_risk_api">
                          Supplier Risk API oficial (PATCH ?realm= — Perfil 360°)
                        </SelectItem>
                        <SelectItem value="cig_managed_gateway">
                          Managed Gateway (CIG) / Integration Suite (POST)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {erpForm.aribaMode === "cig_managed_gateway" && (
                    <div>
                      <Label>Formato CIG</Label>
                      <Select
                        value={erpForm.cigPayloadFormat}
                        onValueChange={(v: "json" | "xml") =>
                          setErpForm({ ...erpForm, cigPayloadFormat: v })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="json">JSON (Integration Suite / iFlow)</SelectItem>
                          <SelectItem value="xml">XML (BusinessPartnerSUITEBulkReplicateRequest)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Ariba Realm</Label>
                    <Input
                      value={erpForm.realm}
                      onChange={(e) => setErpForm({ ...erpForm, realm: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>SM Vendor ID (opcional)</Label>
                    <Input
                      placeholder="Ex: S12345678 (usa CNPJ se vazio)"
                      value={erpForm.smVendorId}
                      onChange={(e) => setErpForm({ ...erpForm, smVendorId: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>OAuth2 Token URL</Label>
                    <Input
                      value={erpForm.oauthUrl}
                      onChange={(e) => setErpForm({ ...erpForm, oauthUrl: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>API Key (Ariba Developer Portal)</Label>
                    <Input
                      type="password"
                      placeholder="Obrigatória na Supplier Risk API"
                      value={erpForm.apiKey}
                      onChange={(e) => setErpForm({ ...erpForm, apiKey: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Client ID</Label>
                    <Input
                      value={erpForm.clientId}
                      onChange={(e) => setErpForm({ ...erpForm, clientId: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Client Secret</Label>
                    <Input
                      type="password"
                      value={erpForm.clientSecret}
                      onChange={(e) => setErpForm({ ...erpForm, clientSecret: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            )}

            {erpForm.provider === "totvs_protheus" && (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <Label>TenantId (Grupo,Filial)</Label>
                  <Input
                    value={erpForm.tenantId}
                    onChange={(e) => setErpForm({ ...erpForm, tenantId: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Usuário Protheus</Label>
                  <Input
                    value={erpForm.username}
                    onChange={(e) => setErpForm({ ...erpForm, username: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Senha</Label>
                  <Input
                    type="password"
                    value={erpForm.password}
                    onChange={(e) => setErpForm({ ...erpForm, password: e.target.value })}
                  />
                </div>
              </div>
            )}

            {erpForm.provider === "sankhya" && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>AppKey</Label>
                  <Input
                    value={erpForm.appKey}
                    onChange={(e) => setErpForm({ ...erpForm, appKey: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Token de Integração</Label>
                  <Input
                    type="password"
                    value={erpForm.token}
                    onChange={(e) => setErpForm({ ...erpForm, token: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Usuário</Label>
                  <Input
                    value={erpForm.username}
                    onChange={(e) => setErpForm({ ...erpForm, username: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Senha</Label>
                  <Input
                    type="password"
                    value={erpForm.password}
                    onChange={(e) => setErpForm({ ...erpForm, password: e.target.value })}
                  />
                </div>
              </div>
            )}

            {erpForm.authType === "bearer" && (
              <div>
                <Label>Bearer Token</Label>
                <Input
                  type="password"
                  value={erpForm.token}
                  onChange={(e) => setErpForm({ ...erpForm, token: e.target.value })}
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Campo de Score no ERP</Label>
                <Input
                  value={erpForm.scoreField}
                  onChange={(e) => setErpForm({ ...erpForm, scoreField: e.target.value })}
                />
              </div>
              <div>
                <Label>Campo de Status no ERP</Label>
                <Input
                  value={erpForm.statusField}
                  onChange={(e) => setErpForm({ ...erpForm, statusField: e.target.value })}
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-2">
                <Switch
                  checked={erpForm.autoSync}
                  onCheckedChange={(v) => setErpForm({ ...erpForm, autoSync: v })}
                />
                <Label>Enviar automaticamente após validação</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={erpForm.autoBlockCritical}
                  onCheckedChange={(v) => setErpForm({ ...erpForm, autoBlockCritical: v })}
                />
                <Label>Bloquear score &lt; 50</Label>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setErpModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={() => createErpMutation.mutate()} disabled={createErpMutation.isPending}>
              Salvar Conector
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Gerar API Key */}
      <Dialog open={keyModalOpen} onOpenChange={setKeyModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gerar Nova API Key</DialogTitle>
            <DialogDescription>
              Copie a chave agora — por segurança ela não será exibida novamente.
            </DialogDescription>
          </DialogHeader>

          {createdPlainKey ? (
            <div className="space-y-3">
              <div className="p-3 bg-muted rounded-md flex items-center justify-between gap-2">
                <code className="text-xs break-all">{createdPlainKey}</code>
                <Button size="sm" variant="outline" onClick={() => copyText(createdPlainKey, "API Key copiada")}>
                  <Copy className="w-4 h-4" />
                </Button>
              </div>
              <Button className="w-full" onClick={() => setKeyModalOpen(false)}>
                Concluir
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <Label>Nome da Integração / ERP</Label>
                <Input
                  placeholder="Ex: TOTVS Protheus Produção"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                />
              </div>
              <DialogFooter>
                <Button
                  onClick={() => createKeyMutation.mutate()}
                  disabled={newKeyName.trim().length < 2 || createKeyMutation.isPending}
                >
                  Gerar Chave
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal: Criar Webhook */}
      <Dialog open={webhookModalOpen} onOpenChange={setWebhookModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo Webhook de Saída</DialogTitle>
            <DialogDescription>
              Enviaremos um POST JSON assinado com HMAC-SHA256 para o endpoint informado.
            </DialogDescription>
          </DialogHeader>

          {createdWebhookSecret ? (
            <div className="space-y-3">
              <Label>Signing Secret (guarde para validar X-FornecedorFlow-Signature)</Label>
              <div className="p-3 bg-muted rounded-md flex items-center justify-between gap-2">
                <code className="text-xs break-all">{createdWebhookSecret}</code>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => copyText(createdWebhookSecret, "Secret copiado")}
                >
                  <Copy className="w-4 h-4" />
                </Button>
              </div>
              <Button className="w-full" onClick={() => setWebhookModalOpen(false)}>
                Concluir
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <Label>Nome</Label>
                <Input
                  placeholder="Ex: SAP CPI Webhook"
                  value={webhookForm.name}
                  onChange={(e) => setWebhookForm({ ...webhookForm, name: e.target.value })}
                />
              </div>
              <div>
                <Label>URL de Destino</Label>
                <Input
                  placeholder="https://..."
                  value={webhookForm.url}
                  onChange={(e) => setWebhookForm({ ...webhookForm, url: e.target.value })}
                />
              </div>
              <div>
                <Label>Formato do Payload</Label>
                <Select
                  value={webhookForm.payloadFormat}
                  onValueChange={(v: any) => setWebhookForm({ ...webhookForm, payloadFormat: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="standard">Padrão FornecedorFlow (JSON Canônico)</SelectItem>
                    <SelectItem value="sap_ariba">SAP Ariba (Supplier Risk / SLP)</SelectItem>
                    <SelectItem value="totvs_protheus">TOTVS Protheus (SA2)</SelectItem>
                    <SelectItem value="sankhya">Sankhya (CRUDServiceProvider)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <DialogFooter>
                <Button
                  onClick={() => createWebhookMutation.mutate()}
                  disabled={!webhookForm.name || !webhookForm.url || createWebhookMutation.isPending}
                >
                  Criar Webhook
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal: Preview Payload */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Payload — {PROVIDER_META[previewData?.provider as ErpProvider]?.label || previewData?.provider}
            </DialogTitle>
            <DialogDescription>
              {previewData?.usingSample
                ? "Dados de exemplo (realize uma validação para visualizar com seus dados reais)."
                : "Gerado com base na sua validação mais recente."}
            </DialogDescription>
          </DialogHeader>

          {previewData?.provider === "sap_ariba" && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={previewAribaMode === "supplier_risk_api" ? "default" : "outline"}
                onClick={() => openPayloadPreview("sap_ariba", "supplier_risk_api", "json")}
              >
                Supplier Risk API (JSON)
              </Button>
              <Button
                size="sm"
                variant={
                  previewAribaMode === "cig_managed_gateway" && previewCigFormat === "json"
                    ? "default"
                    : "outline"
                }
                onClick={() => openPayloadPreview("sap_ariba", "cig_managed_gateway", "json")}
              >
                CIG / Managed Gateway (JSON)
              </Button>
              <Button
                size="sm"
                variant={
                  previewAribaMode === "cig_managed_gateway" && previewCigFormat === "xml"
                    ? "default"
                    : "outline"
                }
                onClick={() => openPayloadPreview("sap_ariba", "cig_managed_gateway", "xml")}
              >
                CIG / Managed Gateway (XML)
              </Button>
            </div>
          )}

          <pre className="p-4 bg-muted rounded-md text-xs overflow-x-auto whitespace-pre-wrap">
            {typeof previewData?.payload?.xml === "string"
              ? previewData.payload.xml
              : JSON.stringify(previewData?.payload || {}, null, 2)}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}

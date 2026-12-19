import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Users,
  TrendingUp,
  Activity,
  DollarSign,
  Shield,
  LogOut,
  BarChart3,
  Clock,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Copy,
  Check,
  XCircle,
  UserCheck,
  Phone,
  Trash2,
  Globe,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandLogo } from "@/components/ui/brand-logo";
import { PLANS } from "@shared/plans";

const VALIDATION_STATUS_LABELS: Record<string, string> = {
  approved: "Aprovado",
  attention: "Atenção",
  rejected: "Reprovado",
  critical: "Crítico",
  inconclusive: "Inconclusivo",
};

const ACTION_LABELS: Record<string, string> = {
  validation_success: "Validação concluída",
  validation_error: "Erro na validação",
  api_v1_validate: "Validação via API ERP (v1)",
  admin_login: "Login no painel ADM",
  admin_logout: "Logout do painel ADM",
  view_stats: "Visualização de estatísticas",
  view_users: "Consulta de usuários",
  view_pending_users: "Consulta da fila de aprovação",
  view_user_details: "Detalhes de usuário",
  view_revenue_analytics: "Visualização de receita",
  view_services_analytics: "Serviços mais utilizados",
  view_usage_analytics: "Análise de uso",
  approve_user: "Usuário aprovado (senha provisória)",
  reject_user: "Cadastro rejeitado",
  generate_provisional_password: "Nova senha provisória gerada",
  delete_user: "Conta de usuário excluída",
  register_user: "Solicitação de cadastro",
  register_blocked_ip: "Cadastro gratuito bloqueado (IP duplicado)",
  register_blocked_alias: "Cadastro bloqueado (alias de e-mail duplicado)",
  update_user_plan: "Plano alterado pelo ADM",
  reset_user_api_usage: "Reset de consultas do usuário",
  plan_upgrade_pix: "Upgrade de plano (PIX)",
  plan_upgrade_card: "Upgrade de plano (Cartão)",
  login: "Login de usuário",
};

const RESOURCE_LABELS: Record<string, string> = {
  users: "Usuários",
  user: "Usuário",
  stats: "Estatísticas",
  admin: "Administrador",
  validation: "Validação",
  analytics: "Análises",
  payment: "Pagamento",
};

const PLAN_LABELS: Record<string, string> = {
  free: "Gratuito",
  basic: "Básico",
  professional: "Profissional",
  pro: "Profissional",
  enterprise: "Empresarial",
  pending: "Pendente",
};

function formatValidationStatus(status: string): string {
  return VALIDATION_STATUS_LABELS[status] || status;
}

function formatActionLabel(action: string): string {
  return ACTION_LABELS[action] || action.replace(/_/g, " ");
}

function formatResourceLabel(resource: string): string {
  return RESOURCE_LABELS[resource] || resource.replace(/_/g, " ");
}

function formatPlanLabel(plan: string): string {
  return PLAN_LABELS[plan] || PLANS[plan as keyof typeof PLANS]?.name || plan;
}

interface PlatformStats {
  totalUsers: number;
  usersByPlan: Record<string, number>;
  totalValidations: number;
  validationsByStatus: Record<string, number>;
  totalApiUsage: number;
  totalSuppliers: number;
  activeAlerts: number;
  newUsers: number;
  recentValidations: number;
}

interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  plan: string;
  requestedPlan?: string | null;
  approvalStatus?: string | null;
  mustChangePassword?: boolean | null;
  registrationIp?: string | null;
  sameIpCount?: number;
  apiUsage: number;
  apiLimit: number;
  createdAt: string;
  lastLoginAt: string | null;
}

interface ProvisionalModalData {
  user: User;
  provisionalPassword: string;
  isReset: boolean;
}

interface ActivityLog {
  id: string;
  action: string;
  resource: string | null;
  resourceId: string | null;
  details: any;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  userId: string | null;
  adminId: string | null;
}

interface ServiceUsage {
  action: string;
  count: number;
}

export default function AdminDashboard() {
  const [, setLocation] = useLocation();
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedPlanByUser, setSelectedPlanByUser] = useState<Record<string, string>>({});
  const [provisionalModal, setProvisionalModal] = useState<ProvisionalModalData | null>(null);
  const [deleteTargetUser, setDeleteTargetUser] = useState<User | null>(null);
  const [copiedField, setCopiedField] = useState<"password" | "message" | null>(null);

  // Check admin authentication
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const response = await fetch("/api/admin/auth/check", {
          credentials: "include",
        });
        const data = await response.json();

        if (data.authenticated) {
          setIsAuthenticated(true);
        } else {
          setIsAuthenticated(false);
          setLocation("/admin/login");
        }
      } catch (error) {
        setIsAuthenticated(false);
        setLocation("/admin/login");
      }
    };

    checkAuth();
  }, [setLocation]);

  // Fetch platform stats
  const { data: stats, isLoading: loadingStats, error: statsError } = useQuery<PlatformStats>({
    queryKey: ["/api/admin/stats"],
    enabled: isAuthenticated === true,
  });

  const [offset, setOffset] = useState(0);
  const pageSize = 50;
  // Fetch users
  const { data: usersData, isLoading: loadingUsers, error: usersError } = useQuery<{ users: User[]; total: number }>({
    queryKey: ["/api/admin/users", { offset, limit: pageSize }],
    staleTime: 0,
    refetchOnWindowFocus: true,
    enabled: isAuthenticated === true,
  });

  // Fetch pending approval queue
  const { data: pendingData, isLoading: loadingPending, error: pendingError } = useQuery<{ users: User[]; total: number }>({
    queryKey: ["/api/admin/users/pending"],
    staleTime: 0,
    refetchOnWindowFocus: true,
    enabled: isAuthenticated === true,
  });

  const invalidateAdminUsers = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/admin/users/pending"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
  };

  const approveMutation = useMutation({
    mutationFn: async ({ userId, plan }: { userId: string; plan: string }) => {
      const response = await fetch(`/api/admin/users/${userId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ plan }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Erro ao aprovar usuário");
      return data as { user: User; provisionalPassword: string };
    },
    onSuccess: (data) => {
      invalidateAdminUsers();
      setProvisionalModal({
        user: data.user,
        provisionalPassword: data.provisionalPassword,
        isReset: false,
      });
      toast({
        title: "Usuário aprovado!",
        description: `Senha provisória gerada para ${data.user.email}. Copie e envie ao usuário.`,
      });
    },
    onError: (err: any) => {
      toast({
        title: "Erro ao aprovar usuário",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await fetch(`/api/admin/users/${userId}/reject`, {
        method: "POST",
        credentials: "include",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Erro ao rejeitar usuário");
      return data;
    },
    onSuccess: () => {
      invalidateAdminUsers();
      toast({
        title: "Solicitação rejeitada",
        description: "O usuário foi removido da fila pendente.",
      });
    },
    onError: (err: any) => {
      toast({
        title: "Erro ao rejeitar usuário",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await fetch(`/api/admin/users/${userId}/reset-password`, {
        method: "POST",
        credentials: "include",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Erro ao gerar nova senha provisória");
      return data as { user: User; provisionalPassword: string };
    },
    onSuccess: (data) => {
      invalidateAdminUsers();
      setProvisionalModal({
        user: data.user,
        provisionalPassword: data.provisionalPassword,
        isReset: true,
      });
      toast({
        title: "Nova senha provisória gerada!",
        description: `Copie a senha para enviar para ${data.user.email}.`,
      });
    },
    onError: (err: any) => {
      toast({
        title: "Erro ao gerar senha provisória",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const deleteUserMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await fetch(`/api/admin/users/${userId}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Erro ao excluir conta do usuário");
      return data as { message: string; user: User };
    },
    onSuccess: (data) => {
      setDeleteTargetUser(null);
      if (offset > 0 && (usersData?.users.length ?? 0) <= 1) {
        setOffset(Math.max(0, offset - pageSize));
      }
      invalidateAdminUsers();
      queryClient.invalidateQueries({ queryKey: ["/api/admin/logs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/analytics/revenue"] });
      toast({
        title: "Conta excluída",
        description: `A conta de ${data.user.email} foi excluída permanentemente.`,
      });
    },
    onError: (err: any) => {
      toast({
        title: "Erro ao excluir conta",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const copyToClipboard = async (text: string, field: "password" | "message") => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setCopiedField(null);
      toast({ variant: "destructive", title: "Não foi possível copiar", description: "Selecione a senha e copie manualmente." });
      return;
    }
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
    toast({
      title: field === "password" ? "Senha copiada!" : "Mensagem copiada!",
      description: "Pronto para colar no WhatsApp ou e-mail do cliente.",
    });
  };

  // Fetch activity logs
  const { data: logsData, isLoading: loadingLogs, error: logsError } = useQuery<{ logs: ActivityLog[]; total: number }>({
    queryKey: ["/api/admin/logs", { limit: 50 }],
    enabled: isAuthenticated === true,
  });

  // Fetch most used services
  const { data: services } = useQuery<ServiceUsage[]>({
    queryKey: ["/api/admin/analytics/services"],
    enabled: isAuthenticated === true,
  });

  // Fetch revenue metrics
  const { data: revenue, error: revenueError } = useQuery<{
    revenueByPlan: Array<{ plan: string; users: number; revenue: number }>;
    totalRevenue: number;
    mrr: number;
  }>({
    queryKey: ["/api/admin/analytics/revenue"],
    enabled: isAuthenticated === true,
  });

  const queryError = statsError || usersError || logsError || revenueError;

  const handleLogout = async () => {
    try {
      await fetch("/api/admin/logout", {
        method: "POST",
        credentials: "include",
      });

      toast({
        title: "Logout realizado",
        description: "Você saiu do painel administrativo",
      });

      setLocation("/admin/login");
    } catch (error) {
      toast({
        title: "Erro ao fazer logout",
        variant: "destructive",
      });
    }
  };

  if (isAuthenticated === null) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (isAuthenticated === false) {
    return null;
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
      {/* Header */}
      <header className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <BrandLogo size="md" showText={false} />
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                  Painel Administrativo
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  e-Supplier - Gerenciamento do Sistema
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <Button onClick={handleLogout} variant="outline">
                <LogOut className="mr-2 h-4 w-4" />
                Sair
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Stats Overview */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total de Usuários</CardTitle>
              <Users className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats?.totalUsers || 0}</div>
              <p className="text-xs text-muted-foreground">
                +{stats?.newUsers || 0} nos últimos 30 dias
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Validações Totais</CardTitle>
              <Activity className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats?.totalValidations || 0}</div>
              <p className="text-xs text-muted-foreground">
                +{stats?.recentValidations || 0} nos últimos 7 dias
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Receita Mensal (MRR)</CardTitle>
              <DollarSign className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                R$ {revenue?.mrr?.toLocaleString('pt-BR') || 0}
              </div>
              <p className="text-xs text-muted-foreground">
                Receita recorrente mensal
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Alertas Ativos</CardTitle>
              <AlertCircle className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats?.activeAlerts || 0}</div>
              <p className="text-xs text-muted-foreground">
                Alertas não lidos
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Detailed Tabs */}
        <Tabs defaultValue="users" className="space-y-6">
          <TabsList className="flex h-auto w-full flex-wrap justify-start">
            <TabsTrigger value="pending" className="gap-2" data-testid="tab-admin-pending">
              <span>Fila de Aprovação</span>
              {(pendingData?.total ?? 0) > 0 && (
                <Badge variant="destructive" className="px-1.5 py-0 text-xs">
                  {pendingData?.total}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="users">Usuários</TabsTrigger>
            <TabsTrigger value="analytics">Análises</TabsTrigger>
            <TabsTrigger value="logs">Logs de Atividade</TabsTrigger>
            <TabsTrigger value="revenue">Receita</TabsTrigger>
          </TabsList>

          {/* Pending Approval Queue Tab */}
          <TabsContent value="pending" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <UserCheck className="h-5 w-5 text-primary" />
                  <span>Fila de Aprovação de Novos Usuários</span>
                </CardTitle>
                <CardDescription>
                  Aprove novos cadastros, ajuste o plano se necessário e gere a senha provisória para envio externo ao cliente.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {pendingError ? (
                  <div className="text-center py-8 text-red-500">
                    <AlertCircle className="h-8 w-8 mx-auto mb-2" />
                    <p>Erro ao carregar fila de aprovação.</p>
                  </div>
                ) : loadingPending ? (
                  <div className="text-center py-8">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-2"></div>
                    <p>Carregando fila de usuários...</p>
                  </div>
                ) : pendingData?.users && pendingData.users.length > 0 ? (
                  <div className="space-y-4">
                    {pendingData.users.map((pendingUser) => {
                      const defaultPlan =
                        pendingUser.requestedPlan && pendingUser.requestedPlan in PLANS
                          ? pendingUser.requestedPlan
                          : "free";
                      const chosenPlan = selectedPlanByUser[pendingUser.id] || defaultPlan;

                      return (
                        <div
                          key={pendingUser.id}
                          className="border rounded-lg p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-card"
                          data-testid={`pending-user-${pendingUser.id}`}
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-semibold text-lg">
                                {pendingUser.firstName || "Sem Nome"} {pendingUser.lastName || ""}
                              </h3>
                              <Badge variant="outline" className="border-amber-500/50 text-amber-600 dark:text-amber-400">
                                Aguardando Aprovação
                              </Badge>
                              <Badge variant="secondary">
                                Solicitado: {PLANS[defaultPlan as keyof typeof PLANS]?.name || defaultPlan}
                              </Badge>
                              {(pendingUser.sameIpCount ?? 0) > 1 && (
                                <Badge variant="outline" className="border-red-500/50 text-red-600 dark:text-red-400">
                                  IP compartilhado ({pendingUser.sameIpCount} contas)
                                </Badge>
                              )}
                            </div>
                            <p className="text-sm text-muted-foreground">{pendingUser.email}</p>
                            <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground pt-1">
                              {pendingUser.phone && (
                                <span className="inline-flex items-center gap-1">
                                  <Phone className="h-3.5 w-3.5" />
                                  {pendingUser.phone}
                                </span>
                              )}
                              {pendingUser.registrationIp && (
                                <span className="inline-flex items-center gap-1 font-mono">
                                  <Globe className="h-3.5 w-3.5" />
                                  IP: {pendingUser.registrationIp}
                                </span>
                              )}
                              <span>
                                Solicitado em: {new Date(pendingUser.createdAt).toLocaleString("pt-BR")}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <select
                              aria-label="Plano para aprovar"
                              value={chosenPlan}
                              onChange={(e) =>
                                setSelectedPlanByUser((prev) => ({
                                  ...prev,
                                  [pendingUser.id]: e.target.value,
                                }))
                              }
                              className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                            >
                              <option value="free">Gratuito (5/mês)</option>
                              <option value="basic">Básico (500/mês)</option>
                              <option value="professional">Profissional (1.000/mês)</option>
                              <option value="enterprise">Empresarial (Ilimitado)</option>
                            </select>

                            <Button
                              size="sm"
                              onClick={() =>
                                approveMutation.mutate({ userId: pendingUser.id, plan: chosenPlan })
                              }
                              disabled={approveMutation.isPending || rejectMutation.isPending}
                              data-testid={`button-approve-${pendingUser.id}`}
                            >
                              <KeyRound className="h-4 w-4 mr-1.5" />
                              Aprovar e Gerar Senha
                            </Button>

                            <Button
                              size="sm"
                              variant="outline"
                              className="text-destructive border-destructive/40 hover:bg-destructive/10"
                              onClick={() => rejectMutation.mutate(pendingUser.id)}
                              disabled={approveMutation.isPending || rejectMutation.isPending}
                              data-testid={`button-reject-${pendingUser.id}`}
                            >
                              <XCircle className="h-4 w-4 mr-1.5" />
                              Rejeitar
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-12 border-2 border-dashed rounded-xl">
                    <CheckCircle2 className="h-12 w-12 text-green-500/60 mx-auto mb-3" />
                    <p className="text-foreground font-medium">Nenhum usuário aguardando aprovação</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      Novas solicitações de cadastro aparecerão automaticamente aqui.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Users Tab */}
          <TabsContent value="users" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Usuários da Plataforma</CardTitle>
                <CardDescription>
                  Gere uma senha provisória para enviar por WhatsApp ou e-mail, ou exclua contas permanentemente. O sistema não envia mensagens automaticamente.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {usersError ? (
                  <div className="text-center py-8 text-red-500">
                    <AlertCircle className="h-8 w-8 mx-auto mb-2" />
                    <p>Erro ao carregar usuários. Por favor, tente novamente.</p>
                  </div>
                ) : loadingUsers ? (
                  <div className="text-center py-8">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-2"></div>
                    <p>Carregando lista de usuários...</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4">
                      {usersData?.users && usersData.users.length > 0 ? (
                        usersData.users.map((user) => (
                          <div
                            key={user.id}
                            className="border rounded-lg p-4 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                              <div className="flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="font-semibold text-lg">
                                    {user.firstName || 'Sem Nome'} {user.lastName || ''}
                                  </h3>
                                  <Badge variant={
                                    user.plan === 'enterprise' ? 'default' :
                                      user.plan === 'pro' || user.plan === 'professional' ? 'secondary' : 'outline'
                                  }>
                                    {formatPlanLabel(user.plan)}
                                  </Badge>
                                  {user.approvalStatus === 'pending' && (
                                    <Badge variant="outline" className="border-amber-500/50 text-amber-600 dark:text-amber-400">
                                      Pendente
                                    </Badge>
                                  )}
                                  {user.approvalStatus === 'rejected' && (
                                    <Badge variant="destructive">Rejeitado</Badge>
                                  )}
                                  {user.approvalStatus !== 'pending' && user.approvalStatus !== 'rejected' && user.mustChangePassword && (
                                    <Badge variant="outline" className="border-blue-500/50 text-blue-600 dark:text-blue-400">
                                      Troca de senha pendente
                                    </Badge>
                                  )}
                                  {(user.sameIpCount ?? 0) > 1 && (
                                    <Badge variant="outline" className="border-red-500/50 text-red-600 dark:text-red-400">
                                      IP compartilhado ({user.sameIpCount} contas)
                                    </Badge>
                                  )}
                                </div>
                                <p className="text-sm text-muted-foreground">{user.email}</p>
                                <div className="mt-2 flex flex-wrap items-center gap-4 text-sm">
                                  <span>
                                    API: <strong>{user.apiUsage || 0}</strong> / {user.apiLimit || 0}
                                  </span>
                                  {user.phone && (
                                    <span className="text-muted-foreground">
                                      Tel: {user.phone}
                                    </span>
                                  )}
                                  {user.registrationIp && (
                                    <span className="inline-flex items-center gap-1 text-muted-foreground font-mono text-xs">
                                      <Globe className="h-3.5 w-3.5" />
                                      IP: {user.registrationIp}
                                    </span>
                                  )}
                                  <span className="text-muted-foreground">
                                    Cadastrado em: {new Date(user.createdAt).toLocaleString('pt-BR')}
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    if (window.confirm("Substituir a senha atual de " + user.email + " por uma senha provisória?")) resetPasswordMutation.mutate(user.id);
                                  }}
                                  disabled={resetPasswordMutation.isPending || user.approvalStatus !== "approved"}
                                >
                                  <KeyRound className="h-4 w-4 mr-1.5" />
                                  Nova Senha Provisória
                                </Button>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  onClick={() => setDeleteTargetUser(user)}
                                  disabled={deleteUserMutation.isPending}
                                  data-testid={`button-delete-user-${user.id}`}
                                >
                                  <Trash2 className="h-4 w-4 mr-1.5" />
                                  Excluir Conta
                                </Button>
                              </div>
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="text-center py-12 border-2 border-dashed rounded-xl">
                          <Users className="h-12 w-12 text-slate-300 mx-auto mb-4" />
                          <p className="text-slate-500 font-medium">Nenhum usuário encontrado na base de dados.</p>
                          <p className="text-sm text-slate-400 mt-1">Isso pode ser um erro de sincronização temporário.</p>
                        </div>
                      )}
                    </div>
                    {usersData && usersData.total > pageSize && (
                      <div className="flex items-center justify-center gap-3">
                        <Button variant="outline" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Anterior</Button>
                        <span>{offset + 1}–{offset + usersData.users.length} de {usersData.total}</span>
                        <Button variant="outline" disabled={offset + pageSize >= usersData.total} onClick={() => setOffset(offset + pageSize)}>Próxima</Button>
                      </div>
                    )}
                    <div className="text-sm font-semibold text-slate-500 text-center border-t pt-4">
                      Total de usuários registrados: {usersData?.total ?? 0}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Users by Plan */}
            <Card>
              <CardHeader>
                <CardTitle>Distribuição por Plano</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {Object.entries(stats?.usersByPlan || {}).map(([plan, count]) => (
                    <div key={plan} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className={`w-3 h-3 rounded-full ${plan === 'enterprise' ? 'bg-blue-500' :
                          plan === 'pro' ? 'bg-purple-500' : 'bg-gray-500'
                          }`} />
                        <span className="font-medium">{formatPlanLabel(plan)}</span>
                      </div>
                      <span className="text-2xl font-bold">{count}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Analytics Tab */}
          <TabsContent value="analytics" className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Validation Status */}
              <Card>
                <CardHeader>
                  <CardTitle>Status das Validações</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3">
                    {Object.entries(stats?.validationsByStatus || {}).map(([status, count]) => (
                      <div key={status} className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {status === 'approved' && <CheckCircle2 className="h-4 w-4 text-green-500" />}
                          {status === 'attention' && <AlertCircle className="h-4 w-4 text-yellow-500" />}
                          {(status === 'critical' || status === 'rejected') && <XCircle className="h-4 w-4 text-red-500" />}
                          <span className="font-medium">{formatValidationStatus(status)}</span>
                        </div>
                        <span className="text-2xl font-bold">{count}</span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Most Used Services */}
              <Card>
                <CardHeader>
                  <CardTitle>Serviços Mais Utilizados</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3">
                    {services?.slice(0, 5).map((service) => (
                      <div key={service.action} className="flex items-center justify-between">
                        <span className="font-medium">{formatActionLabel(service.action)}</span>
                        <Badge variant="secondary">{service.count}</Badge>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* API Usage */}
            <Card>
              <CardHeader>
                <CardTitle>Uso Total de API</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-4xl font-bold text-center py-8">
                  {stats?.totalApiUsage?.toLocaleString('pt-BR') || 0}
                  <p className="text-sm text-muted-foreground mt-2">
                    Requisições realizadas
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Logs Tab */}
          <TabsContent value="logs" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Logs de Atividade Recentes</CardTitle>
                <CardDescription>
                  Últimas 50 ações realizadas no sistema
                </CardDescription>
              </CardHeader>
              <CardContent>
                {loadingLogs ? (
                  <div className="text-center py-8">Carregando...</div>
                ) : (
                  <div className="space-y-2 max-h-[600px] overflow-y-auto">
                    {logsData?.logs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between p-3 border rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <Clock className="h-4 w-4 text-muted-foreground" />
                            <span className="font-medium">{formatActionLabel(log.action)}</span>
                            {log.resource && (
                              <Badge variant="outline">{formatResourceLabel(log.resource)}</Badge>
                            )}
                          </div>
                          <p className="text-sm text-muted-foreground mt-1">
                            {new Date(log.createdAt).toLocaleString('pt-BR')}
                            {log.details?.cnpj && ` • CNPJ: ${log.details.cnpj}`}
                            {log.details?.plan && ` • Plano: ${formatPlanLabel(log.details.plan)}`}
                            {log.ipAddress && ` • IP: ${log.ipAddress}`}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Revenue Tab */}
          <TabsContent value="revenue" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Métricas de Receita</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-6">
                  <div className="text-center">
                    <div className="text-sm text-muted-foreground">Receita Total</div>
                    <div className="text-4xl font-bold text-green-600 dark:text-green-400">
                      R$ {revenue?.totalRevenue?.toLocaleString('pt-BR') || 0}
                    </div>
                  </div>

                  <div className="space-y-3">
                    {revenue?.revenueByPlan.map((item) => (
                      <div key={item.plan} className="border rounded-lg p-4">
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-semibold">{formatPlanLabel(item.plan)}</span>
                          <Badge>{item.users} usuários</Badge>
                        </div>
                        <div className="text-2xl font-bold text-green-600 dark:text-green-400">
                          R$ {item.revenue.toLocaleString('pt-BR')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>

      <Dialog open={!!provisionalModal} onOpenChange={(open) => !open && setProvisionalModal(null)}>
        <DialogContent className="sm:max-w-lg" data-testid="dialog-provisional-password">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-primary" />
              <span>
                {provisionalModal?.isReset
                  ? "Nova Senha Provisória Gerada"
                  : "Usuário Aprovado — Senha Provisória"}
              </span>
            </DialogTitle>
            <DialogDescription>
              Copie a senha abaixo e envie manualmente ao usuário (WhatsApp ou e-mail). No primeiro login ele será obrigado a cadastrar uma nova senha.
            </DialogDescription>
          </DialogHeader>

          {provisionalModal && (() => {
            const loginUrl =
              typeof window !== "undefined" ? `${window.location.origin}/login` : "/login";
            const readyMessage =
              `Olá ${provisionalModal.user.firstName || ""}, segue sua senha provisória de acesso ao e-Supplier.\n\n` +
              `Link de acesso: ${loginUrl}\n` +
              `E-mail: ${provisionalModal.user.email}\n` +
              `Senha provisória: ${provisionalModal.provisionalPassword}\n\n` +
              `No primeiro acesso, o sistema solicitará que você defina sua senha definitiva.`;

            return (
              <div className="space-y-4">
                <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-1">
                  <div>
                    <span className="text-muted-foreground">Usuário: </span>
                    <strong className="text-foreground">
                      {provisionalModal.user.firstName} {provisionalModal.user.lastName}
                    </strong>{" "}
                    ({provisionalModal.user.email})
                  </div>
                  <div>
                    <span className="text-muted-foreground">Plano ativo: </span>
                    <strong className="text-primary">
                      {PLANS[provisionalModal.user.plan as keyof typeof PLANS]?.name ||
                        provisionalModal.user.plan}
                    </strong>{" "}
                    ({provisionalModal.user.apiLimit}/mês)
                  </div>
                </div>

                <div className="rounded-lg border-2 border-primary/40 bg-primary/5 p-4 text-center space-y-2">
                  <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                    Senha Provisória
                  </p>
                  <p
                    className="font-mono text-2xl font-bold tracking-wider text-foreground select-all"
                    data-testid="text-provisional-password"
                  >
                    {provisionalModal.provisionalPassword}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <Button
                    className="flex-1"
                    onClick={() => copyToClipboard(provisionalModal.provisionalPassword, "password")}
                  >
                    {copiedField === "password" ? (
                      <Check className="h-4 w-4 mr-2" />
                    ) : (
                      <Copy className="h-4 w-4 mr-2" />
                    )}
                    {copiedField === "password" ? "Senha Copiada!" : "Copiar Senha"}
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => copyToClipboard(readyMessage, "message")}
                  >
                    {copiedField === "message" ? (
                      <Check className="h-4 w-4 mr-2" />
                    ) : (
                      <Copy className="h-4 w-4 mr-2" />
                    )}
                    {copiedField === "message" ? "Mensagem Copiada!" : "Copiar Mensagem Pronta"}
                  </Button>
                </div>

                <p className="text-xs text-amber-600 dark:text-amber-400 text-center">
                  Esta senha provisória é exibida apenas agora. Se precisar depois, gere uma nova na aba Usuários.
                </p>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Delete User Confirmation Modal */}
      <Dialog
        open={!!deleteTargetUser}
        onOpenChange={(open) => {
          if (!open && !deleteUserMutation.isPending) {
            setDeleteTargetUser(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-red-600 dark:text-red-400">
              Excluir Conta do Usuário
            </DialogTitle>
            <DialogDescription>
              Esta ação é permanente e não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          {deleteTargetUser && (
            <div className="space-y-4">
              <div className="rounded-lg border p-3 text-sm space-y-1 bg-muted/40">
                <p>
                  <strong>Nome:</strong> {deleteTargetUser.firstName || "Sem Nome"} {deleteTargetUser.lastName || ""}
                </p>
                <p>
                  <strong>E-mail:</strong> {deleteTargetUser.email}
                </p>
                <p>
                  <strong>Plano:</strong> {formatPlanLabel(deleteTargetUser.plan)}
                </p>
              </div>
              <p className="text-sm text-amber-600 dark:text-amber-400">
                Todas as validações, alertas, chaves de API, webhooks, integrações e sessões ativas deste usuário serão excluídos permanentemente.
              </p>
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setDeleteTargetUser(null)}
                  disabled={deleteUserMutation.isPending}
                >
                  Cancelar
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => deleteUserMutation.mutate(deleteTargetUser.id)}
                  disabled={deleteUserMutation.isPending}
                  data-testid="button-confirm-delete-user"
                >
                  <Trash2 className="h-4 w-4 mr-1.5" />
                  {deleteUserMutation.isPending ? "Excluindo..." : "Excluir Permanentemente"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

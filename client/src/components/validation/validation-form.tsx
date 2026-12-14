import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
import { formatCNPJ, isValidCNPJ } from "@/lib/cnpjUtils";
import { isUnauthorizedError } from "@/lib/authUtils";
import { Search, FileCheck, BarChart3, CheckCircle, Users } from "lucide-react";

interface ValidationFormProps {
  onValidationComplete: (result: any) => void;
  isValidating: boolean;
  setIsValidating: (loading: boolean) => void;
}

export default function ValidationForm({
  onValidationComplete,
  isValidating,
  setIsValidating
}: ValidationFormProps) {
  const [cnpj, setCnpj] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const { toast } = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const limitReached = !!user && (user.apiUsage ?? 0) >= (user.apiLimit ?? 0);

  const validateMutation = useMutation({
    mutationFn: async (data: { cnpj: string; name?: string; category?: string }) => {
      const response = await apiRequest("POST", "/api/validate", data);
      return response.json();
    },
    onMutate: () => {
      setIsValidating(true);
    },
    onSuccess: (data) => {
      onValidationComplete(data);
      toast({
        title: "Validação Concluída",
        description: "Análise realizada com sucesso!",
      });
      // Invalidate dashboard and user data to refresh usage count
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/recent"] });
    },
    onError: (error: Error) => {
      if (isUnauthorizedError(error)) {
        toast({
          title: "Unauthorized",
          description: "You are logged out. Logging in again...",
          variant: "destructive",
        });
        setTimeout(() => {
          window.location.href = "/";
        }, 500);
        return;
      }

      // Handle limit exceeded
      if (error.message.includes("Limite de consultas excedido") || error.message.includes("Limite mensal de consultas excedido") || (error as any).code === "LIMIT_EXCEEDED") {
        queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
        toast({
          title: "Limite Atingido",
          description: "Você atingiu o limite de consultas do seu plano. Faça upgrade para continuar!",
          variant: "destructive",
          action: (
            <Button variant="outline" size="sm" onClick={() => window.location.href = '/pricing'}>
              Ver Planos
            </Button>
          ),
        });
        return;
      }

      toast({
        title: "Erro na Validação",
        description: error.message,
        variant: "destructive",
      });
    },
    onSettled: () => {
      setIsValidating(false);
    },
  });

  const handleValidate = () => {
    if (limitReached) {
      toast({
        title: "Limite Atingido",
        description: `Você utilizou todas as ${user?.apiLimit ?? 0} consultas do seu plano. Faça upgrade para continuar!`,
        variant: "destructive",
        action: (
          <Button variant="outline" size="sm" onClick={() => window.location.href = '/pricing'}>
            Ver Planos
          </Button>
        ),
      });
      return;
    }

    if (!cnpj.trim()) {
      toast({
        title: "CNPJ Obrigatório",
        description: "Por favor, insira um CNPJ para validação.",
        variant: "destructive",
      });
      return;
    }

    const cleanCnpj = cnpj.replace(/\D/g, '');

    if (!isValidCNPJ(cleanCnpj)) {
      toast({
        title: "CNPJ Inválido",
        description: "Por favor, verifique o CNPJ informado.",
        variant: "destructive",
      });
      return;
    }

    validateMutation.mutate({
      cnpj: cleanCnpj,
      name: name.trim() || undefined,
      category: category || undefined
    });
  };

  const handleCnpjChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const formatted = formatCNPJ(e.target.value);
    setCnpj(formatted);
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !isValidating) {
      handleValidate();
    }
  };

  return (
    <Card className="mb-8" data-testid="card-validation-form">
      <CardContent className="p-8">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-8">
            <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4">
              <Search className="w-8 h-8 text-primary" />
            </div>
            <h2 className="text-2xl font-bold text-foreground mb-2">
              Insira o CNPJ do Fornecedor
            </h2>
            <p className="text-muted-foreground">
              Nossa IA fará uma varredura cruzada de dados, gerando um relatório detalhado.
            </p>
          </div>

          <div className="space-y-6">
            <div>
              <Label htmlFor="cnpj" className="block text-sm font-medium text-foreground mb-2">
                CNPJ
              </Label>
              <Input
                id="cnpj"
                type="text"
                placeholder="00.000.000/0000-00"
                value={cnpj}
                onChange={handleCnpjChange}
                onKeyPress={handleKeyPress}
                className="w-full px-4 py-4 text-lg text-center"
                maxLength={18}
                disabled={isValidating}
                data-testid="input-cnpj"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="name" className="block text-sm font-medium text-foreground mb-2">
                  Nome do Fornecedor (Opcional)
                </Label>
                <Input
                  id="name"
                  type="text"
                  placeholder="Ex: TechCorp Ltda"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyPress={handleKeyPress}
                  disabled={isValidating}
                  data-testid="input-supplier-name"
                />
              </div>
              <div>
                <Label htmlFor="category" className="block text-sm font-medium text-foreground mb-2">
                  Categoria
                </Label>
                <Select value={category} onValueChange={setCategory} disabled={isValidating}>
                  <SelectTrigger data-testid="select-category">
                    <SelectValue placeholder="Selecione uma categoria" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="technology">Tecnologia</SelectItem>
                    <SelectItem value="services">Serviços</SelectItem>
                    <SelectItem value="industry">Indústria</SelectItem>
                    <SelectItem value="commerce">Comércio</SelectItem>
                    <SelectItem value="consulting">Consultoria</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {limitReached && (
              <div
                className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                data-testid="alert-limit-reached"
              >
                <span>
                  Limite mensal atingido ({user?.apiUsage ?? 0}/{user?.apiLimit ?? 0} consultas utilizadas). Faça upgrade para realizar novas validações.
                </span>
                <Button variant="outline" size="sm" onClick={() => window.location.href = '/pricing'}>
                  Ver Planos
                </Button>
              </div>
            )}

            <Button
              onClick={handleValidate}
              disabled={isValidating || limitReached}
              className="w-full py-4 text-lg font-semibold"
              data-testid="button-start-analysis"
            >
              {isValidating ? (
                <>
                  <div className="w-5 h-5 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin mr-2" />
                  Consultando fontes oficiais...
                </>
              ) : (
                <>
                  <Search className="w-5 h-5 mr-2" />
                  Iniciar Análise Completa
                </>
              )}
            </Button>

            {isValidating && (
              <div
                className="rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-muted-foreground text-center"
                data-testid="status-validating-sources"
              >
                Aguardando todos os retornos oficiais em paralelo (Receita Federal, 5 Certidões, SINTEGRA, Simples Nacional, PGFN, CEIS/CNEP/MTE, IBAMA e B3). Essa consulta em tempo real pode levar de 15 a 45 segundos.
              </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center text-sm text-muted-foreground">
              <div className="flex flex-col items-center">
                <FileCheck className="w-5 h-5 text-primary mb-1" />
                <p>Status Cadastral</p>
              </div>
              <div className="flex flex-col items-center">
                <BarChart3 className="w-5 h-5 text-primary mb-1" />
                <p>Saúde Financeira</p>
              </div>
              <div className="flex flex-col items-center">
                <CheckCircle className="w-5 h-5 text-primary mb-1" />
                <p>Certidões</p>
              </div>
              <div className="flex flex-col items-center">
                <Users className="w-5 h-5 text-primary mb-1" />
                <p>Estrutura Societária</p>
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

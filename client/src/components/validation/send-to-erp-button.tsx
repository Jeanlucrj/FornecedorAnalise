import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { ChevronDown, Loader2, Send } from "lucide-react";

interface ErpItem {
  id: string;
  provider: "sap_ariba" | "totvs_protheus" | "sankhya";
  name: string;
  isActive: boolean;
}

const PROVIDER_LABELS: Record<string, string> = {
  sap_ariba: "SAP Ariba",
  totvs_protheus: "TOTVS Protheus",
  sankhya: "Sankhya",
};

export function SendToErpButton({
  validationId,
  variant = "outline",
}: {
  validationId: string;
  variant?: "default" | "outline" | "secondary";
}) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [pushingId, setPushingId] = useState<string | null>(null);

  const { data: erps = [] } = useQuery<ErpItem[]>({
    queryKey: ["/api/integrations/erps"],
    retry: false,
  });

  const activeErps = erps.filter((e) => e.isActive);

  const pushMutation = useMutation({
    mutationFn: async (integration: ErpItem) => {
      setPushingId(integration.id);
      const res = await apiRequest("POST", `/api/integrations/erps/${integration.id}/push`, {
        validationId,
      });
      return res.json();
    },
    onSuccess: (_data, integration) => {
      queryClient.invalidateQueries({ queryKey: ["/api/integrations/erps/logs"] });
      toast({
        title: "Enviado para o ERP",
        description: `Análise sincronizada com ${integration.name} (${PROVIDER_LABELS[integration.provider] || integration.provider}).`,
      });
    },
    onError: (err: any) => {
      toast({
        title: "Falha ao enviar para o ERP",
        description: err?.message || "Verifique as configurações de conexão do ERP.",
        variant: "destructive",
      });
    },
    onSettled: () => setPushingId(null),
  });

  if (activeErps.length === 0) {
    return (
      <Button
        variant={variant}
        onClick={() => setLocation("/integrations")}
        data-testid="button-configure-erp"
      >
        <Send className="w-4 h-4 mr-2" />
        Configurar ERP
      </Button>
    );
  }

  if (activeErps.length === 1) {
    const target = activeErps[0];
    return (
      <Button
        variant={variant}
        onClick={() => pushMutation.mutate(target)}
        disabled={pushMutation.isPending}
        data-testid="button-send-erp"
      >
        {pushMutation.isPending ? (
          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
        ) : (
          <Send className="w-4 h-4 mr-2" />
        )}
        Enviar para {PROVIDER_LABELS[target.provider] || target.name}
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={variant} disabled={pushMutation.isPending} data-testid="button-send-erp-menu">
          {pushMutation.isPending ? (
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          ) : (
            <Send className="w-4 h-4 mr-2" />
          )}
          Enviar para ERP
          <ChevronDown className="w-4 h-4 ml-2" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {activeErps.map((erp) => (
          <DropdownMenuItem
            key={erp.id}
            onClick={() => pushMutation.mutate(erp)}
            disabled={pushingId === erp.id}
          >
            {erp.name} ({PROVIDER_LABELS[erp.provider] || erp.provider})
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

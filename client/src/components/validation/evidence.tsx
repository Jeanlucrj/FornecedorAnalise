import { StatusBadge } from "@/components/ui/status-badge";

function Finding({label, verified, found, receipt, detail}: {
  label: string; verified?: boolean; found?: boolean; receipt?: string; detail?: string;
}) {
  return <div className="space-y-1 py-1">
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm">{label}</span>
      <StatusBadge size="sm" status={found ? "critical" : verified ? "approved" : "neutral"}
        text={found ? "CONSTA" : verified ? "SEM REGISTRO NA FONTE" : "NÃO VERIFICADO"} />
    </div>
    {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
    {receipt?.startsWith("https://") && <a href={receipt} target="_blank" rel="noopener noreferrer"
      className="text-xs text-primary underline">Ver comprovante</a>}
  </div>;
}

export function FinancialFindings({data}: {data: any}) {
  const state = data?.judicialRecoveryState;
  const rjDetected = Boolean(data?.judicialRecovery || state === "confirmed" || state === "indication");
  const note = state === "conflicting" ? "Informações divergentes. Confira a decisão mais recente."
    : state === "closure_indicated" ? "Há indicação de encerramento. Confirme a situação processual."
    : state === "indication" ? "Há referência à recuperação judicial. Vigência não confirmada." : "";
  const checkedText = data?.checkedSources?.length ? `Verificado em: ${data.checkedSources.join(", ")}` : undefined;
  const rjDetail = (rjDetected || note)
    ? [note, data?.judicialRecoveryDetails].filter(Boolean).join(" ")
    : (data?.judicialRecoveryVerified ? checkedText : undefined);

  return <div className="space-y-2">
    {(data?.protestsVerified || data?.protests?.length > 0) && (
      <Finding label="Protestos" found={data?.protests?.length > 0} verified={data?.protestsVerified}
        receipt={data?.protestsReceiptUrl} />
    )}
    <Finding label="Falência" verified={Boolean(data?.bankruptciesVerified)}
      found={!!data?.isBankrupt || data?.bankruptcies?.length > 0}
      receipt={data?.bankruptcies?.[0]?.receiptUrl}
      detail={data?.bankruptcies?.[0]?.description || (!data?.isBankrupt && data?.bankruptciesVerified ? checkedText : undefined)} />
    <Finding label="Recuperação judicial" verified={Boolean(data?.judicialRecoveryVerified || rjDetected)}
      found={rjDetected} receipt={data?.judicialRecoveryReceiptUrl}
      detail={rjDetail} />
    <p className="text-xs text-muted-foreground">
      {data?.unavailableSources?.length > 0
        ? `Indisponível no momento: ${data.unavailableSources.join(", ")}. A consulta de insolvência não abrange todos os processos judiciais.`
        : "A consulta de insolvência não abrange todos os processos judiciais."}
    </p>
  </div>;
}

export function ComplianceFindings({data}: {data: any}) {
  const labels = {ceis: "CEIS", cnep: "CNEP", workSlavery: "Trabalho escravo"};
  const complete = Object.keys(labels).every(key => data?.evidence?.[key]?.verified);
  return <div className="space-y-2">
    <h4 className="font-medium">Verificações governamentais</h4>
    {complete ? <p>{data.legacyScore ? "Compliance histórico, regra anterior" : "Risco consolidado"}: {data.riskLevel} ({data.complianceScore}/100)</p>
      : <p className="text-sm text-muted-foreground">Verificações de compliance pendentes</p>}
    {Object.entries(labels).map(([key,label]) => <Finding key={key} label={label}
      verified={data?.evidence?.[key]?.verified} found={data?.complianceChecks?.[key]}
      receipt={data?.complianceReceipts?.[key]} detail={data?.evidence?.[key]?.source} />)}
  </div>;
}

export function Coverage({assessment}: {assessment: any}) {
  if (!assessment) return <p className="text-sm">Cobertura não registrada nesta consulta.</p>;
  const labels: Record<string, string> = { ceis: 'CEIS', cnep: 'CNEP', workSlavery: 'Trabalho escravo' };
  return <div className="text-sm space-y-1">
    {assessment.reason && <p className="font-medium text-foreground">{assessment.reason}</p>}
    {!!assessment.components?.length && <p>{assessment.components.length} itens confirmados de {assessment.components.length + assessment.pending.length} avaliados.</p>}
    <p>Cobertura ponderada de {assessment.coverage}% da análise completa</p>
    {assessment.incomplete && <p>Nota parcial. {assessment.quick ? "Consulta somente cadastral." : "Confira as consultas pendentes."}</p>}
    {assessment.originalScore != null && <p>Nota original de {assessment.originalScore}. Recálculo com os dados salvos e a regra atual.</p>}
    {!!assessment.components?.length && <details className="py-2">
      <summary className="cursor-pointer font-medium">Memória de cálculo</summary>
      <p className="my-2 text-xs">A nota considera apenas os itens confirmados. A soma dos pesos confirmados define a cobertura.</p>
      <div className="overflow-x-auto"><table className="w-full text-xs tabular-nums">
        <thead><tr><th className="text-left">Item</th><th>Peso</th><th>Pontos</th><th>Desconto</th></tr></thead>
        <tbody>{assessment.components.map((item: any) => <tr className="border-t" key={item.label}>
          <td className="py-1">{labels[item.label] ?? item.label}</td>
          <td className="text-center">{item.weight}%</td>
          <td className="text-center">{item.points}</td>
          <td className="text-center">{item.deduction}</td>
        </tr>)}</tbody>
      </table></div>
      <p>Nota ponderada antes dos limites: {assessment.beforeCaps}.</p>
      {assessment.cap && <p>Limite de {assessment.cap.limit} pontos por {assessment.cap.reason}.</p>}
    </details>}
    {!!assessment.pending?.length && <p>Sem confirmação na consulta original: {assessment.pending.map((key: string) => labels[key] ?? key).join(", ")}.</p>}
  </div>;
}

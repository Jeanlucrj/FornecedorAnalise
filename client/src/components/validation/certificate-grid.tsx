import { useState } from "react";
import { apiRequest } from "@/lib/queryClient";

const labels = { federal: "Federal", state: "Estadual", municipal: "Municipal", labor: "Trabalhista", fgts: "FGTS / CRF (Caixa)" };
function date(value: string) { return new Date(value).toLocaleDateString("pt-BR", {timeZone:"UTC"}); }
function Link({url, label}: {url?: string; label: string}) {
  return url?.startsWith("https://") ? <a className="text-xs text-primary underline" href={url} target="_blank" rel="noopener noreferrer">{label}</a> : null;
}

export function CertificateGrid({validation}: {validation: any}) {
  const [updates,setUpdates] = useState<Record<string,any>>({});
  const [busy,setBusy] = useState("");
  const [error,setError] = useState("");
  async function retry(key: string) {
    setBusy(key);
    setError("");
    try {
      const response = await apiRequest("POST", "/api/validations/" + validation.id + "/certificates/" + key);
      const data = await response.json();
      setUpdates(old => ({...old,[key]:data.certificate}));
    } catch (e) { setError(e instanceof Error ? e.message : "Falha na consulta"); }
    finally { setBusy(""); }
  }
  const debt = validation.financialHealth?.pgfnDebtors;
  const requests = validation.cadastralStatus?.sourceRequests ?? [];
  return <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
    {Object.entries(labels).map(([key,label]) => {
      const saved = validation.certificates?.[key];
      const c = updates[key] ?? saved;
      if (!c) return null;
      const pending = c.status === "unverified";
      const previous = pending && !c.noDocument && saved?.previousDocument;
      const pge = c.source?.includes("pge-");
      const stateResult = c.debtResult ?? (pge && requests.some((r:any)=>r.service?.startsWith("pge/") && r.code===612) ? "Sem registros na consulta de dívida ativa estadual." : undefined);
      const status = previous ? "DOCUMENTO EM PRAZO" : c.status === "valid" ? "VÁLIDA" :
        c.status === "invalid" ? "COM PENDÊNCIA" : c.status === "expired" ? "VENCIDA" : c.status === "expiring" ? "VENCENDO" :
        c.noDocument ? "SEM EMISSÃO" : stateResult ? "DÍVIDA ATIVA CONSULTADA" : key === "fgts" && /pausada/i.test(c.issue) ? "CRF NÃO OBTIDO" :
        key === "municipal" && /inscri|e-mail/i.test(c.issue) ? "CADASTRO INCOMPLETO" : "AGUARDA EMISSÃO";
      const doc = previous || c;
      return <section key={key} className="p-3 rounded-lg border border-border/60 bg-muted/20 space-y-2 text-xs text-muted-foreground break-words">
        <div className="flex flex-wrap justify-between gap-2 text-sm font-medium">
          <span className="text-foreground">{label}</span>
          <span className={previous ? "text-foreground" : pending || c.status==="expiring" ? "text-amber-600" : c.status==="valid" ? "text-green-600" : "text-red-600"}>{status}</span>
        </div>
        {updates[key] && <p className="font-medium">Consulta avulsa de {date(c.checkedAt)}. O relatório original continua preservado.</p>}
        {previous && <p>Documento consultado em {date(previous.checkedAt)}. Sem nova confirmação do órgão.</p>}
        {(!pending || previous) && doc.expiryDate && <p>Validade até {date(doc.expiryDate)} {doc.documentNumber && " · Cód. " + doc.documentNumber}</p>}
        {c.processCount != null && <p>{c.processCount} processo(s) na CNDT</p>}
        {stateResult && <p className="text-foreground">{stateResult}</p>}
        {key==="federal" && pending && debt && !debt.unverified && <p className="text-foreground">
          PGFN na análise original · {debt.hasDebts ? debt.totalDebtFormatted || "Débitos inscritos" : "Sem registros na lista de devedores"}. A lista não substitui a certidão.
        </p>}
        {c.note && <p>{c.note}</p>}
        {c.issue && <details open={!pending || c.noDocument}><summary className="cursor-pointer">{pending?"Detalhes da tentativa":"Detalhes do órgão"}</summary><p>{c.issue}</p></details>}
        <div className="flex gap-3 flex-wrap">
          {previous && <Link url={previous.receiptUrl} label="Abrir documento anterior"/>}
          <Link url={c.receiptUrl} label={pge?"Comprovante da PGE":"Ver comprovante"}/>
          {pending && key==="fgts" && <Link url="https://consulta-crf.caixa.gov.br/consultacrf/pages/consultaEmpregador.jsf" label="Consultar na Caixa"/>}
          {pending && key==="federal" && <Link url="https://servicos.receitafederal.gov.br/servico/certidoes/#/home/cnpj" label="Consultar na Receita"/>}
          {pending && key==="municipal" && /inscri|e-mail/i.test(c.issue) && validation.certificates?.municipal?.issue?.includes("RIO DE JANEIRO") && <Link url="https://www2.rio.rj.gov.br/smf/forms/pesquisa.asp" label="Portal da Prefeitura do Rio"/>}
          {pending && !/inscri[cç][aã]o[_ ]municipal|e-mail de recebimento/i.test(c.issue || "") && <button type="button" className="text-primary underline disabled:opacity-50" disabled={!!busy} onClick={()=>retry(key)}>{busy===key?"Consultando…":"Consultar apenas esta certidão (1 consulta)"}</button>}
        </div>
      </section>;
    })}
    {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
  </div>;
}

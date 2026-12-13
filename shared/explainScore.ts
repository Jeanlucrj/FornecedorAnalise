type Assessment = {
  coverage?: number;
  incomplete?: boolean;
  pending?: string[];
  components?: unknown[];
  quick?: boolean;
  reviewRegistration?: boolean;
  cap?: {limit: number; reason: string};
};

const names: Record<string, string> = {
  ceis: 'CEIS', cnep: 'CNEP', workSlavery: 'Trabalho escravo',
  Federal: 'Certidão federal', Estadual: 'Certidão estadual',
  Municipal: 'Certidão municipal', Trabalhista: 'Certidão trabalhista',
};

export function explainScore(validation: {score: number; status: string; cadastralStatus?: unknown}) {
  const data = validation.cadastralStatus as {
    assessment?: Assessment; sintegra?: {situacaoCadastral?: string}
  } | null;
  const a = data?.assessment;
  if (!a) return null;
  const pending = (a.pending ?? []).map(key => names[key] ?? key);
  const coverage = typeof a.coverage === 'number'
    ? a.coverage.toLocaleString('pt-BR', {maximumFractionDigits: 2}) + '%' : '';
  const count = a.components?.length;
  const isReview = ['attention','inconclusive'].includes(validation.status);
  const lines: string[] = [];
  if (a.incomplete) {
    const scope = count == null ? 'os itens confirmados' :
      count + ' de ' + (count + pending.length) + ' itens';
    lines.push(a.quick ? 'A consulta rápida considera apenas o cadastro.' :
      count === 0 ? 'Nenhum item teve confirmação suficiente para pontuar.' :
      'A nota considera apenas ' + scope + '.');
    if (coverage) lines.push('A cobertura corresponde a ' + coverage + ' do peso total da análise.');
  }
  if (a.reviewRegistration) {
    const state = data?.sintegra?.situacaoCadastral;
    lines.push('Inscrição estadual no SINTEGRA' + (state ? ': ' + state : ' em revisão') +
      '. Confirme se a operação exige inscrição estadual. Esse alerta não desconta pontos.');
  }
  if (a.cap) lines.push('Limite de ' + a.cap.limit + ' pontos por ' + a.cap.reason + '.');
  if (isReview && validation.score >= 80 && (a.incomplete || a.reviewRegistration))
    lines.push('A nota não autoriza aprovação automática. É necessária revisão.');
  else if (isReview && validation.score >= 50 && validation.score < 80)
    lines.push('Notas entre 50 e 79 pontos exigem revisão.');
  if (pending.length) lines.push('Sem confirmação na consulta original: ' + pending.join(', ') + '.');
  if (!lines.length) return null;
  return {coverage, partial: !!a.incomplete, lines,
    title: isReview ? 'Por que o status é Atenção?' : 'Como interpretar a nota'};
}

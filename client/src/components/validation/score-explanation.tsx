import { explainScore } from "@shared/explainScore";

export function ScoreExplanation({validation}: {validation: {score: number; status: string; cadastralStatus?: unknown}}) {
  const info = explainScore(validation);
  if (!info) return null;
  return <details className="mt-1 w-44 whitespace-normal text-left text-xs leading-5">
    <summary className="cursor-pointer text-primary underline underline-offset-2">{info.title}</summary>
    <div className="mt-2 space-y-2 text-muted-foreground">
      {info.lines.map(line => <p key={line}>{line}</p>)}
    </div>
  </details>;
}

import { Activity, Check, CircleAlert, Clock3, ShieldX } from "lucide-react";
import type { ToolTrace } from "./bridge";
import "./TurnActivity.css";

function stateOf(status: string) {
  switch (status) {
    case "running": return { label: "Em execução", Icon: Clock3 };
    case "ok":
    case "done": return { label: "Concluída", Icon: Check };
    case "denied": return { label: "Negada", Icon: ShieldX };
    case "error":
    case "failed": return { label: "Falhou", Icon: CircleAlert };
    case "cancelled": return { label: "Cancelada", Icon: CircleAlert };
    default: return { label: status || "Sem resultado", Icon: Activity };
  }
}

// Keep summaries local to their turn. Never parse tool output as markup.
export function TurnActivity({ traces, live = false }: { traces: ToolTrace[]; live?: boolean }) {
  if (!traces.length) return null;
  const running = live && traces.find(t => t.status === "running");
  const warnings = traces.filter(t => ["error", "failed", "denied"].includes(t.status)).length;
  return (
    <details className="turn-activity" open={live}>
      <summary>
        <Activity size={16} aria-hidden />
        <span aria-live={live ? "polite" : "off"}>
          {running ? running.title : traces.length === 1 ? "1 atividade" : traces.length + " atividades"}
        </span>
        {warnings > 0 && <small>{warnings} {warnings === 1 ? "pendência" : "pendências"}</small>}
      </summary>
      <ol aria-label="Etapas da resposta">
        {traces.map(t => {
          const { Icon, label } = stateOf(t.status);
          return (
            <li key={t.id} data-state={t.status}>
              <Icon size={15} aria-hidden />
              <strong>{t.title}</strong>
              <small>{label}</small>
              {t.summary && <p>{t.summary}</p>}
            </li>
          );
        })}
      </ol>
    </details>
  );
}

/**
 * Design fixtures for the browser preview only. They are not real headlines
 * or notifications and never serve as an error fallback in the desktop app.
 */
import type { ContextKind, ContextPayload } from "./context-contract";

export function contextPreview(kind: ContextKind): ContextPayload {
  if (kind === "news") {
    return {
      kind,
      title: "Notícias do dia",
      status: "ready",
      simulated: true,
      message: "Manchetes fictícias para demonstrar a interface. Nenhuma busca foi feita.",
      items: [
        {
          id: "preview-news-1",
          title: "Cidade-piloto testa iluminação pública que acompanha o movimento",
          summary: "A proposta ajusta a luz de praças e ciclovias conforme o movimento, mantendo trechos vazios em um nível mínimo de iluminação.",
          source: "Radar urbano · demonstração",
          timestamp: "2026-12-25T15:24:00-03:00",
          priority: "important",
        },
        {
          id: "preview-news-2",
          title: "Exposição transforma dados do oceano em paisagens de luz",
          summary: "Marés e correntes viram instalações que mudam de cor conforme as medições.",
          source: "Cultura · demonstração",
          timestamp: "2026-12-25T12:10:00-03:00",
        },
        {
          id: "preview-news-3",
          title: "Nova estação meteorológica de baixo custo estreia em escolas",
          summary: "Estudantes poderão comparar medições locais e acompanhar os dias de calor com dados da própria escola.",
          source: "Ciência · demonstração",
          timestamp: "2026-12-25T09:35:00-03:00",
        },
      ],
    };
  }
  return {
    kind,
    title: "Notificações do Jarvis",
    status: "ready",
    simulated: true,
    message: "Eventos de exemplo do Jarvis. A prévia não acessa as notificações do Windows.",
    items: [
      {
        id: "preview-notification-1",
        title: "Timer de foco concluído",
        summary: "A sessão de 25 minutos terminou.",
        source: "Timer",
        timestamp: "2026-12-25T15:28:00-03:00",
        priority: "important",
      },
      {
        id: "preview-notification-2",
        title: "Agente Atlas concluiu a missão",
        summary: "A revisão do projeto foi concluída.",
        source: "Agentes",
        timestamp: "2026-12-25T15:11:00-03:00",
      },
      {
        id: "preview-notification-3",
        title: "Rotina de fim de sessão executada",
        summary: "O resumo do dia já está disponível.",
        source: "Rotinas",
        timestamp: "2026-12-25T15:02:00-03:00",
      },
    ],
  };
}

import { useEffect, useLayoutEffect, useId, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import {
  ArrowUpRight, Bell, CircleAlert, Newspaper, Radio, X,
} from "lucide-react";
import { isTauri, openNativeBrowserWindow } from "./bridge";
import { safeContextUrl, type ContextKind, type ContextPayload } from "./context-contract";
import "./context-surface.css";

type ContextItem = ContextPayload["items"][number];
type ContextSurfaceProps = {
  payload: ContextPayload | null;
  onClose: () => void;
  kinds?: ContextKind[];
  onSelectKind?: (kind: ContextKind) => void;
};

const timestampFormat = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function ContextTime({ timestamp }: { timestamp?: string }) {
  if (!timestamp) return null;
  const date = new Date(timestamp);
  if (!Number.isFinite(date.valueOf())) return null;
  return <time dateTime={timestamp}>{timestampFormat.format(date)}</time>;
}

function ItemMeta({ item }: { item: ContextItem }) {
  if (!item.source && !item.timestamp) return null;
  return (
    <div className="context-item-meta">
      {item.source ? <span>{item.source}</span> : null}
      <ContextTime timestamp={item.timestamp} />
    </div>
  );
}

function SourceLink({ item, inline = false }: { item: ContextItem; inline?: boolean }) {
  const [failed, setFailed] = useState(false);
  const href = safeContextUrl(item.url);
  if (!href) return null;
  const origin = new URL(href).hostname;
  const label = `Abrir fonte em ${origin}: ${item.title}`;
  const contents = <>{inline ? null : <span>Abrir fonte</span>}<ArrowUpRight aria-hidden="true" /></>;
  function openSource(url: string) {
    setFailed(false);
    void openNativeBrowserWindow(url).catch(() => setFailed(true));
  }
  return (
    <div className="context-source-slot">
      {isTauri
        ? <button className="context-source-link" type="button" aria-label={label} title={`Abrir fonte em ${origin}`}
          onClick={() => openSource(href)}>{contents}</button>
        : <a className="context-source-link" href={href} target="_blank" rel="noopener noreferrer"
          aria-label={label} title={`Abrir fonte em ${origin}`}>{contents}</a>}
      {failed ? <span className="context-source-error" role="status">Não foi possível abrir a fonte.</span> : null}
    </div>
  );
}

const storyMotifs = ["orbit", "wave", "vector"] as const;

function storyMotif(title: string) {
  let hash = 0;
  for (const char of title) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return storyMotifs[hash % storyMotifs.length];
}

function NewsBrief({ items }: { items: ContextItem[] }) {
  const [lead, ...rest] = items;
  if (!lead) return null;
  return (
    <div className="context-news-content">
      <article className="context-news-lead" data-motif={storyMotif(lead.title)} data-priority={lead.priority ?? "normal"}>
        <div aria-hidden="true" className="context-receiver"><i /><i /><i /><b /></div>
        <div className="context-news-lead-copy">
          <div className="context-lead-mark"><span /> {lead.priority === "important" ? "Em foco" : "Destaque"}</div>
          <h3>{lead.title}</h3>
          {lead.summary ? <p>{lead.summary}</p> : null}
          <div className="context-news-lead-foot">
            <ItemMeta item={lead} />
            {!lead.timestamp && <small className="context-undated">Data não confirmada</small>}
            <SourceLink item={lead} />
          </div>
        </div>
      </article>
      {rest.length ? (
        <section className="context-news-more" aria-label="Outras notícias">
          <div className="context-section-marker"><span>Também no radar</span><i /></div>
          <ol className="context-news-list" start={2}>
            {rest.map((item, index) => (
              <li key={item.id} data-motif={storyMotif(item.title)} data-enter={index < 3 ? index : undefined}>
                <span className="context-index" aria-hidden="true">{String(index + 2).padStart(2, "0")}</span>
                <article>
                  <h3>{item.title}</h3>
                  {item.summary ? <p>{item.summary}</p> : null}
                  <ItemMeta item={item} />
                </article>
                <SourceLink item={item} inline />
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}

function Countdown({ end }: { end: string }) {
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((Date.parse(end) - now) / 1000));
  useEffect(() => {
    if (!remaining) return;
    const tick = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(tick);
  }, [now, end, remaining]);
  return <p role="timer" aria-live="off" aria-label="Tempo restante" data-running={remaining > 0 || undefined}>{remaining
    ? [Math.floor(remaining / 3600), Math.floor(remaining / 60) % 60, remaining % 60]
        .map(value => String(value).padStart(2, "0")).join(":")
    : "Horário atingido. Atualize para confirmar."}</p>;
}

function NotificationFeed({ items }: { items: ContextItem[] }) {
  return (
    <ol className="context-notification-list" aria-label="Notificações">
      {items.map((item, index) => (
        <li key={item.id} data-activity={item.activity} data-priority={item.priority ?? "normal"} data-enter={index < 3 ? index : undefined}>
          <span className="context-timeline-node" aria-hidden="true" />
          <article>
            {item.priority === "important" ? (
              <span className="context-notification-priority"><CircleAlert aria-hidden="true" /> Importante</span>
            ) : null}
            <h3>{item.title}</h3>
            {item.activity === "timer" && item.timestamp ? <Countdown end={item.timestamp} />
              : item.summary ? <p>{item.summary}</p> : null}
            <ItemMeta item={item} />
          </article>
          <SourceLink item={item} inline />
        </li>
      ))}
    </ol>
  );
}

function StatusMessage({ payload }: { payload: ContextPayload }) {
  const isNews = payload.kind === "news";
  const status = payload.status === "ready" || !payload.status ? "empty" : payload.status;
  const loading = status === "loading";
  const error = status === "error";
  const Icon = loading ? Radio : error ? CircleAlert : isNews ? Newspaper : Bell;
  const title = loading ? (isNews ? "Buscando notícias" : "Carregando notificações")
    : error ? (isNews ? "Não foi possível carregar as notícias" : "Não foi possível carregar as notificações")
    : isNews ? "Nenhuma notícia disponível" : "Nenhuma notificação disponível";
  return (
    <section className="context-feedback" data-status={status} role="status">
      <span className="context-feedback-icon"><Icon aria-hidden="true" /></span>
      <h3>{title}</h3>
      {payload.message ? <p>{payload.message}</p> : null}
    </section>
  );
}

export function ContextSurface({ payload, onClose, kinds, onSelectKind }: ContextSurfaceProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const backdropDown = useRef(false);
  const visible = payload !== null;
  const scroll = useRef<HTMLDivElement>(null);
  const offsets = useRef({ news: 0, notifications: 0 });
  const kind = payload?.kind;

  // A combined request shares the dialog and focus, not the reading position.
  useLayoutEffect(() => {
    if (!kind) offsets.current = { news: 0, notifications: 0 };
    else if (scroll.current) scroll.current.scrollTop = offsets.current[kind];
  }, [kind]);

  function select(next: ContextKind) {
    if (!kind || next === kind) return;
    offsets.current[kind] = scroll.current?.scrollTop ?? 0;
    onSelectKind?.(next);
  }

  useEffect(() => {
    const el = dialog.current;
    if (!visible || !el) return;
    const opener = document.activeElement;
    if (!el.open) el.showModal();
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      if (el.open) el.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [visible]);

  if (!payload) return null;

  const isNews = payload.kind === "news";
  const isReady = (!payload.status || payload.status === "ready") && payload.items.length > 0;
  const important = !isNews && isReady && payload.items.some((item) => item.priority === "important");
  const count = payload.items.length;
  const counter = isReady ? String(count).padStart(2, "0") : null;
  const announcedCount = isReady ? isNews ? (count === 1 ? "Uma notícia encontrada" : `${count} notícias encontradas`)
    : (count === 1 ? "Uma notificação encontrada" : `${count} notificações encontradas`) : "";
  const Icon = isNews ? Newspaper : Bell;
  const combined = kinds?.includes("news") && kinds.includes("notifications") && onSelectKind;

  function handleBackdropDown(event: PointerEvent<HTMLDialogElement>) {
    backdropDown.current = event.target === event.currentTarget;
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (backdropDown.current && event.target === event.currentTarget) onClose();
    backdropDown.current = false;
  }

  return (
    <dialog ref={dialog} className="context-surface" data-testid="context-surface"
      data-kind={payload.kind} data-ready={isReady || undefined} data-variant={important ? "priority" : isNews && payload.items.length > 1 ? "brief" : "compact"}
      aria-labelledby={`${id}-title`} aria-modal="true"
      onPointerDown={handleBackdropDown} onClick={handleBackdropClick}
      onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="context-sheet">
        <header className="context-heading">
          <div className="context-heading-icon"><Icon aria-hidden="true" /></div>
          <div className="context-heading-copy">
            <div className="context-eyebrow">{isNews ? "Sala de notícias" : "Central de avisos"}
              {payload.simulated ? <span className="context-demo">Simulação</span> : null}
            </div>
            <h2 id={`${id}-title`}>{payload.title}</h2>
          </div>
          {counter ? <span className="context-counter" aria-hidden="true">{counter}</span> : null}
          <button ref={closeButton} className="context-close" type="button" onClick={onClose}
            title="Fechar (Esc)" aria-label="Fechar painel"><X aria-hidden="true" /></button>
        </header>
        {combined ? (
          <div className="context-kind-switch" role="group" aria-label="Tipo de resultado">
            <button type="button" aria-pressed={isNews} onClick={() => select("news")}>
              <Newspaper aria-hidden="true" /> Notícias
            </button>
            <button type="button" aria-pressed={!isNews} onClick={() => select("notifications")}>
              <Bell aria-hidden="true" /> Notificações
            </button>
          </div>
        ) : null}
        <span className="context-sr" aria-live="polite" aria-atomic="true">{announcedCount}</span>
        <div ref={scroll} className="context-scroll" tabIndex={0} role="region" aria-label="Resultados"
          aria-busy={payload.status === "loading" || undefined}>
          {isReady && payload.message ? <p className="context-scope">{payload.message}</p> : null}
          {isReady
            ? isNews ? <NewsBrief items={payload.items} /> : <NotificationFeed items={payload.items} />
            : <StatusMessage payload={payload} />}
        </div>
      </div>
    </dialog>
  );
}

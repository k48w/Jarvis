import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity, Aperture, AudioLines, Bot, ChevronDown, ChevronRight, Command, FileCode2,
  Focus, Globe, History, Maximize2, Menu, MessageSquare, Minimize2, Plus,
  SlidersHorizontal, Smartphone, Terminal, Volume2, VolumeX, X, Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ConversationSummary } from "./bridge";

export type WorkspaceView = "core" | "agents" | "routines" | "terminal" | "diff" | "browser";

const areas: Record<WorkspaceView, { label: string; icon: LucideIcon }> = {
  core: { label: "Conversa", icon: MessageSquare },
  agents: { label: "Agentes", icon: Bot },
  routines: { label: "Skills e Rotinas", icon: Zap },
  terminal: { label: "Terminal", icon: Terminal },
  diff: { label: "Alterações", icon: FileCode2 },
  browser: { label: "Navegador", icon: Globe },
};

export function WorkspaceChrome({
  view, drawer, preview, immersive, muted, fullscreen, bubbles, hasBrowser,
  title, recent, activeConversationId, onSelectConversation, onView, onNew, onHistory, onSettings, onMobile, onPalette, onMute,
  onFullscreen, onImmersive, onCloseBrowser, onLanding, controls, onOverlayChange,
}: {
  view: WorkspaceView;
  drawer: string;
  preview: boolean;
  immersive: boolean;
  muted: boolean;
  fullscreen: boolean;
  bubbles: Partial<Record<WorkspaceView, number>>;
  hasBrowser: boolean;
  title: string;
  recent: ConversationSummary[];
  activeConversationId: string;
  onSelectConversation: (id: string) => void;
  onView: (view: WorkspaceView) => void;
  onNew: () => void;
  onHistory: () => void;
  onSettings: () => void;
  onMobile: () => void;
  onPalette: () => void;
  onMute: () => void;
  onFullscreen: () => void;
  onImmersive: () => void;
  onCloseBrowser: () => void;
  onLanding: () => void;
  controls?: ReactNode;
  onOverlayChange?: (open: boolean) => void;
}) {
  const [popover, setPopover] = useState<"navigation" | "system" | null>(null);
  const navigationButton = useRef<HTMLButtonElement>(null);
  const systemButton = useRef<HTMLButtonElement>(null);
  const navigationPanel = useRef<HTMLElement>(null);
  const systemPanel = useRef<HTMLElement>(null);
  const overlayChange = useRef(onOverlayChange);
  overlayChange.current = onOverlayChange;
  const fullscreenLabel = fullscreen ? "Sair da tela cheia" : "Tela cheia";
  const immersiveLabel = immersive ? "Sair do modo imersivo" : "Modo imersivo";
  const soundLabel = muted ? "Ativar som" : "Silenciar";

  useEffect(() => { overlayChange.current?.(popover !== null); }, [popover]);
  useEffect(() => () => { overlayChange.current?.(false); }, []);
  useEffect(() => {
    if (immersive || drawer !== "none") setPopover(null);
  }, [immersive, drawer]);

  useEffect(() => {
    if (!popover) return;
    const button = popover === "navigation" ? navigationButton : systemButton;
    const panel = popover === "navigation" ? navigationPanel : systemPanel;
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!panel.current?.contains(event.target) && !button.current?.contains(event.target)) setPopover(null);
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setPopover(null); button.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", keyboard);
    };
  }, [popover]);

  const navigate = (action: () => void) => {
    setPopover(null);
    action();
  };
  const railRow = (key: WorkspaceView) => {
    const { label, icon: Icon } = areas[key];
    return (
      <div className="rail-row" key={key}>
        <button type="button" className="rail-link" title={label} aria-label={label}
          aria-current={view === key ? "page" : undefined} onClick={() => navigate(() => onView(key))}>
          <Icon aria-hidden="true" /><span>{label}</span>
          {!!bubbles[key] && <small>{bubbles[key]}</small>}
        </button>
        {key === "browser" && <button type="button" className="rail-close" title="Fechar navegador" aria-label="Fechar aba navegador"
          onClick={() => navigate(onCloseBrowser)}><X /></button>}
      </div>
    );
  };

  return (
    <>
      <header className="cockpit-header">
        {!immersive && (
          <div className="chrome-origin">
            <button type="button" ref={navigationButton} className="chrome-nav-trigger" aria-expanded={popover === "navigation"}
              aria-controls="jarvis-navigation" aria-label={popover === "navigation" ? "Fechar navegação" : "Abrir navegação"}
              title="Navegação" onClick={() => setPopover((p) => p === "navigation" ? null : "navigation")}>
              {popover === "navigation" ? <X /> : <Menu />}
            </button>
            <button type="button" className="chrome-brand-button" aria-label="Voltar à conversa" title="Voltar à conversa"
              onClick={() => navigate(() => onView("core"))}>
              <Aperture aria-hidden="true" /><strong>J.A.R.V.I.S.</strong>
            </button>
            {view !== "core" && <span className="chrome-section"><span aria-hidden="true">/</span>{areas[view].label}</span>}
            {view === "core" && title && title !== "Nova conversa" && <span className="chrome-section chrome-title" title={title}><span aria-hidden="true">/</span>{title}</span>}
          </div>
        )}
        {!immersive && preview && <span className="cockpit-preview" title="Sem IA ou acesso real ao Windows"><i />Prévia do app</span>}
        <nav className="cockpit-actions" aria-label="Controles da janela">
          {!immersive && <>
            <button className="chrome-top-new" type="button" title="Nova conversa" aria-label="Nova conversa" onClick={() => navigate(onNew)}><Plus /></button>
            <button type="button" className="cockpit-command" title="Paleta de comandos (Ctrl+K)" aria-label="Paleta de comandos"
              onClick={() => navigate(onPalette)}><Command /><kbd>Ctrl K</kbd></button>
            <button type="button" ref={systemButton} className="chrome-system-trigger" title="Estado do sistema"
              aria-label="Estado do sistema" aria-expanded={popover === "system"} aria-controls="jarvis-system"
              onClick={() => setPopover((p) => p === "system" ? null : "system")}><Activity /><ChevronDown className="disclosure-caret" /></button>
          </>}
          <button type="button" title={immersiveLabel} aria-label={immersiveLabel} aria-pressed={immersive}
            onClick={() => navigate(onImmersive)}><Focus /></button>
          {immersive && <>
            <button type="button" title={soundLabel} aria-label={soundLabel} onClick={onMute}>{muted ? <VolumeX /> : <Volume2 />}</button>
            <button type="button" title={fullscreenLabel + " (F11)"} aria-label={fullscreenLabel} aria-pressed={fullscreen} onClick={onFullscreen}>{fullscreen ? <Minimize2 /> : <Maximize2 />}</button>
            <button type="button" title="Ajustes" aria-label="Ajustes" aria-expanded={drawer === "settings"} onClick={onSettings}><SlidersHorizontal /></button>
          </>}
        </nav>
      </header>
      {!immersive && popover === "navigation" && (
        <aside ref={navigationPanel} id="jarvis-navigation" className="cockpit-rail chrome-popover" aria-label="Navegação do JARVIS">
          <div className="popup-nav-head"><span>ESPAÇO DE TRABALHO</span><button type="button" aria-label="Nova conversa pelo menu" title="Nova conversa" onClick={() => navigate(onNew)}><Plus /></button></div>
          <nav className="rail-navigation" aria-label="Áreas de trabalho">
            <div className="rail-group">
              {(["core", "agents", "routines", "terminal"] as const).map(railRow)}
              {!!bubbles.diff && railRow("diff")}
              {hasBrowser && railRow("browser")}
            </div>
            <div className="rail-group">
              <small className="rail-group-label">Sistema</small>
              <button type="button" className="rail-link" title="Conversas, projetos e memória" aria-label="Histórico da conversa" aria-expanded={drawer === "history"} onClick={() => navigate(onHistory)}><History /><span>Histórico</span></button>
              <button type="button" className="rail-link" title="Conectar celular" aria-label="Conectar celular" onClick={() => navigate(onMobile)}><Smartphone /><span>Conectar celular</span></button>
              <button type="button" className="rail-link" title="Ajustes" aria-label="Ajustes" aria-expanded={drawer === "settings"} onClick={() => navigate(onSettings)}><SlidersHorizontal /><span>Ajustes</span></button>
            </div>
            {recent.length > 0 && (
              <div className="rail-group rail-recents">
                <small className="rail-group-label">Conversas recentes</small>
                {recent.map((c) => <button key={c.id} type="button" className="rail-recent"
                  aria-current={view === "core" && activeConversationId === c.id ? "true" : undefined}
                  title={c.title} onClick={() => navigate(() => onSelectConversation(c.id))}><MessageSquare aria-hidden="true" /><span>{c.title}</span></button>)}
              </div>
            )}
          </nav>
          <div className="rail-footer">
            <span className="rail-runtime"><Activity aria-hidden="true" /><span>{preview ? "Prévia local" : "Aplicativo desktop"}</span></span>
            {preview && <button type="button" className="rail-site" title="Voltar ao site de apresentação" aria-label="Voltar ao site de apresentação" onClick={() => navigate(onLanding)}><Globe /></button>}
          </div>
        </aside>
      )}
      {!immersive && popover === "system" && (
        <section ref={systemPanel} className="chrome-popover chrome-system-panel" id="jarvis-system" aria-label="Estado do sistema">
          <div className="popup-nav-head"><span>SISTEMA</span><Activity aria-hidden="true" /></div>
          {controls}
          <div className="chrome-system-actions">
            <button type="button" className="rail-link" aria-label={soundLabel} onClick={onMute}>{muted ? <VolumeX /> : <Volume2 />}<span>{soundLabel}</span></button>
            <button type="button" className="rail-link" title={fullscreenLabel + " (F11)"} aria-label={fullscreenLabel} aria-pressed={fullscreen} onClick={() => navigate(onFullscreen)}>
              {fullscreen ? <Minimize2 /> : <Maximize2 />}<span>{fullscreenLabel}</span>
            </button>
            <button type="button" className="rail-link" aria-label="Ajustes" onClick={() => navigate(onSettings)}><SlidersHorizontal /><span>Ajustes</span></button>
          </div>
        </section>
      )}
    </>
  );
}

export function CoreSidebar({
  children, status, connection, wakeWord, muted, preview, onConfigure, mascot,
}: {
  children: ReactNode;
  status: string;
  connection: string;
  wakeWord: boolean;
  muted: boolean;
  preview: boolean;
  onConfigure: () => void;
  mascot?: ReactNode;
}) {
  const [details, setDetails] = useState(false);
  const detailsRoot = useRef<HTMLDivElement>(null);
  const detailsButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!details) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !detailsRoot.current?.contains(event.target)) setDetails(false);
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setDetails(false); detailsButton.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", keyboard);
    };
  }, [details]);

  return (
    <aside className="core-sidebar" aria-label="Painel do núcleo">
      <div className="core-viewport">{children}</div>
      <div ref={detailsRoot} className="core-status-anchor">
        <button ref={detailsButton} type="button" className="core-status-trigger" aria-label="Detalhes do núcleo"
          aria-expanded={details} aria-controls="core-readout-popover" onClick={() => setDetails((open) => !open)}>
          <i aria-hidden="true" /><span role="status">{status}</span><ChevronDown aria-hidden="true" />
        </button>
        {details && (
          <section id="core-readout-popover" className="core-details chrome-popover" aria-label="Detalhes do núcleo">
            <div className="popup-nav-head"><span>NÚCLEO</span><Activity aria-hidden="true" /></div>
            <div className="core-readout">
              <div><Activity aria-hidden="true" /><span>Estado</span><strong>{status}</strong></div>
              <div><AudioLines aria-hidden="true" /><span>Comando de voz</span><strong>{preview ? "Somente desktop" : wakeWord ? "Ativo" : "Desativado"}</strong></div>
              <div>{muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}<span>Áudio</span><strong>{muted ? "Silenciado" : "Ativo"}</strong></div>
            </div>
            <button type="button" className="core-configure" title={connection} onClick={() => { setDetails(false); onConfigure(); }}><span>{connection}</span><ChevronRight aria-hidden="true" /></button>
          </section>
        )}
      </div>
      {mascot && <div className="core-mascot-dock">{mascot}</div>}
    </aside>
  );
}

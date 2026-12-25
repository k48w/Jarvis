import type { ReactNode } from "react";
import {
  Activity, Aperture, AudioLines, Bot, ChevronRight, Command, FileCode2,
  Focus, Globe, History, Maximize2, MessageSquare, Minimize2, Plus,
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
  onFullscreen, onImmersive, onCloseBrowser, onLanding, controls,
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
}) {
  const fullscreenLabel = fullscreen ? "Sair da tela cheia" : "Tela cheia";
  const immersiveLabel = immersive ? "Sair do modo imersivo" : "Modo imersivo";
  const soundLabel = muted ? "Ativar som" : "Silenciar";

  const railRow = (key: WorkspaceView) => {
    const { label, icon: Icon } = areas[key];
    return (
      <div className="rail-row" key={key}>
        <button type="button" className="rail-link" title={label}
          aria-current={view === key ? "page" : undefined} onClick={() => onView(key)}>
          <Icon aria-hidden="true" /><span>{label}</span>
          {!!bubbles[key] && <small>{bubbles[key]}</small>}
        </button>
        {key === "browser" && (
          <button type="button" className="rail-close" title="Fechar navegador" aria-label="Fechar aba navegador" onClick={onCloseBrowser}><X /></button>
        )}
      </div>
    );
  };

  return (
    <>
      {!immersive && (
        <aside className="cockpit-rail" aria-label="Navegação do JARVIS">
          <div className="cockpit-brand">
            <span className="cockpit-brandmark"><Aperture aria-hidden="true" /></span>
            <div><strong>JARVIS</strong><small>Área de trabalho</small></div>
          </div>
          <nav className="rail-navigation" aria-label="Áreas de trabalho">
            <button type="button" className="rail-new" onClick={onNew} title="Nova conversa"><Plus /><span>Nova conversa</span></button>
            <div className="rail-group">
              <small className="rail-group-label">Workspace</small>
              {(["core", "agents", "routines", "terminal"] as const).map(railRow)}
              {!!bubbles.diff && railRow("diff")}
              {hasBrowser && railRow("browser")}
            </div>
            <div className="rail-group">
              <small className="rail-group-label">Sistema</small>
              <button type="button" className="rail-link" title="Conversas, projetos e memória" aria-label="Histórico da conversa" aria-expanded={drawer === "history"} onClick={onHistory}><History /><span>Histórico</span></button>
              <button type="button" className="rail-link" title="Conectar celular" onClick={onMobile}><Smartphone /><span>Conectar celular</span></button>
              <button type="button" className="rail-link" title="Ajustes" aria-expanded={drawer === "settings"} onClick={onSettings}><SlidersHorizontal /><span>Ajustes</span></button>
            </div>
            {recent.length > 0 && (
              <div className="rail-group rail-recents">
                <small className="rail-group-label">Conversas recentes</small>
                {recent.map((c) => <button key={c.id} type="button" className="rail-recent"
                  aria-current={view === "core" && activeConversationId === c.id ? "true" : undefined}
                  title={c.title} onClick={() => onSelectConversation(c.id)}><MessageSquare aria-hidden="true" /><span>{c.title}</span></button>)}
              </div>
            )}
          </nav>
          <div className="rail-footer">
            <span className="rail-runtime"><Activity aria-hidden="true" /><span>{preview ? "Prévia local" : "Aplicativo desktop"}</span></span>
            {preview && <button type="button" className="rail-site" title="Voltar ao site de apresentação" aria-label="Voltar ao site de apresentação" onClick={onLanding}><Globe /></button>}
          </div>
        </aside>
      )}
      <header className="cockpit-header">
        {!immersive && <div className="cockpit-breadcrumb">
          <span className="crumb-workspace">Workspace</span><ChevronRight aria-hidden="true" />
          <strong>{areas[view].label}</strong>
          {view === "core" && title && title !== "Nova conversa" && <><ChevronRight aria-hidden="true" /><span className="crumb-title" title={title}>{title}</span></>}
        </div>}
        {!immersive && preview && <span className="cockpit-preview" title="Sem IA ou acesso real ao Windows"><i />Prévia do app</span>}
        <nav className="cockpit-actions" aria-label="Controles da janela">
          {!immersive && controls}
          {!immersive && <button type="button" className="cockpit-command" title="Paleta de comandos (Ctrl+K)" aria-label="Paleta de comandos" onClick={onPalette}><Command /><kbd>Ctrl K</kbd></button>}
          <button type="button" title={soundLabel} aria-label={soundLabel} onClick={onMute}>{muted ? <VolumeX /> : <Volume2 />}</button>
          <button type="button" title={fullscreenLabel + " (F11)"} aria-label={fullscreenLabel} aria-pressed={fullscreen} onClick={onFullscreen}>{fullscreen ? <Minimize2 /> : <Maximize2 />}</button>
          <button type="button" title={immersiveLabel} aria-label={immersiveLabel} aria-pressed={immersive} onClick={onImmersive}><Focus /></button>
          {immersive && <button type="button" title="Ajustes" aria-label="Ajustes" aria-expanded={drawer === "settings"} onClick={onSettings}><SlidersHorizontal /></button>}
        </nav>
      </header>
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
  return (
    <aside className="core-sidebar" aria-label="Painel do núcleo">
      <div className="core-panel-head">
        <div><span className="console-kicker">MONITOR DO NÚCLEO</span><h2>Núcleo JARVIS</h2></div>
        <Activity className="core-monitor-icon" aria-hidden="true" />
      </div>
      <div className="core-viewport">{children}</div>
      <div className="core-readout">
        <div><Activity aria-hidden="true" /><span>Núcleo</span><strong className="core-readout-state"><i />{status}</strong></div>
        <div><AudioLines aria-hidden="true" /><span>Comando de voz</span><strong>{preview ? "Somente desktop" : wakeWord ? "Ativo" : "Desativado"}</strong></div>
        <div>{muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}<span>Áudio da interface</span><strong>{muted ? "Silenciado" : "Ativo"}</strong></div>
      </div>
      <button type="button" className="core-configure" title={connection} onClick={onConfigure}><span>{connection}</span><ChevronRight aria-hidden="true" /></button>
      {mascot && <div className="core-mascot-dock">{mascot}</div>}
    </aside>
  );
}

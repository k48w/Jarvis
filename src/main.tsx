/**
 * # Cockpit Principal & Orquestrador de Estado React (`src/main.tsx`)
 *
 * Ponto de entrada da interface do **Jarvis**. Gerencia:
 * - O núcleo 3D (`Stage`) e a barra de comando por voz/texto (`dock`).
 * - A navegação entre as abas centrais (`Núcleo`, `Agentes`, `Navegador`, `Alterações`, `Terminal`, `Rotinas`).
 * - Os listeners de eventos em tempo real vindos do Rust (`jarvis:stream-chunk`, `jarvis:tool-call`,
 *   `jarvis:tool-approval-request`, `jarvis:agent-update`, `jarvis:wake-detected`, `jarvis:companion-sync`).
 * - A alternância entre o aplicativo desktop (Tauri v2) e a landing page web (`LandingShowcase`).
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowDown,
  ArrowUp,
  ListTree,
  Bell,
  ClipboardPaste,
  Clock,
  FileCode2,
  FileText,
  Mic,
  Newspaper,
  Paperclip,
  Radio,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Square,
  Upload,
  X,
  Zap,
} from "lucide-react";
import "@fontsource-variable/space-grotesk";
import Stage, { type VisualTheme } from "./Stage";
import { HudOverlay } from "./HudOverlay";
import { UserText } from "./UserText";
import { TurnActivity } from "./TurnActivity";
import { ResponseCard } from "./ResponseCard";
import { ContextSurface } from "./ContextSurface";
import { classifyContextRequests, contextTitle, type ContextKind, type ContextPayload } from "./context-contract";
import { AgentsView, type AgentRun } from "./AgentsView";
import { BrowserView } from "./BrowserView";
import { CommandPalette } from "./CommandPalette";
import { DiffView, type FileDiffRecord } from "./DiffView";
import { TerminalView, type TerminalSession } from "./TerminalView";
import { RoutinesView } from "./RoutinesView";
import { LandingShowcase } from "./LandingShowcase";
import { MascotBuddy, MascotWindow } from "./MascotBuddy";
import { AudioEngine } from "./audio";
import {
  addMemory,
  addProject,
  browserSetVisible,
  cancelAgentTask,
  cancelChat,
  cancelTimer,
  clearApiKey,
  createConversation,
  defaultConfig,
  deleteConversation,
  deleteMemory,
  deleteProject,
  emptyChatGptAuthStatus,
  emptyGoogleAuthStatus,
  getChatgptAuthStatus,
  getConfig,
  getContextSnapshot,
  getConversation,
  getFullscreen,
  getGoogleAuthStatus,
  getKeyStatus,
  importGoogleOauthJson,
  isTauri,
  listActiveTimers,
  listChatgptModels,
  listConversations,
  listElevenlabsVoices,
  listMemories,
  listProjects,
  logoutChatgpt,
  logoutGoogle,
  onAgentSpawned,
  onAgentCompletedSummary,
  appendAssistantNote,
  runTerminalCommand,
  cancelTerminalCommand,
  onTerminalEvent,
  listSkills,
  saveSkill,
  deleteSkill,
  listRoutines,
  createRoutine,
  toggleRoutine,
  deleteRoutine,
  onRoutineTrigger, onRoutinesUpdated, onRoutineError, type RoutineTriggerEvent,
  onScreenCopilotTrigger,
  onCompanionSync,
  onApprovalResolved,
  type SkillItem,
  type RoutineItem,
  onBrowserPanel,
  onChatEvent,
  onFileDiff,
  onMicAutoStop,
  onMicError,
  onMicLevel,
  onScreenPulse,
  onTimerFired,
  onToolApproval,
  onTrayAction,
  onWakeError,
  onWakeLevel,
  onWakeTriggered,
  pickProjectFolder,
  readClipboardContent,
  renameConversation,
  resolveToolApproval,
  revertFileChange,
  saveApiKey,
  saveConfig,
  sendMessage,
  setConversationProject,
  setMascotVisible,
  setNativeWakePaused,
  setNativeWakeWord,
  startAgentTask,
  startChatgptLogin,
  startGoogleLogin,
  startNativeMicRecording,
  stopNativeMicRecording,
  syncMascotState,
  testConnection,
  toggleFullscreen,
  transcribeAudio,
  updateGlobalShortcut,
  type ActiveTimer,
  type AgentRole,
  type AllKeyStatus,
  type AppConfig,
  type ChatGptAuthStatus,
  type ConversationSummary,
  type ElevenLabsVoice,
  type GoogleAuthStatus,
  type KeySlot,
  type MascotActionKind,
  type MemoryItem,
  type PermissionMode,
  type ProjectItem,
  type StoredMessage,
  type ToolApprovalRequest,
  type ToolTrace,
} from "./bridge";
import {
  HistoryDrawer,
  SettingsDrawer,
  type HistoryTab,
  type Quality,
  type SettingsTab,
} from "./Drawers";
import type { CoreState } from "./rhythm";
import {
  audioLevelRef,
  isBrowserSpeechAvailable,
  isHandsFreeStopPhrase,
  listenWithBrowserSpeech,
  MicRecorder,
  SpeechQueue,
  WakeWordMonitor,
} from "./voice";
import { CoreSidebar, WorkspaceChrome, type WorkspaceView } from "./WorkspaceChrome";
import "./style.css";
import "./cockpit.css";
import { Greeting, Projection } from "./Nucleus";
import "./nucleus.css";
import "./reading.css";

const statusLabel: Record<CoreState, string> = {
  idle: "Em repouso",
  listening: "Ouvindo você",
  thinking: "Processando",
  responding: "Respondendo",
  alert: "Alerta ativo",
};

const permissionLabels: Record<PermissionMode, string> = {
  auto: "Permissão Total",
  review: "Revisão Auto",
  safe: "Só Conversa",
};

type ContextSession = {
  requestId: number;
  kinds: ContextKind[];
  activeKind: ContextKind;
  results: Partial<Record<ContextKind, ContextPayload>>;
};

function readLs(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveLs(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

function formatRemaining(endsAt: string): string {
  const diff = Math.max(0, Math.ceil((Date.parse(endsAt) - Date.now()) / 1000));
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function providerLabel(cfg: AppConfig): string {
  switch (cfg.provider) {
    case "gemini":
      return cfg.gemini_auth_mode === "oauth"
        ? `Gemini OAuth · ${cfg.gemini_model}`
        : `Gemini · ${cfg.gemini_model}`;
    case "chatgpt":
      return `ChatGPT OAuth · ${cfg.chatgpt_model}`;
    case "local":
      return `IA Local · ${cfg.local_model}`;
  }
}

interface AttachedImage {
  name: string;
  base64: string;
  mimeType: string;
  previewUrl: string;
}

interface AttachedFile {
  id: string;
  name: string;
  content: string;
  size: number;
  partial?: boolean;
}

async function compressImageBlob(blob: Blob, name: string): Promise<AttachedImage> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Não foi possível ler a imagem anexada."));
      el.src = url;
    });
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas indisponível.");
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.84);
    const base64 = dataUrl.split(",")[1] ?? "";
    return {
      name,
      base64,
      mimeType: "image/jpeg",
      previewUrl: dataUrl,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function extractMascotBubble(text: string): string | null {
  const clean = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[`*_#>\[\]()]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return null;
  const firstSentence = clean.split(/(?<=[.!?])\s+/)[0] ?? clean;
  return firstSentence.length > 108
    ? `${firstSentence.slice(0, 105).trimEnd()}…`
    : firstSentence;
}

function App() {
  const [mode, setMode] = useState<CoreState>("idle");
  const [draft, setDraft] = useState("");
  const [drawer, setDrawer] = useState<"none" | "history" | "settings">("none");
  const [historyTab, setHistoryTab] = useState<HistoryTab>("conversations");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("ai");
  const [immersive, setImmersive] = useState(false);

  const [config, setConfig] = useState<AppConfig>(defaultConfig);
  const [keyStatus, setKeyStatus] = useState<AllKeyStatus>({
    gemini: { configured: false, preview: null },
    google_client_secret: { configured: false, preview: null },
    elevenlabs: { configured: false, preview: null },
  });
  const [chatgptAuth, setChatgptAuth] = useState<ChatGptAuthStatus>(
    emptyChatGptAuthStatus,
  );
  const [chatgptModels, setChatgptModels] = useState<string[]>([]);
  const [googleAuth, setGoogleAuth] = useState<GoogleAuthStatus>(
    emptyGoogleAuthStatus,
  );
  const [elevenVoices, setElevenVoices] = useState<ElevenLabsVoice[]>([]);

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeConvId, setActiveConvId] = useState("");
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [timers, setTimers] = useState<ActiveTimer[]>([]);
  const [, setTimerTick] = useState(0);

  const [streamingText, setStreamingText] = useState("");
  const [outgoing, setOutgoing] = useState<{ conversationId: string; text: string; afterId?: string } | null>(null);
  const threadViewportRef = useRef<HTMLDivElement>(null);
  const turnRef = useRef<string | null>(null);
  const closedTurnRef = useRef<string | null>(null);
  const [interrupted, setInterrupted] = useState<"cancelled" | "error">();
  const [sections, setSections] = useState<string[]>([]);
  const [away, setAway] = useState(false);
  const pinnedToBottomRef = useRef(true);
  const [liveTools, setLiveTools] = useState<ToolTrace[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [approvalQueue,setApprovalQueue]=useState<ToolApprovalRequest[]>([]);
  const pendingApproval=approvalQueue[0] ?? null;
  const approvalDialog = useRef<HTMLDialogElement>(null);
  const [resolving, setResolving] = useState(false);
  const [approvalError, setApprovalError] = useState("");
  useEffect(() => {
    const dialog = approvalDialog.current;
    setApprovalError("");
    if (!dialog || !pendingApproval) return;
    dialog.showModal();
    dialog.focus();
    dialog.scrollTop = 0;
    return () => dialog.close();
  }, [pendingApproval]);
  function forgetApproval(id:string){
    setApprovalQueue(q=>q.filter(item=>item.approvalId!==id));
  }
  const [unsent, setUnsent] = useState<{
    owner: string;
    text: string;
    image: AttachedImage | null;
    files: AttachedFile[];
    reason: string;
  } | null>(null);
  const retryDraft = useRef<Omit<NonNullable<typeof unsent>, "reason"> | null>(null);
  function offerRetry(owner: string, reason: string) {
    const original = retryDraft.current;
    if (original?.owner === owner) {
      setUnsent({ ...original, reason });
      setErrorBanner(reason);
    }
    retryDraft.current = null;
  }
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  useEffect(() => {
    if (unsent && (unsent.owner !== activeConvId || errorBanner !== unsent.reason)) setUnsent(null);
  }, [activeConvId, errorBanner, unsent]);
  const stoppedByUser = interrupted === "cancelled" && !!unsent &&
    unsent.owner === activeConvId && unsent.reason === errorBanner;
  const [noticeDismissed, setNoticeDismissed] = useState(false);

  const [quality, setQuality] = useState<Quality>(() => {
    const v = readLs("quality");
    return v === "Low" || v === "Ultra" ? v : "High";
  });
  const [theme, setTheme] = useState<VisualTheme>(() => {
    const v = readLs("theme");
    return v === "gold" || v === "violet" || v === "crimson" ? v : "cyan";
  });
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
  );
  const [reduced, setReduced] = useState(() =>
    readLs("reduced") === null
      ? matchMedia("(prefers-reduced-motion: reduce)").matches
      : readLs("reduced") === "true",
  );
  const [showLanding, setShowLanding] = useState(() => {
    if (isTauri) return false;
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    return params.get("app") !== "1";
  });
  const [showMascot, setShowMascot] = useState(
    () => readLs("showMascot") !== "false",
  );
  const [volume, setVolume] = useState(() => {
    const n = Number(readLs("volume") ?? 0.55);
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.55;
  });
  const [muted, setMuted] = useState(() => readLs("muted") === "true");
  const [audioError, setAudioError] = useState(false);

  const [workspaceView, setWorkspaceViewState] = useState<WorkspaceView>("core");
  const [chromeOverlayOpen, setChromeOverlayOpen] = useState(false);
  const [contextSession, setContextSession] = useState<ContextSession | null>(null);
  const [agents, setAgents] = useState<AgentRun[]>([]);
  const [fileDiffs, setFileDiffs] = useState<FileDiffRecord[]>([]);
  const [terminalSessions, setTerminalSessions] = useState<TerminalSession[]>(
    [],
  );
  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [routines, setRoutines] = useState<RoutineItem[]>([]);
  const skillsRef = useRef<SkillItem[]>([]);
  skillsRef.current = skills;
  const [browserSessionOpen, setBrowserSessionOpen] = useState(false);
  const [browserUrl, setBrowserUrl] = useState("");
  const [browserTitle, setBrowserTitle] = useState("");
  const [screenPulseKind, setScreenPulseKind] = useState<
    "capture" | "action" | null
  >(null);

  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null);
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mascotBubble, setMascotBubble] = useState<string | null>(null);
  const [mascotReaction, setMascotReaction] = useState<
    "wave" | "cheer" | "alert" | null
  >(null);
  const [wakeMicLevel, setWakeMicLevel] = useState(0);

  const audioRef = useRef<AudioEngine | null>(null);
  const speechRef = useRef<SpeechQueue | null>(null);
  const [preparingMic, setPreparingMic] = useState(false);
  const captureId = useRef(0);
  const micRef = useRef<MicRecorder | null>(null);
  const nativeMicRecordingRef = useRef(false);
  const nativeMicStartRef = useRef<Promise<void> | null>(null);
  const discardingMicRef = useRef(false);
  const browserSpeechRef = useRef<{ stop: () => void } | null>(null);
  const wakeMonitorRef = useRef<WakeWordMonitor | null>(null);
  const wakeGenRef = useRef(0);
  const handsFreeSessionRef = useRef(false);
  const handsFreeTimerRef = useRef<number>(0);
  const mascotClearTimerRef = useRef<number>(0);
  const listeningStopGuardRef = useRef(false);

  const idleTimerRef = useRef<number>(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const modeRef = useRef<CoreState>("idle");
  const activeConvIdRef = useRef("");
  const configRef = useRef<AppConfig>(defaultConfig);
  const keyStatusRef = useRef<AllKeyStatus>(keyStatus);
  const googleAuthRef = useRef<GoogleAuthStatus>(googleAuth);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const themeRef = useRef<VisualTheme>(theme);
  const isStreamingRef = useRef(false);
  const waiting = useRef(new Map<string,RoutineTriggerEvent>());
  const draining = useRef(false);
  const [queueVersion, updateQueue] = useState(0);
  useEffect(() => {
    if (isStreaming || isSpeaking || preparingMic || pendingApproval || contextSession ||
        mode === "listening" || mode === "thinking" || draining.current || !waiting.current.size) return;
    const timer = window.setTimeout(async () => {
      if (isStreamingRef.current || draining.current) return;
      if (modeRef.current === "thinking" || modeRef.current === "listening" ||
          nativeMicRecordingRef.current || micRef.current || browserSpeechRef.current ||
          contextOpenRef.current || !activeConvIdRef.current) {
        updateQueue(n=>n+1);
        return;
      }
      const next=waiting.current.entries().next().value;
      if (!next) return;
      const [key,ev]=next;
      draining.current=true;
      try {
        await submitText(ev.prompt, false, false, null, "background",ev.occurrence);
      } catch(e){ setErrorBanner(String(e)); }
      finally {
        waiting.current.delete(key);
        draining.current=false;
        updateQueue(n=>n+1);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [isStreaming, isSpeaking, preparingMic, pendingApproval, contextSession, mode, queueVersion]);
  const respondingModeRef = useRef<"responding" | "alert">("responding");
  const attachedImageRef = useRef<AttachedImage | null>(null);
  const attachedFilesRef = useRef<AttachedFile[]>([]);
  const workspaceViewRef = useRef<WorkspaceView>("core");
  const contextRequestRef = useRef(0);
  const contextOpenRef = useRef(false);

  modeRef.current = mode;
  activeConvIdRef.current = activeConvId;
  configRef.current = config;
  keyStatusRef.current = keyStatus;
  googleAuthRef.current = googleAuth;
  volumeRef.current = volume;
  mutedRef.current = muted;
  themeRef.current = theme;
  isStreamingRef.current = isStreaming;
  attachedImageRef.current = attachedImage;
  attachedFilesRef.current = attachedFiles;

  function notifyMascot(
    bubble: string | null,
    reaction: "wave" | "cheer" | "alert" | null = null,
  ) {
    window.clearTimeout(mascotClearTimerRef.current);
    setMascotBubble(bubble);
    setMascotReaction(reaction);
    if (bubble || reaction) {
      mascotClearTimerRef.current = window.setTimeout(() => {
        setMascotBubble(null);
        setMascotReaction(null);
      }, 6500);
    }
  }

  function scheduleHandsFreeReopen() {
    window.clearTimeout(handsFreeTimerRef.current);
    if (!configRef.current.hands_free_mode || !handsFreeSessionRef.current) return;
    handsFreeTimerRef.current = window.setTimeout(() => {
      if (
        configRef.current.hands_free_mode &&
        handsFreeSessionRef.current &&
        !isStreamingRef.current &&
        !contextOpenRef.current &&
        !speechRef.current?.isActive() &&
        modeRef.current !== "listening" &&
        modeRef.current !== "thinking"
      ) {
        void toggleListen();
      }
    }, 620);
  }

  function clearIdleTimer() {
    clearTimeout(idleTimerRef.current);
  }

  function scheduleIdle(ms: number) {
    clearIdleTimer();
    idleTimerRef.current = window.setTimeout(() => {
      if (!isStreamingRef.current && !speechRef.current?.isActive()) {
        activate("idle");
      }
    }, ms);
  }

  function activate(next: CoreState, options?: { suppressLoop?: boolean }) {
    clearIdleTimer();
    modeRef.current = next;
    setMode(next);
    audioRef.current ??= new AudioEngine();
    audioRef.current.setLevel(volumeRef.current, mutedRef.current);
    void audioRef.current.cue(next, options).catch(() => setAudioError(true));
  }

  function getSpeechQueue(): SpeechQueue {
    if (!speechRef.current) {
      speechRef.current = new SpeechQueue(
        (playing) => {
          setIsSpeaking(playing);
          if (
            !playing &&
            !isStreamingRef.current &&
            modeRef.current !== "listening" &&
            modeRef.current !== "thinking"
          ) {
            if (configRef.current.hands_free_mode && handsFreeSessionRef.current) {
              scheduleHandsFreeReopen();
            } else {
              scheduleIdle(650);
            }
          }
        },
        (errMsg) => {
          setErrorBanner(`Falha na voz: ${errMsg}`);
        },
      );
    }
    return speechRef.current;
  }

  async function handleAttachFiles(fileList: FileList | File[]) {
    const items = Array.from(fileList);
    if (items.length === 0) return;
    setErrorBanner(null);

    for (const file of items) {
      try {
        if (file.type.startsWith("image/")) {
          const img = await compressImageBlob(file, file.name || "imagem.jpg");
          setAttachedImage(img);
          continue;
        }
        if (file.size > 4_000_000) {
          setErrorBanner(`Arquivo '${file.name}' excede o limite de 4 MB.`);
          continue;
        }
        let content = "";
        let partial = false;
        if (file.name.toLowerCase().endsWith(".pdf")) {
          partial = true;
          const buf = new Uint8Array(await file.arrayBuffer());
          const raw = new TextDecoder("latin1").decode(buf);
          const textMatches = Array.from(raw.matchAll(/\(([^()\\]{3,200})\)/g))
            .map((m) => m[1])
            .filter((s) => /[a-zA-ZÀ-ÿ0-9]{2,}/.test(s))
            .slice(0, 400);
          content = textMatches.length > 0
            ? `[Trechos extraídos do PDF ${file.name}]\n${textMatches.join(" ").slice(0, 18_000)}`
            : `[PDF anexado: ${file.name} (${Math.round(file.size / 1024)} KB) — PDF binário/escaneado sem texto plano extraível]`;
        } else {
          const source = await file.text();
          partial = source.length > 24_000;
          content = source.slice(0, 24_000);
        }
        setAttachedFiles((prev) => [
          ...prev.slice(-3),
          {
            id: crypto.randomUUID(),
            name: file.name,
            content,
            size: file.size,
            partial,
          },
        ]);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : `Erro ao anexar ${file.name}`);
      }
    }
  }

  async function handlePasteClipboard() {
    setErrorBanner(null);
    try {
      const clip = await readClipboardContent();
      if (clip.kind === "image" && clip.imageBase64 && clip.imageMime) {
        setAttachedImage({
          name: "Print do Ctrl+C",
          base64: clip.imageBase64,
          mimeType: clip.imageMime,
          previewUrl: `data:${clip.imageMime};base64,${clip.imageBase64}`,
        });
        notifyMascot("Imagem do Ctrl+C anexada!", "cheer");
      } else if (clip.kind === "text" && clip.text) {
        const original = clip.text;
        const clean = original.slice(0, 24_000);
        setAttachedFiles((prev) => [
          ...prev.slice(-3),
          {
            id: crypto.randomUUID(),
            name: "Texto do Ctrl+C",
            content: clean,
            size: clean.length,
            partial: clean.length < original.length,
          },
        ]);
        notifyMascot("Texto do Ctrl+C anexado!", "cheer");
      } else {
        setErrorBanner("A área de transferência (Ctrl+C) está vazia.");
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleRevertDiff(diff: FileDiffRecord) {
    try {
      const msg = await revertFileChange(diff.id);
      setFileDiffs((prev) =>
        prev.map((d) => (d.id === diff.id ? { ...d, reverted: true } : d)),
      );
      notifyMascot(msg, "cheer");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  }

  function cycleTheme() {
    const order: VisualTheme[] = ["cyan", "gold", "violet", "crimson"];
    const next = order[(order.indexOf(themeRef.current) + 1) % order.length];
    saveLs("theme", next);
    setTheme(next);
    themeRef.current = next;
  }

  function handleMascotQuickAction(action: MascotActionKind) {
    if (action === "listen") {
      void toggleListen();
    } else if (action === "open_chat") {
      setWorkspaceView("core");
      window.setTimeout(() => inputRef.current?.focus(), 60);
    } else if (action === "new_chat") {
      setWorkspaceView("core");
      void startNewConversation();
    } else if (action === "see_screen") {
      void submitText("Olhe minha tela atual e me diga brevemente o que está vendo.", false);
    } else if (action === "toggle_mute") {
      const next = !mutedRef.current;
      saveLs("muted", String(next));
      setMuted(next);
      mutedRef.current = next;
      if (next) speechRef.current?.stop();
    } else if (action === "toggle_wake") {
      const nextWake = !configRef.current.wake_word_enabled;
      void updateAppConfig({ wake_word_enabled: nextWake });
      notifyMascot(
        nextWake ? 'Wake Word "Ei, Jarvis" ativado!' : "Wake Word desativado.",
        nextWake ? "cheer" : null,
      );
    } else if (action === "cycle_theme") {
      cycleTheme();
    } else if (action === "hide") {
      saveLs("showMascot", "false");
      setShowMascot(false);
    }
  }

  async function refreshLists() {
    try {
      const [convs, projs, mems, activeTimers] = await Promise.all([
        listConversations(),
        listProjects(),
        listMemories(),
        listActiveTimers(),
      ]);
      setConversations(convs);
      setProjects(projs);
      setMemories(mems);
      setTimers(activeTimers);
    } catch {
      /* ignore */
    }
  }

  async function loadConversation(id: string) {
    dismissContext();
    if (isStreamingRef.current || micRef.current || nativeMicRecordingRef.current ||
        browserSpeechRef.current || modeRef.current === "thinking") await stopAll();
    const conv = await getConversation(id);
    turnRef.current = null;
    setOutgoing(null);
    setInterrupted(undefined);
    setErrorBanner(null);
    setActiveConvId(conv.id);
    activeConvIdRef.current = conv.id;
    setActiveProjectId(conv.project_id ?? null);
    setMessages(conv.messages);
    setStreamingText("");
    setLiveTools([]);
  }

  async function startNewConversation(projectId?: string | null) {
    dismissContext();
    if (isStreamingRef.current || micRef.current || nativeMicRecordingRef.current ||
        browserSpeechRef.current || modeRef.current === "thinking") await stopAll();
    const conv = await createConversation(undefined, projectId ?? null);
    turnRef.current = null;
    setOutgoing(null);
    setInterrupted(undefined);
    setActiveConvId(conv.id);
    activeConvIdRef.current = conv.id;
    setActiveProjectId(conv.project_id ?? null);
    setMessages([]);
    setStreamingText("");
    setLiveTools([]);
    setAttachedImage(null);
    setAttachedFiles([]);
    setErrorBanner(null);
    await refreshLists();
    inputRef.current?.focus();
  }

  async function handleToggleFullscreen() {
    try {
      const fs = await toggleFullscreen();
      setIsFullscreen(fs);
    } catch {
      /* ignore */
    }
  }

  function discardCapture() {
    ++captureId.current;
    setPreparingMic(false);
    audioLevelRef.current = 0;
    const recognition = browserSpeechRef.current;
    browserSpeechRef.current = null;
    recognition?.stop();
    const recorder = micRef.current;
    micRef.current = null;
    if (recorder) void recorder.stop().catch(() => {});
    if (nativeMicRecordingRef.current) {
      nativeMicRecordingRef.current = false;
      discardingMicRef.current = true;
      void (nativeMicStartRef.current ?? Promise.resolve()).catch(() => {})
        .then(() => stopNativeMicRecording()).catch(() => {})
        .finally(() => { discardingMicRef.current = false; });
    }
  }

  async function stopAll() {
    dismissContext();
    clearIdleTimer();
    window.clearTimeout(handsFreeTimerRef.current);
    handsFreeSessionRef.current = false;
    discardCapture();
    isStreamingRef.current = false;
    setIsStreaming(false);
    getSpeechQueue().stop();
    closedTurnRef.current = activeConvIdRef.current;
    setInterrupted("cancelled");
    offerRetry(activeConvIdRef.current, "Pedido interrompido. Revise as ações antes de repetir.");
    const stopping = turnRef.current;
    setLiveTools([]);
    activate("idle");
    try { await cancelChat(); }
    catch {
      if (turnRef.current === stopping) setErrorBanner("Interrupção sem confirmação. Confira a atividade antes de repetir.");
    }
  }

  function dismissContext(resumeHandsFree = false) {
    if (!contextOpenRef.current) return;
    contextOpenRef.current = false;
    contextRequestRef.current += 1;
    setContextSession(null);
    if (resumeHandsFree) scheduleHandsFreeReopen();
  }

  function setWorkspaceView(next: WorkspaceView | ((current: WorkspaceView) => WorkspaceView)) {
    const current = workspaceViewRef.current;
    const view = typeof next === "function" ? next(current) : next;
    if (view !== current) dismissContext();
    workspaceViewRef.current = view;
    setWorkspaceViewState(view);
  }

  function openContext(kinds: ContextKind[], fromMic: boolean) {
    const requestId = ++contextRequestRef.current;
    const conversationId = activeConvIdRef.current;
    const activeKind = kinds[0];
    if (!activeKind) return;
    contextOpenRef.current = true;
    window.clearTimeout(handsFreeTimerRef.current);
    setDrawer("none");
    setPaletteOpen(false);
    setIsDragOver(false);
    setErrorBanner(null);
    getSpeechQueue().stop();
    discardCapture();
    notifyMascot(null);
    if (fromMic) {
      activate("responding", { suppressLoop: true });
      scheduleIdle(900);
    } else {
      activate("idle");
    }
    setContextSession({ requestId, kinds, activeKind, results: {} });

    // Deliberate one-shot utilities: no text from the model or a tool result
    // is reinterpreted as instructions, and no private alert goes to the LLM.
    for (const kind of kinds) {
      void getContextSnapshot(kind).catch((): ContextPayload => ({
        kind, title: contextTitle(kind), items: [], status: "error", simulated: !isTauri,
        message: "Não consegui carregar agora. Feche o painel e tente de novo.",
      })).then((result) => {
        if (contextRequestRef.current !== requestId ||
          (conversationId && activeConvIdRef.current !== conversationId)) return;
        setContextSession((session) => session?.requestId === requestId
          ? { ...session, results: { ...session.results, [kind]: result } }
          : session);
      });
    }
  }

  async function submitText(
    rawText?: string,
    fromMic = false,
    allowFromThinking = false,
    explicitImage?: { base64: string; mimeType: string } | null,
    source: "interaction" | "background" = "interaction",
    occurrence?: string,
  ) {
    const baseText = (rawText ?? draft).trim();
    const submittedImage = rawText === undefined ? attachedImageRef.current : null;
    const pendingImg = explicitImage ?? submittedImage;
    const pendingFiles = rawText === undefined ? attachedFilesRef.current : [];

    if (!baseText && !pendingImg && pendingFiles.length === 0) return;
    if (
      isStreamingRef.current ||
      (!allowFromThinking && modeRef.current === "thinking")
    ) {
      return;
    }

    if (!fromMic && (nativeMicRecordingRef.current || micRef.current || browserSpeechRef.current)) {
      discardCapture();
      activate("idle");
    }
    if (fromMic && isHandsFreeStopPhrase(baseText)) {
      handsFreeSessionRef.current = false;
      window.clearTimeout(handsFreeTimerRef.current);
      notifyMascot("Descansando, senhor.", "wave");
      activate("idle");
      return;
    }

    if (fromMic && configRef.current.hands_free_mode) {
      handsFreeSessionRef.current = true;
    }

    const kinds = source === "interaction" && !pendingImg && pendingFiles.length === 0
      ? classifyContextRequests(baseText)
      : [];
    if (kinds.length > 0) {
      if (rawText === undefined) setDraft("");
      openContext(kinds, fromMic);
      return;
    }
    if (source === "interaction") dismissContext();

    let finalText = baseText || "Analise o anexo enviado.";
    if (baseText.startsWith("/")) {
      const [rawCmd, ...rest] = baseText.slice(1).trim().split(/\s+/);
      const slug = rawCmd?.toLowerCase();
      const matched = skillsRef.current.find((s) => s.slug === slug);
      if (matched) {
        const extra = rest.join(" ").trim();
        finalText = extra
          ? `${matched.prompt}\n\nContexto adicional do usuário: ${extra}`
          : matched.prompt;
        notifyMascot(`Executando skill /${matched.slug}...`, "cheer");
      }
    }
    if (pendingFiles.length > 0) {
      const filesBlock = pendingFiles
        .map((f) => `\n\n--- Anexo: ${f.name} ---\n${f.content}`)
        .join("");
      finalText += filesBlock;
    }

    let convId = activeConvIdRef.current;
    if (!convId) {
      const conv = await createConversation();
      convId = conv.id;
      setActiveConvId(convId);
      activeConvIdRef.current = convId;
    }

    if (rawText === undefined) {
      setDraft("");
      setAttachedImage(null);
      setAttachedFiles([]);
    }
    setErrorBanner(null);
    const turnId = crypto.randomUUID();
    turnRef.current = turnId;
    retryDraft.current = rawText === undefined
      ? { owner: convId, text: draft, image: submittedImage, files: pendingFiles }
      : null;
    const prior = new Set(messages.map(m => m.id));
    closedTurnRef.current = null;
    setInterrupted(undefined);
    pinnedToBottomRef.current = true;
    setAway(false);
    setOutgoing({ conversationId: convId, text: finalText, afterId: messages.at(-1)?.id });
    setStreamingText("");
    setLiveTools([]);
    respondingModeRef.current = "responding";

    const speech = getSpeechQueue();
    const replyMode = configRef.current.tts_reply_mode ?? "brief";
    const allowThisTurn = replyMode !== "miconly" || fromMic;
    const ttsOn =
      isTauri &&
      configRef.current.tts_engine !== "off" &&
      keyStatusRef.current.elevenlabs.configured &&
      !mutedRef.current &&
      allowThisTurn;
    speech.setBriefOnly(replyMode !== "full");
    speech.setEnabled(ttsOn);
    speech.setLevel(volumeRef.current, mutedRef.current);
    speech.reset();
    if (ttsOn) {
      speech.unlock();
    }

    isStreamingRef.current = true;
    setIsStreaming(true);
    activate("thinking");

    try {
      const imgPayload = pendingImg
        ? { base64: pendingImg.base64, mimeType: pendingImg.mimeType }
        : null;
      const updated = await sendMessage(convId, finalText, imgPayload, occurrence, turnId);
      if (turnRef.current !== turnId || activeConvIdRef.current !== convId) return;
      // A fast reply or agent note can arrive before IPC returns the user-message snapshot.
      const known = new Set(updated.messages.map(m => m.id));
      setMessages(current => [...updated.messages,
        ...current.filter(m => !prior.has(m.id) && !known.has(m.id))]);
      void refreshLists();
    } catch (err) {
      if (turnRef.current !== turnId || closedTurnRef.current === convId) return;
      isStreamingRef.current = false;
      setIsStreaming(false);
      retryDraft.current = null;
      const reason = err instanceof Error ? err.message : String(err);
      if (activeConvIdRef.current === convId) {
        setErrorBanner(reason);
        // Keep only the original editor contents, never the expanded skill prompt.
        if (rawText === undefined && closedTurnRef.current !== convId) {
          setUnsent({ owner: convId, text: draft, image: submittedImage, files: pendingFiles, reason });
        }
      }
      activate("idle");
    } finally {
      if (turnRef.current === turnId) setOutgoing(null);
    }
    if (workspaceView === "core") {
      inputRef.current?.focus();
    }
  }

  async function handleLaunchAgent(role: AgentRole, name: string, task: string) {
    setErrorBanner(null);
    try {
      const agentId = await startAgentTask(role, task, activeConvIdRef.current);
      setAgents((prev) => {
        if (prev.some((a) => a.id === agentId)) return prev;
        return [
          {
            id: agentId,
            role,
            name,
            task,
            status: "running",
            output: "",
            startedAt: Date.now(),
            traces: [],
          },
          ...prev,
        ];
      });
      return agentId;
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
      throw err;
    }
  }

  async function handleCancelAgent(id: string) {
    const update = (stopping: boolean, stopError?: string) => {
      setAgents(prev => prev.map(a => a.id === id && a.status === "running"
        ? { ...a, stopping, stopError } : a));
    };
    update(true);
    try {
      await cancelAgentTask(id);
      // Only the terminal event can distinguish a stop from a simultaneous completion.
    } catch (error) {
      update(false, String(error));
    }
  }

  function handleRemoveAgent(id: string) {
    setAgents((prev) => {
      const next = prev.filter((a) => a.id !== id);
      if (next.length === 0) {
        setWorkspaceView((cur) => (cur === "agents" ? "core" : cur));
      }
      return next;
    });
  }

  function handleSendAgentToCore(agent: AgentRun) {
    setWorkspaceView("core");
    const excerpt = agent.output.slice(0, 2200);
    void submitText(
      `Resumo produzido pelo agente ${agent.name} para a missão "${agent.task}":\n\n${excerpt}\n\nConsolide o ponto principal em uma resposta curta e diga o melhor próximo passo.`,
      false,
    );
  }

  function handleCloseBrowserPanel() {
    void browserSetVisible(false).catch(() => {});
    setBrowserSessionOpen(false);
    setWorkspaceView((cur) => (cur === "browser" ? "core" : cur));
  }

  async function finishMicRecording() {
    if (listeningStopGuardRef.current) return;
    listeningStopGuardRef.current = true;

    const id = captureId.current;
    setPreparingMic(false);
    const useNativeMic = nativeMicRecordingRef.current;
    nativeMicRecordingRef.current = false;
    const recorder = micRef.current;
    micRef.current = null;
    if (!useNativeMic && !recorder) {
      listeningStopGuardRef.current = false;
      return;
    }

    activate("thinking");
    try {
      const { audioBase64, mimeType, hadAudio } = useNativeMic
        ? await stopNativeMicRecording()
        : await recorder!.stop();
      if (id !== captureId.current) return;
      if (!hadAudio) {
        activate("idle");
        listeningStopGuardRef.current = false;
        return;
      }
      const transcript = await transcribeAudio(audioBase64, mimeType);
      if (id !== captureId.current) return;
      const clean = transcript.trim();
      if (clean) {
        listeningStopGuardRef.current = false;
        notifyMascot(`Você: "${clean}"`);
        await submitText(clean, true, true);
        return;
      }
      activate("idle");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (id !== captureId.current) return;
      if (msg.includes("NO_STT_PROVIDER")) {
        setErrorBanner(
          "Configure sua chave da ElevenLabs (Ajustes → Voz) ou Gemini (Ajustes → IA) para usar o microfone.",
        );
      } else {
        setErrorBanner(msg);
      }
      activate("idle");
    } finally {
      if (id === captureId.current) listeningStopGuardRef.current = false;
    }
  }

  async function toggleListen() {
    if (isStreamingRef.current || modeRef.current === "thinking" || contextOpenRef.current || discardingMicRef.current) return;

    if (browserSpeechRef.current || nativeMicRecordingRef.current || micRef.current) {
      if (modeRef.current !== "listening") {
        discardCapture();
        activate("idle");
        return;
      }
      if (browserSpeechRef.current) {
        browserSpeechRef.current.stop();
      } else {
        await finishMicRecording();
      }
      return;
    }

    setErrorBanner(null);
    getSpeechQueue().stop();

    const cfg = configRef.current;
    const ks = keyStatusRef.current;
    const hasCloudStt =
      isTauri &&
      (ks.gemini.configured ||
        googleAuthRef.current.connected ||
        ks.elevenlabs.configured);
    const useBrowserSpeech =
      cfg.stt_engine === "browser" || (!hasCloudStt && isBrowserSpeechAvailable());

    const id = ++captureId.current;
    const started = () => {
      if (id !== captureId.current) return;
      setPreparingMic(false);
      activate("listening");
    };
    if (useBrowserSpeech) {
      if (!isBrowserSpeechAvailable()) {
        setErrorBanner(
          "Reconhecimento do navegador indisponível. Configure sua chave ElevenLabs ou Gemini em Ajustes.",
        );
        return;
      }
      setPreparingMic(true);
      try {
        const session = listenWithBrowserSpeech(started);
        browserSpeechRef.current = session;
        const text = await session.promise;
        if (id !== captureId.current) return;
        setPreparingMic(false);
        browserSpeechRef.current = null;
        if (text) {
          await submitText(text, true);
        } else {
          activate("idle");
        }
      } catch (err) {
        if (id !== captureId.current) return;
        setPreparingMic(false);
        browserSpeechRef.current = null;
        setErrorBanner(err instanceof Error ? err.message : String(err));
        activate("idle");
      }
      return;
    }

    if (!hasCloudStt) {
      setErrorBanner(
        "Configure sua chave da ElevenLabs (Ajustes → Voz) ou Gemini (Ajustes → IA) para usar o microfone.",
      );
      return;
    }

    listeningStopGuardRef.current = false;
    setPreparingMic(true);

    if (isTauri) {
      let starting: Promise<void> | null = null;
      try {
        nativeMicRecordingRef.current = true;
        starting = startNativeMicRecording(cfg.auto_listen_vad, cfg.mic_device_id);
        nativeMicStartRef.current = starting;
        await starting;
        if (nativeMicRecordingRef.current) started();
      } catch (err) {
        if (id !== captureId.current) return;
        setPreparingMic(false);
        if (!nativeMicRecordingRef.current) return;
        nativeMicRecordingRef.current = false;
        setErrorBanner(
          err instanceof Error
            ? `Microfone indisponível: ${err.message}`
            : "Microfone indisponível.",
        );
        activate("idle");
      } finally {
        if (nativeMicStartRef.current === starting) nativeMicStartRef.current = null;
      }
      return;
    }

    const recorder = new MicRecorder();
    micRef.current = recorder;

    try {
      await recorder.start(
        cfg.auto_listen_vad,
        () => {
          void finishMicRecording();
        },
        cfg.mic_device_id,
      );
      if (id !== captureId.current) {
        await recorder.stop().catch(() => {});
        return;
      }
      if (micRef.current === recorder) started();
    } catch (err) {
      if (id !== captureId.current) return;
      setPreparingMic(false);
      micRef.current = null;
      setErrorBanner(
        err instanceof Error
          ? `Microfone indisponível: ${err.message}`
          : "Microfone indisponível.",
      );
      activate("idle");
    }
  }

  async function updateAppConfig(patch: Partial<AppConfig>) {
    const next = { ...configRef.current, ...patch };
    setConfig(next);
    configRef.current = next;
    try {
      const saved = await saveConfig(next);
      setConfig(saved);
      configRef.current = saved;
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  }

  async function cyclePermissionMode() {
    const order: PermissionMode[] = ["auto", "review", "safe"];
    const idx = order.indexOf(config.permission_mode);
    const next = order[(idx + 1) % order.length];
    await updateAppConfig({ permission_mode: next });
  }

  async function handleApproval(approved: boolean, switchToAuto = false) {
    const req = pendingApproval;
    if (!req || resolving) return;
    if (switchToAuto && !window.confirm("Aprovar agora e usar o modo Automático nas próximas ações?")) return;
    setResolving(true);
    setApprovalError("");
    try {
      await resolveToolApproval(req.approvalId, approved);
      forgetApproval(req.approvalId);
    } catch (error) {
      setApprovalError("Sem confirmação. " + String(error));
      return;
    } finally {
      setResolving(false);
    }
    if (switchToAuto) {
      try { await updateAppConfig({ permission_mode: "auto" }); }
      catch (error) { setErrorBanner("Ação aprovada. Falha ao alterar o modo: " + String(error)); }
    }
  }

  async function handleTestVoice() {
    if (mutedRef.current) {
      setErrorBanner(
        "O som do J.A.R.V.I.S. está silenciado. Clique no ícone de alto-falante no topo para ativar.",
      );
      return;
    }
    setErrorBanner(null);
    const speech = getSpeechQueue();
    speech.setBriefOnly(true);
    speech.setEnabled(true);
    speech.setLevel(volumeRef.current, false);
    speech.unlock();
    speech.reset();
    activate("responding", { suppressLoop: true });
    speech.pushDelta("Sistemas do J.A.R.V.I.S. prontos para operar.");
    speech.finish();
  }

  function handleReplayText(text: string) {
    if (!text.trim() || mutedRef.current) return;
    setErrorBanner(null);
    const speech = getSpeechQueue();
    speech.setBriefOnly(configRef.current.tts_reply_mode !== "full");
    speech.setEnabled(true);
    speech.setLevel(volumeRef.current, false);
    speech.unlock();
    speech.reset();
    activate("responding", { suppressLoop: true });
    speech.pushDelta(text);
    speech.finish();
  }

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [
          cfg,
          keys,
          oauthStatus,
          gAuthStatus,
          convs,
          projs,
          mems,
          activeTimers,
          fsNow,
        ] = await Promise.all([
          getConfig(),
          getKeyStatus(),
          getChatgptAuthStatus().catch(() => emptyChatGptAuthStatus),
          getGoogleAuthStatus().catch(() => emptyGoogleAuthStatus),
          listConversations(),
          listProjects().catch(() => []),
          listMemories(),
          listActiveTimers(),
          getFullscreen().catch(() => false),
        ]);
        if (!active) return;
        setConfig(cfg);
        configRef.current = cfg;
        setKeyStatus(keys);
        keyStatusRef.current = keys;
        setChatgptAuth(oauthStatus);
        setGoogleAuth(gAuthStatus);
        googleAuthRef.current = gAuthStatus;
        setProjects(projs);
        setIsFullscreen(fsNow);

        if (oauthStatus.connected) {
          void listChatgptModels()
            .then((m) => {
              if (active) setChatgptModels(m);
            })
            .catch(() => {});
        }
        if (keys.elevenlabs.configured) {
          void listElevenlabsVoices()
            .then((v) => {
              if (active) setElevenVoices(v);
            })
            .catch(() => {});
        }

        setConversations(convs);
        setMemories(mems);
        setTimers(activeTimers);

        if (convs.length > 0) {
          const loaded = await getConversation(convs[0].id);
          if (active) {
            setActiveConvId(loaded.id);
            setActiveProjectId(loaded.project_id ?? null);
            activeConvIdRef.current = loaded.id;
            setMessages(loaded.messages);
          }
        } else {
          const first = await createConversation();
          if (active) {
            setActiveConvId(first.id);
            activeConvIdRef.current = first.id;
            setMessages([]);
            setConversations([
              {
                id: first.id,
                title: first.title,
                updated_at: first.updated_at,
                message_count: 0,
                preview: "",
              },
            ]);
          }
        }
      } catch (err) {
        if (active) {
          setErrorBanner(err instanceof Error ? err.message : String(err));
        }
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    audioRef.current?.setLevel(volume, muted);
    speechRef.current?.setLevel(volume, muted);
  }, [volume, muted]);

  const contextOpen = contextSession !== null;
  useEffect(() => {
    if (workspaceView !== "browser" || drawer !== "none" || immersive || contextOpen || chromeOverlayOpen || paletteOpen) {
      void browserSetVisible(false).catch(() => {});
    }
  }, [workspaceView, drawer, immersive, contextOpen, chromeOverlayOpen, paletteOpen]);

  useEffect(() => {
    if (!isTauri) return;
    void setMascotVisible(showMascot).catch(() => {});
  }, [showMascot]);

  useEffect(() => {
    if (!isTauri || !showMascot) return;
    void syncMascotState({
      mode,
      speaking: isSpeaking,
      theme,
      reduced,
      bubble: mascotBubble,
      reaction: mascotReaction,
      muted,
      wakeWord: config.wake_word_enabled,
    }).catch(() => {});
  }, [
    showMascot,
    mode,
    isSpeaking,
    theme,
    reduced,
    mascotBubble,
    mascotReaction,
    muted,
    config.wake_word_enabled,
  ]);

  useEffect(() => {
    if (!config.wake_word_enabled) {
      wakeMonitorRef.current?.stop();
      wakeMonitorRef.current = null;
      if (isTauri) void setNativeWakeWord(false).catch(() => {});
      setWakeMicLevel(0);
      return;
    }

    if (isTauri) {
      const gen = ++wakeGenRef.current;
      void setNativeWakeWord(true, config.mic_device_id).catch((err) => {
        if (wakeGenRef.current === gen) {
          setErrorBanner(err instanceof Error ? err.message : String(err));
        }
      });
      return () => {
        const offGen = ++wakeGenRef.current;
        void setNativeWakeWord(false)
          .catch(() => {})
          .finally(() => {
            if (wakeGenRef.current === offGen) {
              setWakeMicLevel(0);
            }
          });
      };
    }

    const monitor = new WakeWordMonitor({
      useCloudVad: false,
      deviceId: config.mic_device_id,
      onWake: (inlineCommand) => {
        if (isStreamingRef.current || modeRef.current === "thinking" || contextOpenRef.current) return;
        notifyMascot(
          inlineCommand ? `Ouvido: "${inlineCommand}"` : "Estou ouvindo, senhor!",
          "cheer",
        );
        if (inlineCommand) {
          void submitText(inlineCommand, true);
        } else if (modeRef.current !== "listening") {
          void toggleListen();
        }
      },
      onError: (err) => {
        setErrorBanner(err);
      },
      onLevel: (lvl) => {
        setWakeMicLevel((prev) => prev * 0.55 + lvl * 0.45);
      },
    });
    wakeMonitorRef.current = monitor;
    monitor.start();
    return () => {
      monitor.stop();
      setWakeMicLevel(0);
      if (wakeMonitorRef.current === monitor) {
        wakeMonitorRef.current = null;
      }
    };
  }, [config.wake_word_enabled, config.mic_device_id]);

  useEffect(() => {
    const busyVoice = preparingMic || mode !== "idle" || isStreaming || isSpeaking || contextOpen;
    wakeMonitorRef.current?.setPaused(busyVoice);
    if (isTauri) {
      void setNativeWakePaused(busyVoice).catch(() => {});
    }
  }, [mode, isStreaming, isSpeaking, contextOpen, preparingMic]);

  useEffect(() => {
    if (!isTauri) return;
    let disposed = false;
    const unsubs: Array<() => void> = [];
    const track = (p: Promise<() => void>) => {
      void p.then((fn) => {
        if (disposed) {
          fn();
        } else {
          unsubs.push(fn);
        }
      });
    };

    track(
      onMicLevel((lvl) => {
        audioLevelRef.current = audioLevelRef.current * 0.4 + lvl * 0.6;
      }),
    );

    track(
      onMicAutoStop(() => {
        if (nativeMicRecordingRef.current) {
          void finishMicRecording();
        }
      }),
    );

    track(
      onMicError((err) => {
        setPreparingMic(false);
        nativeMicRecordingRef.current = false;
        if (contextOpenRef.current || discardingMicRef.current) return;
        setErrorBanner(err);
        activate("idle");
      }),
    );

    track(
      onWakeLevel((lvl) => {
        setWakeMicLevel((prev) => prev * 0.5 + lvl * 0.5);
      }),
    );

    track(
      onWakeTriggered(({ command }) => {
        if (isStreamingRef.current || modeRef.current === "thinking" || contextOpenRef.current) return;
        notifyMascot(
          command ? `Ouvido: "${command}"` : "Estou ouvindo, senhor!",
          "cheer",
        );
        if (command) {
          void submitText(command, true);
        } else if (modeRef.current !== "listening") {
          void toggleListen();
        }
      }),
    );

    track(
      onWakeError((err) => {
        setErrorBanner(err);
      }),
    );

    return () => {
      disposed = true;
      for (const fn of unsubs) fn();
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      );
    }, 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (timers.length === 0) return;
    const id = window.setInterval(() => setTimerTick((v) => v + 1), 1000);
    return () => clearInterval(id);
  }, [timers.length]);

  useEffect(() => {
    let disposed = false;
    const unsubs: Array<() => void> = [];
    const safeBind = (p: Promise<() => void>) => {
      void p.then((fn) => {
        if (disposed) {
          fn();
        } else {
          unsubs.push(fn);
        }
      });
    };

    safeBind(
      onAgentCompletedSummary((ev) => {
      if (isTauri && (!ev.owner || ev.owner !== activeConvIdRef.current)) {
        notifyMascot("Missão concluída no painel de agentes.", "cheer");
        return;
      }
      notifyMascot(ev.spokenSummary, "cheer");
      const summaryText = `**Resumo do agente ${ev.agentName}:**\n\n${ev.cardSummary}`;
      setMessages((prev) => [
        ...prev,
        {
          id: `agent-summary-${ev.agentId}`,
          role: "assistant",
          text: summaryText,
          timestamp: new Date().toISOString(),
          mode: "responding",
          tool_events: [],
        } as (typeof messages)[number],
      ]);
      if (activeConvIdRef.current) {
        void appendAssistantNote(activeConvIdRef.current, summaryText)
          .then(() => refreshLists())
          .catch(() => {});
      }
      if (
        isTauri &&
        configRef.current.tts_engine !== "off" &&
        keyStatusRef.current.elevenlabs.configured &&
        !mutedRef.current &&
        !isStreamingRef.current
      ) {
        const speech = getSpeechQueue();
        speech.setEnabled(true);
        speech.setLevel(volumeRef.current, mutedRef.current);
        speech.reset();
        speech.pushDelta(ev.spokenSummary);
        speech.finish();
      }
      }),
    );
    let pulseTimer = 0;

    void listSkills().then(setSkills).catch(() => {});
    void listRoutines().then(setRoutines).catch(() => {});

    safeBind(
      onChatEvent((ev) => {
      if (ev.conversationId.startsWith("agent:")) {
        setAgents((prev) =>
          prev.map((a) => {
            if (a.id !== ev.conversationId || a.status !== "running") return a;
            if (ev.type === "delta") {
              return { ...a, output: a.output + ev.text };
            }
            if (ev.type === "tool_start") {
              const item: ToolTrace = {
                id: ev.id,
                name: ev.name,
                title: ev.title,
                status: "running",
                summary: ev.summary,
              };
              const idx = a.traces.findIndex((t) => t.id === ev.id);
              const traces =
                idx >= 0
                  ? a.traces.map((t, i) => (i === idx ? item : t))
                  : [...a.traces, item];
              return { ...a, traces };
            }
            if (ev.type === "tool_end") {
              return {
                ...a,
                traces: a.traces.map((t) =>
                  t.id === ev.id
                    ? { ...t, title: ev.title, status: ev.status, summary: ev.summary }
                    : t,
                ),
              };
            }
            if (ev.type === "done") {
              notifyMascot(`Agente ${a.name} concluiu a missão!`, "cheer");
              return {
                ...a,
                status: "done",
                output: ev.message.text || a.output,
                traces: ev.message.tool_events.length ? ev.message.tool_events : a.traces,
                finishedAt: Date.now(),
              };
            }
            if (ev.type === "cancelled") {
              return { ...a, status: "cancelled", finishedAt: Date.now() };
            }
            if (ev.type === "error") {
              notifyMascot(`Erro no agente ${a.name}.`, "alert");
              return {
                ...a,
                status: "error",
                error: ev.error,
                finishedAt: Date.now(),
              };
            }
            return a;
          }),
        );
        return;
      }

      if (ev.conversationId !== activeConvIdRef.current) return;
      if ("turnId" in ev && ev.turnId && ev.turnId !== turnRef.current) return;
      if (closedTurnRef.current === ev.conversationId && ev.type !== "model_updated") return;

      if (ev.type === "tool_start") {
        setLiveTools((prev) => {
          const idx = prev.findIndex((t) => t.id === ev.id);
          const item: ToolTrace = {
            id: ev.id,
            name: ev.name,
            title: ev.title,
            status: "running",
            summary: ev.summary,
          };
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = item;
            return copy;
          }
          return [...prev, item];
        });
      } else if (ev.type === "tool_end") {
        setLiveTools(prev => {
          const result: ToolTrace = {
            id: ev.id, name: ev.name, title: ev.title, status: ev.status, summary: ev.summary,
          };
          // A policy refusal can arrive before a start event.
          return prev.some(t => t.id === ev.id)
            ? prev.map(t => t.id === ev.id ? result : t)
            : [...prev, result];
        });
      } else if (ev.type === "mode") {
        if (ev.mode === "alert") {
          respondingModeRef.current = "alert";
          if (modeRef.current === "responding") {
            activate("alert");
          }
        }
      } else if (ev.type === "model_updated") {
        if (ev.provider === "chatgpt") {
          setConfig((prev) => {
            const next = { ...prev, chatgpt_model: ev.model };
            configRef.current = next;
            return next;
          });
        }
      } else if (ev.type === "delta") {
        if (closedTurnRef.current === ev.conversationId) return;
        const speech = getSpeechQueue();
        const ttsOn = speech.isEnabled();
        if (modeRef.current === "thinking") {
          activate(respondingModeRef.current, { suppressLoop: ttsOn });
        }
        setStreamingText((prev) => prev + ev.text);
        if (ttsOn) {
          speech.pushDelta(ev.text);
        }
      } else if (ev.type === "done") {
        closedTurnRef.current = ev.conversationId;
        retryDraft.current = null;
        isStreamingRef.current = false;
        setIsStreaming(false);
        setStreamingText("");
        setLiveTools([]);
        setMessages((prev) => [...prev, ev.message]);
        void refreshLists();

        const targetMode: CoreState =
          ev.message.mode === "alert" || respondingModeRef.current === "alert"
            ? "alert"
            : "responding";

        const snippet = extractMascotBubble(ev.message.text);
        if (snippet) {
          notifyMascot(snippet, targetMode === "alert" ? "alert" : null);
        }

        const speech = getSpeechQueue();
        const ttsOn = speech.isEnabled();
        if (modeRef.current === "thinking") {
          activate(targetMode, { suppressLoop: ttsOn });
        }

        speech.finish();
        if (!speech.isActive()) {
          if (configRef.current.hands_free_mode && handsFreeSessionRef.current) {
            scheduleHandsFreeReopen();
          } else {
            scheduleIdle(targetMode === "alert" ? 4200 : 3400);
          }
        }
      } else if (ev.type === "cancelled") {
        isStreamingRef.current = false;
        setIsStreaming(false);
        closedTurnRef.current = ev.conversationId;
        setInterrupted("cancelled");
        offerRetry(ev.conversationId, "Pedido interrompido. Revise as ações antes de repetir.");
        setLiveTools([]);
        getSpeechQueue().stop();
        activate("idle");
      } else if (ev.type === "error") {
        isStreamingRef.current = false;
        setIsStreaming(false);
        closedTurnRef.current = ev.conversationId;
        setInterrupted("error");
        setLiveTools([]);
        getSpeechQueue().stop();
        setErrorBanner(ev.error);
        offerRetry(ev.conversationId, ev.error);
        notifyMascot("Ocorreu um erro, senhor.", "alert");
        activate("idle");
      }
      }),
    );

    safeBind(
      onToolApproval((req) => {
        setApprovalQueue(q=>q.some(v=>v.approvalId===req.approvalId)?q:[...q,req]);
      }),
    );

    safeBind(
      onTimerFired((ev) => {
      void refreshLists();
      activate("alert", { suppressLoop: false });
      setErrorBanner(`⏰ Timer concluído: ${ev.label}`);
      notifyMascot(`⏰ Timer concluído: ${ev.label}`, "alert");
      if (
        isTauri &&
        configRef.current.tts_engine !== "off" &&
        keyStatusRef.current.elevenlabs.configured &&
        !mutedRef.current
      ) {
        const speech = getSpeechQueue();
        speech.setEnabled(true);
        speech.setLevel(volumeRef.current, mutedRef.current);
        speech.reset();
        speech.pushDelta(`Timer concluído: ${ev.label}.`);
        speech.finish();
      } else {
        scheduleIdle(4500);
      }
      }),
    );

    safeBind(
      onTrayAction((ev) => {
      if (ev.action === "listen") {
        void toggleListen();
      } else if (ev.action === "new_chat") {
        setWorkspaceView("core");
        void startNewConversation();
      } else if (ev.action === "focus_chat") {
        setWorkspaceView("core");
        window.setTimeout(() => inputRef.current?.focus(), 60);
      } else if (ev.action === "see_screen") {
        handleMascotQuickAction("see_screen");
      } else if (ev.action === "toggle_mute") {
        handleMascotQuickAction("toggle_mute");
      } else if (ev.action === "toggle_wake") {
        handleMascotQuickAction("toggle_wake");
      } else if (ev.action === "cycle_theme") {
        handleMascotQuickAction("cycle_theme");
      } else if (ev.action === "hide_mascot") {
        handleMascotQuickAction("hide");
      }
      }),
    );

    safeBind(
      onAgentSpawned((ev) => {
        setAgents((prev) => {
          if (prev.some((a) => a.id === ev.id)) return prev;
          return [
            {
              id: ev.id,
              role: ev.role,
              name: ev.name,
              task: ev.task,
              status: "running",
              output: "",
              startedAt: Date.now(),
              traces: [],
            },
            ...prev,
          ];
        });
      }),
    );

    safeBind(
      onBrowserPanel((ev) => {
        if (ev.open) {
          if (ev.url) setBrowserUrl(ev.url);
          if (ev.title) setBrowserTitle(ev.title);
          setBrowserSessionOpen(true);
          setWorkspaceView("browser");
        } else {
          setBrowserSessionOpen(false);
          setWorkspaceView((cur) => (cur === "browser" ? "core" : cur));
        }
      }),
    );

    safeBind(
      onScreenPulse((ev) => {
        setScreenPulseKind(ev.kind);
        window.clearTimeout(pulseTimer);
        pulseTimer = window.setTimeout(() => setScreenPulseKind(null), 1300);
      }),
    );

    safeBind(
      onFileDiff((ev) => {
        setFileDiffs((prev) => [ev, ...prev].slice(0, 40));
        notifyMascot(`Arquivo atualizado: ${ev.fileName}`, "cheer");
      }),
    );

    safeBind(
      onTerminalEvent((ev) => {
        setTerminalSessions((prev) => {
          if (ev.kind === "start") {
            const next: TerminalSession = {
              id: ev.id,
              command: ev.command ?? "",
              cwd: ev.cwd ?? "",
              running: true,
              lines: [],
            };
            return [...prev.slice(-19), next];
          }
          return prev.map((s) => {
            if (s.id !== ev.id) return s;
            if (ev.kind === "stdout" || ev.kind === "stderr") {
              return {
                ...s,
                lines: [
                  ...s.lines.slice(-400),
                  { kind: ev.kind, text: ev.line ?? "" },
                ],
              };
            }
            if (ev.kind === "exit") {
              return {
                ...s,
                running: false,
                exitCode: ev.exitCode,
                cancelled: ev.cancelled,
              };
            }
            return s;
          });
        });
      }),
    );

    safeBind(
      onRoutineTrigger((ev) => {
        const key=ev.occurrence ?? ev.id;
        if (waiting.current.has(key)) return;
        waiting.current.set(key,ev);
        updateQueue(n=>n+1);
        notifyMascot("Na fila: "+ev.name, "cheer");
        void listRoutines().then(setRoutines).catch(() => {});
      }),
    );
    safeBind(onRoutineError(setErrorBanner));
    safeBind(onRoutinesUpdated(() => void listRoutines().then(setRoutines).catch(() => {})));

    safeBind(
      onScreenCopilotTrigger((ev) => {
        if (!isStreamingRef.current) {
          notifyMascot(
            `Co-Pilot de Tela: mudança de ${ev.deltaPct.toFixed(0)}% detectada`,
            "cheer",
          );
          void submitText(ev.prompt, false, false, {
            base64: ev.imageBase64,
            mimeType: ev.mimeType,
          }, "background");
        }
      }),
    );

    safeBind(
      onCompanionSync((ev) => {
        const targetId = ev.conversationId;
        // Companion turns also deliver deltas, without a local submit.
        if (targetId) {
          turnRef.current = null;
          retryDraft.current = null;
          setOutgoing(null);
          closedTurnRef.current = null;
          setInterrupted(undefined);
          setStreamingText("");
        }
        if (targetId && targetId !== activeConvIdRef.current) {
          dismissContext();
          setActiveConvId(targetId);
          activeConvIdRef.current = targetId;
        }
        if (targetId) {
          void getConversation(targetId)
            .then((conv) => {
              if (activeConvIdRef.current !== targetId || turnRef.current) return;
              setMessages(conv.messages);
              setActiveProjectId(conv.project_id ?? null);
            })
            .catch(() => {});
        }
        void refreshLists();
      }),
    );

    safeBind(
      onApprovalResolved(({approvalId}) => {
        forgetApproval(approvalId);
      }),
    );

    return () => {
      disposed = true;
      for (const fn of unsubs) fn();
      window.clearTimeout(pulseTimer);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (approvalDialog.current?.open || contextOpenRef.current || e.isComposing || e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!e.repeat) setPaletteOpen((prev) => !prev);
        return;
      }
      if (e.key === "Escape") {
        setPaletteOpen(false);
        setDrawer("none");
        setImmersive(false);
      }
    };
    // Capture before the composer, BrowserView and palette interpret Enter.
    const fullscreen = (e: KeyboardEvent) => {
      if (approvalDialog.current?.open || contextOpenRef.current || e.isComposing || e.defaultPrevented) return;
      if (e.key !== "F11" && !(e.altKey && e.key === "Enter")) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) void handleToggleFullscreen();
    };
    window.addEventListener("keydown", fullscreen, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", fullscreen, true);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(
    () => () => {
      contextRequestRef.current += 1;
      contextOpenRef.current = false;
      clearIdleTimer();
      window.clearTimeout(handsFreeTimerRef.current);
      window.clearTimeout(mascotClearTimerRef.current);
      wakeMonitorRef.current?.stop();
      void micRef.current?.stop();
      audioRef.current?.dispose();
      speechRef.current?.dispose();
    },
    [],
  );

  const isProviderConfigured =
    (config.provider === "gemini" &&
      (config.gemini_auth_mode === "oauth"
        ? googleAuth.connected
        : keyStatus.gemini.configured)) ||
    (config.provider === "chatgpt" && chatgptAuth.connected);

  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.role === "assistant");
  const busy = isStreaming || mode === "thinking" || isSpeaking;

  const canReplayVoice =
    isTauri &&
    config.tts_engine !== "off" &&
    keyStatus.elevenlabs.configured &&
    !muted;

  const quickPrompts = [
    { label: "Notícias de hoje", prompt: "Notícias de hoje", icon: Newspaper },
    { label: "Notificações", prompt: "Notificações", icon: Bell },
  ];
  const contextPayload: ContextPayload | null = contextSession
    ? contextSession.results[contextSession.activeKind] ?? {
        kind: contextSession.activeKind,
        title: contextTitle(contextSession.activeKind),
        status: "loading",
        items: [],
        simulated: !isTauri,
      }
    : null;
  const outgoingText = outgoing?.conversationId === activeConvId ? outgoing.text : "";
  const hasThread = messages.length > 0 || !!outgoingText || !!streamingText || isStreaming;
  // Index the final rendered headings only once, without reparsing every delta.
  useLayoutEffect(() => {
    const last = threadViewportRef.current?.querySelector(".response-hud:last-child");
    const titles = last?.querySelectorAll(".reading-prose > :is(h2,h3,h4)");
    setSections(!isStreaming && !streamingText && titles && titles.length > 1
      ? Array.from(titles, h => (h.textContent ?? "").slice(0, 100)) : []);
  }, [messages, isStreaming, !!streamingText, workspaceView, immersive]);

  // Keep the details trigger above the greeting when notices, files or a
  // multiline draft resize the dock. No per-frame geometry reads.
  useLayoutEffect(() => {
    const viewport = threadViewportRef.current;
    const welcome = viewport?.querySelector<HTMLElement>(".console-welcome");
    const workspace = viewport?.closest<HTMLElement>(".workspace");
    if (!workspace || !viewport) return;
    const dock = workspace.querySelector<HTMLElement>(".conversation-bottom");
    if (!welcome && dock) {
      const observer = new ResizeObserver(() => {
        workspace.style.setProperty("--dock-height", dock.offsetHeight + "px");
        if (pinnedToBottomRef.current) viewport.scrollTop = viewport.scrollHeight;
      });
      observer.observe(dock);
      return () => {
        observer.disconnect();
        workspace.style.removeProperty("--dock-height");
      };
    }
    if (!welcome) return;
    const position = () => {
      const gap = workspace.getBoundingClientRect().bottom - welcome.getBoundingClientRect().top;
      workspace.style.setProperty("--greeting-bottom", gap + "px");
    };
    const observer = new ResizeObserver(position);
    observer.observe(viewport);
    observer.observe(welcome);
    position();
    return () => {
      observer.disconnect();
      workspace.style.removeProperty("--greeting-bottom");
    };
  }, [workspaceView, hasThread, immersive, showLanding]);

  const currentTitle = conversations.find((c) => c.id === activeConvId)?.title ?? "";
  const activeProject = projects.find((p) => p.id === activeProjectId);
  const openAiSettings = () => {
    setSettingsTab("ai");
    setDrawer("settings");
  };

  useEffect(() => {
    pinnedToBottomRef.current = true;
    setAway(false);
  }, [activeConvId, workspaceView]);

  useEffect(() => {
    const viewport = threadViewportRef.current;
    if (viewport && pinnedToBottomRef.current) viewport.scrollTop = viewport.scrollHeight;
  }, [messages, outgoingText, streamingText, workspaceView]);

  if (!isTauri && showLanding) {
    return (
      <LandingShowcase
        theme={theme}
        onThemeChange={(t) => {
          saveLs("theme", t);
          setTheme(t);
          themeRef.current = t;
        }}
        onEnterSimulator={() => {
          try {
            window.history.replaceState(null, "", "?app=1");
          } catch {
            /* ignore */
          }
          setShowLanding(false);
        }}
      />
    );
  }

  return (
    <main
      data-state={mode}
      data-theme={theme}
      className={`jarvis-cockpit ${immersive ? "immersive" : ""} ${!isTauri ? "web-preview" : ""}`}
      data-view={workspaceView}
      id={workspaceView === "core" && !immersive ? "nucleus" : undefined}
      data-reading={hasThread || contextOpen || undefined}
      data-speaking={isSpeaking || undefined}
      data-signal={errorBanner && !stoppedByUser ? "error" : preparingMic ? "preparing" : isSpeaking ? "speaking" : mode}
      data-projection={contextPayload?.status === "ready" && contextPayload.items.length
        ? contextPayload.kind : undefined}
      data-context-open={contextOpen || undefined}
      data-reduced={reduced || undefined}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
          if (!contextOpen) setIsDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDragOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        if (!contextOpen && e.dataTransfer?.files?.length) {
          void handleAttachFiles(e.dataTransfer.files);
        }
      }}
    >
      {isDragOver && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-card">
            <Upload />
            <strong>Solte aqui para enviar ao J.A.R.V.I.S.</strong>
            <span>Imagens, prints, código, JSON, TXT ou PDF</span>
          </div>
        </div>
      )}

      <WorkspaceChrome
        view={workspaceView}
        drawer={drawer}
        preview={!isTauri}
        immersive={immersive}
        muted={muted}
        fullscreen={isFullscreen}
        title={currentTitle}
        recent={conversations.filter((c) => c.message_count > 0).slice(0, 5)}
        activeConversationId={activeConvId}
        onOverlayChange={setChromeOverlayOpen}
        onSelectConversation={(id) => {
          setDrawer("none");
          setWorkspaceView("core");
          void loadConversation(id);
        }}
        bubbles={{ agents: agents.filter((a) => a.status === "running").length, diff: fileDiffs.length, terminal: terminalSessions.filter((session) => session.running).length }}
        hasBrowser={browserSessionOpen}
        onView={(view) => {
          if (view === "routines") {
            void listSkills().then(setSkills).catch(() => {});
            void listRoutines().then(setRoutines).catch(() => {});
          }
          setDrawer("none");
          setWorkspaceView(view);
        }}
        onNew={() => {
          setWorkspaceView("core");
          setDrawer("none");
          void startNewConversation();
        }}
        onHistory={() => setDrawer((d) => (d === "history" ? "none" : "history"))}
        onSettings={() => setDrawer((d) => (d === "settings" ? "none" : "settings"))}
        onMobile={() => {
          setSettingsTab("mobile");
          setDrawer((d) => d === "settings" && settingsTab === "mobile" ? "none" : "settings");
        }}
        onPalette={() => setPaletteOpen((prev) => !prev)}
        onMute={() => handleMascotQuickAction("toggle_mute")}
        onFullscreen={() => void handleToggleFullscreen()}
        onImmersive={() => {
          setImmersive(!immersive);
          setDrawer("none");
        }}
        onCloseBrowser={handleCloseBrowserPanel}
        onLanding={() => {
          dismissContext();
          try {
            window.history.replaceState(null, "", window.location.pathname);
          } catch {
            /* ignore */
          }
          setShowLanding(true);
        }}
        controls={<div className="cockpit-live-controls">
          <span className="hud-clock" aria-hidden="true">{clockText}</span>
          {!immersive && (
            <button
              type="button"
              className="mode-pill"
              aria-label="Modo de permissão"
              title="Clique para alternar entre Permissão Total, Revisão Automática e Somente Conversa"
              onClick={() => void cyclePermissionMode()}
            >
              {config.permission_mode === "auto" ? (
                <ShieldCheck />
              ) : config.permission_mode === "review" ? (
                <ShieldAlert />
              ) : (
                <Shield />
              )}
              <span>{permissionLabels[config.permission_mode]}</span>
            </button>
          )}
          {!immersive && (
            <button
              type="button"
              className={config.wake_word_enabled ? "wake-pill active" : "wake-pill"}
              aria-label="Alternar Wake Word Ei, Jarvis"
              aria-pressed={config.wake_word_enabled}
              title={
                config.wake_word_enabled
                  ? 'Wake Word "Ei, Jarvis" ativo · Clique para desativar'
                  : 'Ativar comando de voz "Ei, Jarvis"'
              }
              onClick={() => handleMascotQuickAction("toggle_wake")}
            >
              <Radio />
              <span>Ei, Jarvis</span>
              {config.wake_word_enabled && (
                <i
                  className="wake-level-dot"
                  style={{
                    transform: `scale(${1 + Math.min(1, wakeMicLevel) * 1.1})`,
                    opacity: 0.45 + Math.min(1, wakeMicLevel) * 0.55,
                  }}
                />
              )}
            </button>
          )}
          {!immersive && timers.length > 0 && (
            <div className="timer-pill" title="Timer ativo">
              <Clock />
              <span>
                {timers[0].label} · {formatRemaining(timers[0].ends_at)}
              </span>
              <button
                type="button"
                className="icon-tiny"
                aria-label="Cancelar timer"
                onClick={() =>
                  void cancelTimer(timers[0].id).then(() => refreshLists())
                }
              >
                <X />
              </button>
            </div>
          )}
        </div>}
      />
            {pendingApproval && (
              <dialog ref={approvalDialog} tabIndex={-1} onCancel={e => { e.preventDefault(); void handleApproval(false); }} className="approval-card" role="alertdialog" aria-label="Aprovação de ação">
                <div className="approval-head">
                  <ShieldAlert />
                  <strong>{pendingApproval.title}{approvalQueue.length>1 ? " · 1 de "+approvalQueue.length : ""}</strong>
                </div>
                {pendingApproval.argsSummary && (
                  <code>{pendingApproval.argsSummary}</code>
                )}
                <p>{pendingApproval.description}</p>
                {approvalError && <p role="alert">{approvalError}</p>}
                <div className="approval-actions">
                  <button
                    type="button"
                    className="mini-btn accent"
                    disabled={resolving}
                    onClick={() => void handleApproval(true)}
                  >
                    Aprovar
                  </button>
                  <button
                    type="button"
                    className="mini-btn"
                    disabled={resolving}
                    onClick={() => void handleApproval(false)}
                  >
                    Recusar
                  </button>
                  <button
                    type="button"
                    className="mini-btn"
                    disabled={resolving}
                    onClick={() => void handleApproval(true, true)}
                  >
                    Aprovar e ativar Automático
                  </button>
                </div>
              </dialog>
            )}
      <div className="workspace">
        {immersive ? (
          <section className="observatory" aria-label="Núcleo de plasma">
            <Stage state={mode} quality={quality} theme={theme} reduced={reduced} audioLevel={audioLevelRef} />
            <HudOverlay state={mode} immersive />
            <div className="core-caption"><span role="status"><i />{statusLabel[mode]}</span></div>
          </section>
        ) : workspaceView === "core" && (
          <CoreSidebar
            status={preparingMic ? "Preparando microfone" : isSpeaking ? "Falando" : statusLabel[mode]}
            connection={!isTauri ? "Sem conexão de IA nesta prévia" : config.provider === "local" ? `Configurar IA local · ${config.local_model}` : isProviderConfigured ? providerLabel(config) : "Configurar conexão de IA"}
            preview={!isTauri}
            wakeWord={config.wake_word_enabled}
            muted={muted}
            onConfigure={openAiSettings}
            mascot={!isTauri && showMascot ? (
              <MascotBuddy
                  mode={mode}
                  speaking={isSpeaking}
                  reduced={reduced}
                  audioLevel={audioLevelRef}
                  disabledMic={isStreaming || mode === "thinking"}
                  externalBubble={mascotBubble}
                  externalReaction={mascotReaction}
                  muted={muted}
                  wakeWord={config.wake_word_enabled}
                  onNewChat={() => {
                  setWorkspaceView("core");
                  void startNewConversation();
                }}
                  onToggleMic={() => void toggleListen()}
                  onQuickAction={handleMascotQuickAction}
                />
            ) : null}
          >
            <Stage state={mode} compact={hasThread || contextOpen} quality={quality} theme={theme} reduced={reduced} audioLevel={audioLevelRef} />
            <HudOverlay state={mode} immersive />
            <div className="core-viewport-tag"><span>CORE 01</span><span aria-hidden="true">+</span></div>
          </CoreSidebar>
        )}

        {screenPulseKind && (
          <div className={`screen-scan-overlay ${screenPulseKind}`} aria-hidden="true">
            <div className="screen-scan-beam" />
            <span>
              {screenPulseKind === "capture"
                ? "J.A.R.V.I.S. · ANALISANDO SUA TELA"
                : "J.A.R.V.I.S. · OPERANDO TELA"}
            </span>
          </div>
        )}

        {!immersive && workspaceView === "agents" && (
          <AgentsView
            agents={agents}
            preview={!isTauri}
            error={stoppedByUser ? null : errorBanner}
            onLaunch={handleLaunchAgent}
            onCancel={handleCancelAgent}
            onRemove={handleRemoveAgent}
            onSendToCore={handleSendAgentToCore}
          />
        )}

        {!immersive && workspaceView === "diff" && fileDiffs.length > 0 && (
          <DiffView
            diffs={fileDiffs}
            projectPath={
              activeProjectId
                ? (projects.find((p) => p.id === activeProjectId)?.path ?? null)
                : null
            }
            onRevert={handleRevertDiff}
            onClearAll={() => {
              setFileDiffs([]);
              setWorkspaceView("core");
            }}
          />
        )}

        {!immersive && workspaceView === "terminal" && (
          <TerminalView
            sessions={terminalSessions}
            projectPath={
              activeProjectId
                ? (projects.find((p) => p.id === activeProjectId)?.path ?? null)
                : null
            }
            onRun={async (command, cwd) => {
              await runTerminalCommand(command, cwd);
            }}
            onCancel={async (id) => {
              await cancelTerminalCommand(id);
            }}
            onClear={() => setTerminalSessions([])}
          />
        )}

        {!immersive && workspaceView === "routines" && (
          <RoutinesView
            skills={skills}
            routines={routines}
            onRunPrompt={(prompt) => {
              setWorkspaceView("core");
              void submitText(prompt, false);
            }}
            onSaveSkill={async (slug, name, description, prompt) => {
              await saveSkill(slug, name, description, prompt);
              setSkills(await listSkills());
            }}
            onDeleteSkill={async (idOrSlug) => {
              await deleteSkill(idOrSlug);
              setSkills(await listSkills());
            }}
            onCreateRoutine={async (
              name,
              scheduleKind,
              intervalMinutes,
              dailyHhmm,
              prompt,
            ) => {
              await createRoutine(
                name,
                scheduleKind,
                intervalMinutes,
                dailyHhmm,
                prompt,
              );
              setRoutines(await listRoutines());
            }}
            onToggleRoutine={async (id, enabled) => {
              await toggleRoutine(id, enabled);
              setRoutines(await listRoutines());
            }}
            onDeleteRoutine={async (id) => {
              await deleteRoutine(id);
              setRoutines(await listRoutines());
            }}
          />
        )}

        {!immersive && workspaceView === "browser" && browserSessionOpen && (
          <BrowserView
            initialUrl={browserUrl}
            initialTitle={browserTitle}
            obscured={!!pendingApproval || drawer !== "none" || immersive || contextOpen || chromeOverlayOpen || paletteOpen}
            mode={mode}
            statusText={statusLabel[mode]}
            messages={messages}
            streamingText={streamingText}
            liveTools={liveTools}
            streaming={isStreaming}
            busy={busy}
            draft={draft}
            onDraftChange={setDraft}
            onSend={() => submitText()}
            onStop={stopAll}
            onToggleMic={toggleListen}
            onBackToCore={() => setWorkspaceView("core")}
            onCloseBrowser={handleCloseBrowserPanel}
          />
        )}

        {!immersive && workspaceView === "core" && (
          <section className="conversation" aria-label="Conversa com JARVIS">
            <Projection />
            <div className={hasThread ? "conversation-scroll with-thread" : "conversation-scroll"}
              ref={threadViewportRef}
              role={hasThread ? "region" : undefined}
              tabIndex={hasThread ? 0 : undefined}
              aria-label={hasThread ? "Leitura da conversa" : undefined}
              onScroll={(event) => {
                const el = event.currentTarget;
                pinnedToBottomRef.current = el.scrollHeight - el.clientHeight - el.scrollTop < 48;
                setAway(!pinnedToBottomRef.current);
              }}>
              {hasThread ? (
                <div className="console-thread" aria-label="Mensagens">
                  <h1 className="context-sr">{currentTitle || "Nova conversa"}</h1>
                  {messages.map((message) => (
                    message.role === "user" ? (
                      <article className="thread-user" key={message.id}><span>Você</span><UserText text={message.text} /></article>
                    ) : (
                      <ResponseCard key={message.id} traces={message.tool_events} text={message.text} streaming={false}
                        speaking={isSpeaking && message.id === lastAssistant?.id && !streamingText}
                        canReplay={canReplayVoice} onReplay={() => handleReplayText(message.text)} />
                    )
                  ))}
                  {outgoingText && !messages.some((m, index) => m.role === "user" && m.text === outgoingText && index > messages.findIndex((prev) => prev.id === outgoing?.afterId)) && (
                    <article className="thread-user"><span>Você</span><UserText text={outgoingText} /></article>
                  )}
                  {isStreaming && liveTools.length > 0 && <TurnActivity traces={liveTools} live />}
                  {streamingText ? (
                    <ResponseCard text={streamingText} interrupted={isStreaming ? undefined : interrupted} streaming={isStreaming} speaking={isSpeaking}
                      canReplay={false} onReplay={() => {}} />
                  ) : isStreaming && !liveTools.some(t => t.status === "running") && <p className="thread-wait" role="status"><i />JARVIS está processando…</p>}
                </div>
              ) : (
                <div className="console-welcome">
                  <Greeting />
                  <div className="welcome-prompts" aria-label="Sugestões rápidas">
                    <div>
                      {quickPrompts.map(({ label, prompt, icon: Icon }) => (
                        <button key={prompt} type="button" className="welcome-prompt"
                          disabled={busy} onClick={() => void submitText(prompt)}>
                          <Icon aria-hidden="true" /><span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div className="conversation-bottom">
            {(away || sections.length > 1) && hasThread && !pendingApproval && !contextSession && (
              <div className="read-tools">
                {sections.length > 1 && (
                  <label>
                    <ListTree size={16} aria-hidden />
                    <select aria-label="Ir para seção da última resposta" value="" onChange={e => {
                      const target = threadViewportRef.current?.querySelectorAll<HTMLElement>(
                        ".response-hud:last-child .reading-prose > :is(h2,h3,h4)"
                      )[Number(e.target.value)];
                      if (!target) return;
                      target.tabIndex = -1;
                      target.focus({ preventScroll: true });
                      target.scrollIntoView({ block: "start" });
                    }}>
                      <option value="" disabled>{sections.length} seções</option>
                      {sections.map((title, i) => <option key={i} value={i}>{title}</option>)}
                    </select>
                  </label>
                )}
                {away && <button type="button" className="read-end" onClick={() => {
                  const viewport = threadViewportRef.current;
                  if (viewport) viewport.scrollTop = viewport.scrollHeight;
                  pinnedToBottomRef.current = true;
                  setAway(false);
                  inputRef.current?.focus();
                }}><ArrowDown size={15} /> Ir ao fim</button>}
              </div>
            )}


            {errorBanner && (
              <div className={stoppedByUser ? "notice-pill stopped" : "notice-pill error"} role={stoppedByUser ? "status" : "alert"}>
                <span>{errorBanner}</span>
                {unsent && unsent.owner === activeConvId && unsent.reason === errorBanner && (
                  <button type="button" className="recover-draft"
                    disabled={!!draft || !!attachedImage || !!attachedFiles.length || busy}
                    title={draft || attachedImage || attachedFiles.length ? "Esvazie o campo para recuperar o pedido" : "Restaurar para edição, sem enviar"}
                    onClick={() => {
                      if (activeConvIdRef.current !== unsent.owner) return;
                      setDraft(unsent.text);
                      setAttachedImage(unsent.image);
                      setAttachedFiles(unsent.files);
                      setUnsent(null);
                      setErrorBanner(null);
                      inputRef.current?.focus();
                    }}>
                    {interrupted ? "Editar pedido" : "Recuperar rascunho"}
                  </button>
                )}
                <button
                  type="button"
                  className="icon-tiny"
                  aria-label="Fechar aviso"
                  onClick={() => setErrorBanner(null)}
                >
                  <X />
                </button>
              </div>
            )}

            {!errorBanner &&
              isTauri &&
              !isProviderConfigured &&
              !noticeDismissed && (
                <div className="notice-pill">
                  <button
                    type="button"
                    className="notice-link"
                    onClick={() => {
                      setSettingsTab("ai");
                      setDrawer("settings");
                    }}
                  >
                    Conecte sua conta ChatGPT (OAuth) ou Gemini em Ajustes → IA para começar.
                  </button>
                  <button
                    type="button"
                    className="icon-tiny"
                    aria-label="Dispensar aviso"
                    onClick={() => setNoticeDismissed(true)}
                  >
                    <X />
                  </button>
                </div>
              )}

            <div className="composer" data-expanded={!!attachedImage || attachedFiles.length > 0 || draft.includes("\n") || draft.length > 80 || undefined}>
              {(attachedImage || attachedFiles.length > 0) && (
                <div className="attachment-tray" aria-label="Anexos prontos para enviar">
                  {attachedImage && (
                    <div className="attach-img-chip">
                      <img src={attachedImage.previewUrl} alt={attachedImage.name} />
                      <span title={attachedImage.name}>{attachedImage.name}</span>
                      <button
                        type="button"
                        className="icon-tiny"
                        aria-label="Remover imagem"
                        onClick={() => setAttachedImage(null)}
                      >
                        <X />
                      </button>
                    </div>
                  )}
                  {attachedFiles.map((f) => (
                    <div key={f.id} className="attach-file-chip">
                      <FileText />
                      <span title={f.name}>{f.name}</span>
                      {f.partial && <small title="Apenas o texto extraído será enviado">Texto parcial</small>}
                      <button
                        type="button"
                        className="icon-tiny"
                        aria-label={`Remover ${f.name}`}
                        onClick={() =>
                          setAttachedFiles((prev) => prev.filter((x) => x.id !== f.id))
                        }
                      >
                        <X />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,.txt,.md,.json,.ts,.tsx,.js,.jsx,.rs,.py,.html,.css,.csv,.log,.xml,.yaml,.yml,.toml,.sql,.pdf"
                className="sr-only-input"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleAttachFiles(e.target.files);
                  }
                  e.target.value = "";
                }}
              />

              <form
                onKeyDown={(e) => {
                  if (e.key !== "Escape" || e.nativeEvent.isComposing || (!preparingMic && mode !== "listening")) return;
                  e.preventDefault();
                  e.stopPropagation();
                  discardCapture();
                  activate("idle");
                  inputRef.current?.focus();
                }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitText();
                }}
              >
                <textarea
                  ref={inputRef}
                  aria-label="Mensagem"
                  value={draft}
                  placeholder={preparingMic ? "Preparando microfone…" : mode === "listening" ? "Ouvindo…" : "Fale com o JARVIS…"}
                  maxLength={4000}
                  onChange={(e) => setDraft(e.target.value)}
                  onPaste={(e) => {
                    const items = e.clipboardData?.items;
                    if (!items) return;
                    const imgFiles: File[] = [];
                    for (let i = 0; i < items.length; i++) {
                      if (items[i].type.startsWith("image/")) {
                        const f = items[i].getAsFile();
                        if (f) imgFiles.push(f);
                      }
                    }
                    if (imgFiles.length > 0) {
                      e.preventDefault();
                      void handleAttachFiles(imgFiles);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      void submitText();
                    }
                  }}
                />
                <span className="signal-line" aria-hidden="true" />
                <div className="console-form-footer">
                <div className="form-actions">
                  <button
                    type="button"
                    className="attach-btn"
                    aria-label="Anexar arquivo ou imagem"
                    title="Anexar imagem, código ou PDF (ou arraste na tela)"
                    disabled={isStreaming || mode === "thinking"}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Paperclip />
                  </button>
                  <button
                    type="button"
                    className="attach-btn"
                    aria-label="Colar conteúdo do Ctrl+C"
                    title="Anexar texto ou print atual da área de transferência (Ctrl+C)"
                    disabled={isStreaming || mode === "thinking"}
                    onClick={() => void handlePasteClipboard()}
                  >
                    <ClipboardPaste />
                  </button>
                </div>
                {draft && (
                  <span className="draft-guide" data-limit={draft.length >= 3800 || undefined}>
                    <span>Shift + Enter para quebrar linha</span>
                    <span>{draft.length} / 4000</span>
                  </span>
                )}
                <div className="form-actions">
                  <button
                    type="button"
                    className="mic"
                    aria-label={preparingMic ? "Cancelar microfone" : mode === "listening" ? "Concluir ditado" : "Falar pelo microfone"}
                    title={preparingMic ? "Cancelar microfone" : mode === "listening" ? "Concluir ditado" : "Falar pelo microfone"}
                    aria-pressed={mode === "listening"}
                    disabled={isStreaming || mode === "thinking"}
                    onClick={() => void toggleListen()}
                  >
                    {preparingMic ? <X /> : <Mic />}
                  </button>
                  {busy ? (
                    <button
                      type="button"
                      className="send stop"
                      aria-label="Interromper"
                      title="Interromper resposta"
                      onClick={() => {
                        void stopAll();
                        inputRef.current?.focus();
                      }}
                    >
                      <Square />
                    </button>
                  ) : (
                    <button
                      className="send"
                      aria-label="Enviar"
                      disabled={
                        !draft.trim() && !attachedImage && attachedFiles.length === 0
                      }
                    >
                      <ArrowUp />
                    </button>
                  )}
                </div>
                </div>
              </form>
              {activeProject && <small className="local-note">Projeto: {activeProject.name}</small>}
            </div>
            </div>
          </section>
        )}
      </div>

      {drawer === "history" && (
        <HistoryDrawer
          tab={historyTab}
          onTabChange={setHistoryTab}
          conversations={conversations}
          projects={projects}
          activeConversationId={activeConvId}
          activeProjectId={activeProjectId}
          messages={messages}
          memories={memories.filter(m=>(m.project_id ?? null)===activeProjectId)}
          onSelectConversation={(id) => {
            setWorkspaceView("core");
            void loadConversation(id);
            setDrawer("none");
          }}
          onCreateConversation={(projectId) => {
            setWorkspaceView("core");
            void startNewConversation(projectId ?? null);
            setDrawer("none");
          }}
          onRenameConversation={async (id, title) => {
            await renameConversation(id, title);
            await refreshLists();
          }}
          onDeleteConversation={(id) => {
            void deleteConversation(id).then(async () => {
              const nextList = await listConversations();
              setConversations(nextList);
              if (id === activeConvId) {
                if (nextList.length > 0) {
                  await loadConversation(nextList[0].id);
                } else {
                  await startNewConversation();
                }
              }
            });
          }}
          onSetConversationProject={async (convId, projectId) => {
            const updated = await setConversationProject(convId, projectId);
            if (convId === activeConvIdRef.current) {
              setActiveProjectId(updated.project_id ?? null);
            }
            await refreshLists();
          }}
          onPickAndAddProject={async () => {
            if (!isTauri) return "MANUAL";
            try {
              const folder = await pickProjectFolder();
              if (!folder) return null;
              await addProject(folder);
              await refreshLists();
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : String(err);
            }
          }}
          onAddProjectPath={async (path) => {
            try {
              await addProject(path);
              await refreshLists();
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : String(err);
            }
          }}
          onDeleteProject={async (id) => {
            const purge = window.confirm("Apagar também as memórias deste projeto? Cancelar mantém as memórias. O histórico de conversas será preservado.");
            await deleteProject(id, purge);
            if (activeProjectId === id) {
              setActiveProjectId(null);
            }
            await refreshLists();
          }}
          onAddMemory={async (content) => {
            await addMemory(content,activeProjectId);
            await refreshLists();
          }}
          onQuickPrompt={(prompt) => {
            void submitText(prompt, false);
          }}
          onDeleteMemory={async (id) => {
            await deleteMemory(id);
            await refreshLists();
          }}
          onClose={() => setDrawer("none")}
        />
      )}

      {drawer === "settings" && (
        <SettingsDrawer
          tab={settingsTab}
          onTabChange={setSettingsTab}
          config={config}
          keyStatus={keyStatus}
          chatgptAuth={chatgptAuth}
          chatgptModels={chatgptModels}
          googleAuth={googleAuth}
          elevenVoices={elevenVoices}
          quality={quality}
          theme={theme}
          volume={volume}
          reduced={reduced}
          showMascot={showMascot}
          onUpdateConfig={updateAppConfig}
          onSaveKey={async (slot: KeySlot, value: string) => {
            const next = await saveApiKey(slot, value);
            setKeyStatus(next);
            keyStatusRef.current = next;
          }}
          onClearKey={async (slot: KeySlot) => {
            const next = await clearApiKey(slot);
            setKeyStatus(next);
            keyStatusRef.current = next;
            if (slot === "elevenlabs") {
              setElevenVoices([]);
            }
          }}
          onChatgptLogin={async (forceRegister = false) => {
            try {
              const res = await startChatgptLogin(forceRegister);
              setChatgptAuth(res.status);
              setChatgptModels(res.models);
              if (
                res.selectedModel &&
                res.selectedModel !== configRef.current.chatgpt_model
              ) {
                const updated = {
                  ...configRef.current,
                  chatgpt_model: res.selectedModel,
                };
                setConfig(updated);
                configRef.current = updated;
              }
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : String(err);
            }
          }}
          onChatgptLogout={async (resetRegistration = false) => {
            const next = await logoutChatgpt(resetRegistration);
            setChatgptAuth(next);
            setChatgptModels([]);
          }}
          onRefreshChatgptModels={async () => {
            try {
              const models = await listChatgptModels();
              setChatgptModels(models);
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : String(err);
            }
          }}
          onImportGoogleJson={async (jsonText) => {
            try {
              const res = await importGoogleOauthJson(jsonText);
              setConfig(res.config);
              configRef.current = res.config;
              setKeyStatus(res.keyStatus);
              keyStatusRef.current = res.keyStatus;
              setGoogleAuth(res.googleAuth);
              googleAuthRef.current = res.googleAuth;
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : String(err);
            }
          }}
          onGoogleLogin={async () => {
            try {
              const status = await startGoogleLogin();
              setGoogleAuth(status);
              googleAuthRef.current = status;
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : String(err);
            }
          }}
          onGoogleLogout={async () => {
            const next = await logoutGoogle();
            setGoogleAuth(next);
            googleAuthRef.current = next;
          }}
          onRefreshElevenVoices={async () => {
            try {
              const list = await listElevenlabsVoices();
              setElevenVoices(list);
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : String(err);
            }
          }}
          onTestConnection={testConnection}
          onTestVoice={handleTestVoice}
          onUpdateShortcut={async (shortcut) => {
            try {
              const updated = await updateGlobalShortcut(shortcut);
              setConfig(updated);
              configRef.current = updated;
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : String(err);
            }
          }}
          onQualityChange={(q) => {
            saveLs("quality", q);
            setQuality(q);
          }}
          onThemeChange={(t) => {
            saveLs("theme", t);
            setTheme(t);
          }}
          onVolumeChange={(v) => {
            saveLs("volume", String(v));
            setVolume(v);
          }}
          onReducedChange={(r) => {
            saveLs("reduced", String(r));
            setReduced(r);
          }}
          onShowMascotChange={(v) => {
            saveLs("showMascot", String(v));
            setShowMascot(v);
          }}
          onClose={() => setDrawer("none")}
        />
      )}

      <CommandPalette
        open={paletteOpen}
        wakeEnabled={config.wake_word_enabled}
        muted={muted}
        onClose={() => setPaletteOpen(false)}
        onRunPrompt={(prompt) => {
          setWorkspaceView("core");
          void submitText(prompt, false);
        }}
        onPasteClipboard={() => void handlePasteClipboard()}
        onToggleWake={() => handleMascotQuickAction("toggle_wake")}
        onToggleMute={() => handleMascotQuickAction("toggle_mute")}
        onNewChat={() => {
          setWorkspaceView("core");
          void startNewConversation();
        }}
        onThemeChange={(t) => {
          saveLs("theme", t);
          setTheme(t);
          themeRef.current = t;
        }}
        onToggleFullscreen={() => void handleToggleFullscreen()}
        onOpenSettings={() => setDrawer("settings")}
      />

      <ContextSurface
        payload={contextPayload}
        kinds={contextSession?.kinds}
        onSelectKind={(kind) => setContextSession((session) => session?.kinds.includes(kind)
          ? { ...session, activeKind: kind }
          : session)}
        onClose={() => dismissContext(true)}
      />

      {audioError && <output>Áudio indisponível nesta sessão.</output>}
    </main>
  );
}

const isMascotWindow =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("window") === "mascot";

createRoot(document.getElementById("root")!).render(
  isMascotWindow ? <MascotWindow /> : <App />,
);

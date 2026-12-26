//! # Ponto de Entrada e Comandos Tauri — `main.rs`
//!
//! Inicializa a janela principal do **Jarvis**, a bandeja do sistema (*System Tray*),
//! o atalho global (`Alt+Space`), o agendador de rotinas, o servidor mobile Companion
//! e expõe todos os comandos IPC (`#[tauri::command]`) consumidos pelo frontend em
//! `src/bridge.ts`.
//!
//! ## Mapa dos Módulos Rust (`src-tauri/src/`)
//! - [`config`]: Preferências (`config.json`) e cofre de segredos (Keyring + Windows DPAPI).
//! - [`state`]: Estado compartilhado concorrente (`AppState`, aprovações 2FA, timers, subagentes).
//! - [`llm`]: Streaming de chat, ciclo de ferramentas e subagentes (ChatGPT OAuth, Gemini e IA Local Ollama/LM Studio).
//! - [`tools`]: Catálogo modular (`tools/mod.rs`, `web.rs`, `screen.rs`, `files.rs`, `system.rs`), permissões e automação Win32/DXGI.
//! - [`knowledge`]: Base de Conhecimento Local (RAG em Rust para código, Markdown, PDF, DOCX e XLSX com busca BM25).
//! - [`mcp`]: Cliente nativo Model Context Protocol (Stdio e HTTP JSON-RPC 2.0) com descoberta dinâmica de ferramentas.
//! - [`clipboard_history`]: Monitor leve da área de transferência (`Ctrl+C`) em RAM com filtro automático de segredos.
//! - [`copilot`]: Modo Co-Pilot de Tela com diff visual local em Rust para jogos e debug.
//! - [`updater`]: Verificador e instalador 1-clique de atualizações via GitHub Releases.
//! - [`companion`]: Servidor HTTP/SSE mobile (`companion_ui.html`) com suporte a LAN, Tailscale e Túnel HTTPS.
//! - [`routines`]: Skills (`/comandos`) e agendador de rotinas proativas em background.
//! - [`terminal`]: Executor de terminal interativo com streaming de `stdout`/`stderr`.
//! - [`browser`]: Janela WebView2 acoplada e automação via Chrome DevTools Protocol (CDP).
//! - [`mic`] / [`tts`]: Captura de microfone Win32 `waveIn` + Wake Word com VAD local e síntese ElevenLabs.
//! - [`oauth`] / [`google_oauth`]: Fluxos OAuth 2.0 + PKCE para ChatGPT e Google Cloud.
//! - [`storage`]: Persistência local de conversas, projetos e memórias em JSON.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod browser;
mod clipboard_history;
mod companion;
mod config;
mod context;
mod copilot;
mod google_oauth;
mod knowledge;
mod llm;
mod mcp;
mod mic;
mod oauth;
mod private_store;
mod process_guard;
mod routines;
mod state;
mod storage;
mod sensitive;
mod asset_url;
mod provider;
mod stream;
mod tool_input;
mod terminal;
mod tools;
mod tts;
mod updater;

use chrono::Utc;
use config::{
    clear_api_key as remove_api_key, get_all_key_status, get_api_key, load_config,
    save_api_key as store_api_key, save_config_file, AllKeyStatus, AppConfig, GeminiAuthMode,
    KeySlot, TtsEngine,
};
use google_oauth::GoogleAuthStatus;
use llm::{ConnectionTestResult, ImageAttachment};
use oauth::{ChatGptAuthStatus, ChatGptLoginResult};
use serde::Serialize;
use serde_json::json;
use state::{ActiveTimer, AppState};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use storage::{Conversation, ConversationSummary, MemoryItem, ProjectItem, StoredMessage};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tts::{ElevenLabsVoice, SpeechOutput};
use uuid::Uuid;

const MASCOT_LABEL: &str = "mascot";

#[cfg(windows)]
fn grant_webview_microphone_permission(win: &tauri::WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
        COREWEBVIEW2_PERMISSION_STATE_ALLOW,
    };
    use webview2_com::PermissionRequestedEventHandler;

    let _ = win.with_webview(|wv| unsafe {
        if let Ok(core) = wv.controller().CoreWebView2() {
            let mut token = 0i64;
            let handler = PermissionRequestedEventHandler::create(Box::new(|_sender, args| {
                if let Some(args) = args {
                    let mut kind = COREWEBVIEW2_PERMISSION_KIND(0);
                    if args.PermissionKind(&mut kind).is_ok()
                        && kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE
                    {
                        let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
                    }
                }
                Ok(())
            }));
            let _ = core.add_PermissionRequested(&handler, &mut token);
        }
    });
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn ensure_mascot_window(app: &AppHandle, show: bool) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(MASCOT_LABEL) {
        if show {
            let _ = existing.show();
        } else {
            let _ = existing.hide();
        }
        return Ok(());
    }

    if !show {
        return Ok(());
    }

    let (pos_x, pos_y) = if let Ok(Some(mon)) = app.primary_monitor() {
        let scale = mon.scale_factor();
        let w = mon.size().width as f64 / scale;
        let h = mon.size().height as f64 / scale;
        ((w - 278.0).max(24.0), (h - 310.0).max(24.0))
    } else {
        (1040.0, 500.0)
    };

    let win = tauri::WebviewWindowBuilder::new(
        app,
        MASCOT_LABEL,
        tauri::WebviewUrl::App("index.html?window=mascot".into()),
    )
    .title("J.A.R.V.I.S. Mascote")
    .inner_size(264.0, 272.0)
    .position(pos_x, pos_y)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .focused(false)
    .build()
    .map_err(|e| format!("Falha ao criar janela do mascote: {e}"))?;

    let _ = win.show();
    Ok(())
}

fn toggle_mascot_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(MASCOT_LABEL) {
        let vis = win.is_visible().unwrap_or(false);
        if vis {
            let _ = win.hide();
        } else {
            let _ = win.show();
        }
    } else {
        let _ = ensure_mascot_window(app, true);
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let minimized = win.is_minimized().unwrap_or(false);
        let focused = win.is_focused().unwrap_or(false);
        if visible && !minimized && focused {
            let _ = win.hide();
        } else {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

async fn require_local(window: &tauri::WebviewWindow, state: &AppState) -> Result<(), String> {
    if window.label() != "main"
        || matches!(
            state.config.read().await.permission_mode,
            config::PermissionMode::Safe
        )
    {
        return Err("Ação local bloqueada. Verifique a janela e o modo de permissão.".into());
    }
    Ok(())
}
#[tauri::command]
async fn get_config(state: State<'_, Arc<AppState>>) -> Result<AppConfig, String> {
    Ok(state.config.read().await.clone())
}

#[tauri::command]
async fn save_config(
    state: State<'_, Arc<AppState>>,
    config: AppConfig,
) -> Result<AppConfig, String> {
    let mut next_config = config;
    {
        let current = state.config.read().await;
        next_config.companion_enabled = current.companion_enabled;
        next_config.companion_lan_enabled = current.companion_lan_enabled;
        next_config.companion_external_url = current.companion_external_url.clone();
    }
    save_config_file(&state.data_dir, &next_config)?;
    let normalized = load_config(&state.data_dir);
    let mut guard = state.config.write().await;
    *guard = normalized.clone();
    Ok(normalized)
}

#[tauri::command]
async fn get_key_status(state: State<'_, Arc<AppState>>) -> Result<AllKeyStatus, String> {
    Ok(get_all_key_status(&state.data_dir))
}

#[tauri::command]
async fn save_api_key(
    state: State<'_, Arc<AppState>>,
    slot: KeySlot,
    key: String,
) -> Result<AllKeyStatus, String> {
    store_api_key(&state.data_dir, slot, &key)?;
    Ok(get_all_key_status(&state.data_dir))
}

#[tauri::command]
async fn clear_api_key(
    state: State<'_, Arc<AppState>>,
    slot: KeySlot,
) -> Result<AllKeyStatus, String> {
    remove_api_key(&state.data_dir, slot)?;
    Ok(get_all_key_status(&state.data_dir))
}

#[tauri::command]
async fn test_connection(state: State<'_, Arc<AppState>>) -> Result<ConnectionTestResult, String> {
    Ok(llm::test_provider_connection(&state).await)
}

#[tauri::command]
async fn update_global_shortcut(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    shortcut: String,
) -> Result<AppConfig, String> {
    let next = shortcut.trim().to_string();
    let prev = state.config.read().await.global_shortcut.clone();

    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    if !next.is_empty() {
        if let Err(err) = gs.register(next.as_str()) {
            if !prev.trim().is_empty() {
                let _ = gs.register(prev.as_str());
            }
            return Err(format!(
                "Não foi possível registrar o atalho '{next}': {err}"
            ));
        }
    }

    let mut cfg = state.config.write().await;
    cfg.global_shortcut = next;
    save_config_file(&state.data_dir, &cfg)?;
    Ok(cfg.clone())
}

#[tauri::command]
async fn list_conversations(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<ConversationSummary>, String> {
    storage::list_conversations(&state.data_dir)
}

#[tauri::command]
async fn get_conversation(
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<Conversation, String> {
    storage::get_conversation(&state.data_dir, &id)
}

#[tauri::command]
async fn create_conversation(
    state: State<'_, Arc<AppState>>,
    title: Option<String>,
    project_id: Option<String>,
) -> Result<Conversation, String> {
    let resolved_project = match project_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(pid) => storage::list_projects(&state.data_dir)?
            .into_iter()
            .find(|p| p.id == pid),
        None => None,
    };
    storage::create_conversation(
        &state.data_dir,
        title.as_deref(),
        resolved_project.as_ref().map(|p| p.id.as_str()),
        resolved_project.as_ref().map(|p| p.path.as_str()),
    )
}

#[tauri::command]
async fn set_conversation_project(
    state: State<'_, Arc<AppState>>,
    id: String,
    project_id: Option<String>,
) -> Result<Conversation, String> {
    let resolved_project = match project_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(pid) => storage::list_projects(&state.data_dir)?
            .into_iter()
            .find(|p| p.id == pid),
        None => None,
    };
    storage::set_conversation_project(
        &state.data_dir,
        &id,
        resolved_project.as_ref().map(|p| p.id.as_str()),
        resolved_project.as_ref().map(|p| p.path.as_str()),
    )
}

#[tauri::command]
async fn list_projects(state: State<'_, Arc<AppState>>) -> Result<Vec<ProjectItem>, String> {
    storage::list_projects(&state.data_dir)
}

#[tauri::command]
async fn add_project(
    state: State<'_, Arc<AppState>>,
    path: String,
    name: Option<String>,
) -> Result<ProjectItem, String> {
    let item = storage::add_project(&state.data_dir, &path, name.as_deref())?;
    let auto_sync = {
        let cfg = state.config.read().await;
        cfg.kb_auto_sync_projects && cfg.permission_mode != config::PermissionMode::Safe
    };
    if auto_sync {
        let data_dir = state.data_dir.clone();
        let proj_path = item.path.clone();
        let proj_name = item.name.clone();
        tauri::async_runtime::spawn(async move {
            let _ = tokio::task::spawn_blocking(move || {
                knowledge::index_path(&data_dir, &proj_path, Some(proj_name))
            })
            .await;
        });
    }
    Ok(item)
}

#[tauri::command]
async fn delete_project(
    state: State<'_, Arc<AppState>>,
    id: String,
    purge_memories: Option<bool>,
) -> Result<(), String> {
    storage::delete_project(&state.data_dir, &id, purge_memories.unwrap_or(false))
}

#[tauri::command]
async fn pick_project_folder() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(|| -> Result<Option<String>, String> {
        #[cfg(windows)]
        {
            use windows::Win32::System::Com::{
                CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize,
                CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
            };
            use windows::Win32::UI::Shell::{
                FileOpenDialog, IFileOpenDialog, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS,
                SIGDN_FILESYSPATH,
            };

            unsafe {
                let init_ok = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
                let res = (|| -> Result<Option<String>, String> {
                    let dialog: IFileOpenDialog =
                        CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
                            .map_err(|e| format!("Falha ao abrir seletor de pasta: {e}"))?;
                    let opts = dialog
                        .GetOptions()
                        .map_err(|e| format!("Falha ao configurar seletor: {e}"))?;
                    dialog
                        .SetOptions(opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)
                        .map_err(|e| format!("Falha ao configurar seletor: {e}"))?;
                    if dialog.Show(None).is_err() {
                        return Ok(None); // User cancelled
                    }
                    let item = dialog
                        .GetResult()
                        .map_err(|e| format!("Falha ao ler pasta selecionada: {e}"))?;
                    let pwstr = item
                        .GetDisplayName(SIGDN_FILESYSPATH)
                        .map_err(|e| format!("Falha ao ler caminho da pasta: {e}"))?;
                    let path_str = pwstr.to_string().unwrap_or_default();
                    CoTaskMemFree(Some(pwstr.0 as _));
                    if path_str.trim().is_empty() {
                        Ok(None)
                    } else {
                        Ok(Some(path_str))
                    }
                })();
                if init_ok {
                    CoUninitialize();
                }
                res
            }
        }
        #[cfg(not(windows))]
        {
            Ok(None)
        }
    })
    .await
    .map_err(|e| format!("Falha ao abrir seletor de pasta: {e}"))?
}

#[tauri::command]
async fn toggle_fullscreen(app: AppHandle) -> Result<bool, String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Janela principal não encontrada.".to_string())?;
    let next = !win.is_fullscreen().unwrap_or(false);
    win.set_fullscreen(next)
        .map_err(|e| format!("Falha ao alternar tela cheia: {e}"))?;
    Ok(next)
}

#[tauri::command]
async fn get_fullscreen(app: AppHandle) -> Result<bool, String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Janela principal não encontrada.".to_string())?;
    Ok(win.is_fullscreen().unwrap_or(false))
}

#[tauri::command]
async fn rename_conversation(
    state: State<'_, Arc<AppState>>,
    id: String,
    title: String,
) -> Result<Conversation, String> {
    storage::rename_conversation(&state.data_dir, &id, &title)
}

#[tauri::command]
async fn delete_conversation(state: State<'_, Arc<AppState>>, id: String) -> Result<(), String> {
    storage::delete_conversation(&state.data_dir, &id)
}

#[tauri::command]
async fn list_memories(state: State<'_, Arc<AppState>>) -> Result<Vec<MemoryItem>, String> {
    storage::list_memories(&state.data_dir)
}

#[tauri::command]
async fn add_memory(
    state: State<'_, Arc<AppState>>,
    content: String,
    project_id: Option<String>,
) -> Result<MemoryItem, String> {
    storage::remember(&state.data_dir, &content, project_id)
}

#[tauri::command]
async fn delete_memory(state: State<'_, Arc<AppState>>, id: String) -> Result<(), String> {
    storage::delete_memory(&state.data_dir, &id)
}

pub(crate) async fn dispatch_chat_turn(
    app: AppHandle,
    state_arc: Arc<AppState>,
    conversation_id: String,
    text: String,
    attachment: Option<ImageAttachment>,
    occurrence: Option<String>,
    turn_id: Option<String>,
) -> Result<Conversation, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("Mensagem vazia".to_string());
    }

    // Each pending approval listens to its own cancellation token. A new chat
    // must not dismiss requests owned by independently running agents.
    let stored_text = if attachment.is_some() {
        format!("{trimmed}\n[Captura de tela anexada]")
    } else {
        trimmed.to_string()
    };

    let user_msg = StoredMessage {
        id: Uuid::new_v4().to_string(),
        role: "user".to_string(),
        text: stored_text,
        timestamp: Utc::now().to_rfc3339(),
        mode: None,
        tool_events: Vec::new(),
    };
    let updated_conv = storage::append_message(&state_arc.data_dir, &conversation_id, user_msg)?;

    let (cancel_gen, cancel_rx) = state_arc.begin_chat_cancel().await;

    let conv_id = updated_conv.id.clone();
    let history = updated_conv.messages.clone();
    let project_path = updated_conv.project_path.clone();

    tauri::async_runtime::spawn(async move {
        let result = llm::run_chat_turn(
            &app,
            &state_arc,
            &conv_id,
            &history,
            project_path,
            attachment,
            cancel_rx,
        )
        .await;

        state_arc.finish_chat_cancel(cancel_gen).await;
        let leftover = state_arc
            .cancel_pending_approvals_for_generation(Some(cancel_gen))
            .await;
        for cid in leftover {
            let _ = app.emit(
                "jarvis:approval-resolved",
                json!({ "approvalId": cid, "approved": false }),
            );
        }

        let finish = |status: &str| {
            if let Some(key) = occurrence.as_deref() {
                if routines::finish(&state_arc.data_dir, key, status).is_err() {
                    let _ = app.emit(
                        "jarvis:routine-error",
                        "Falha ao registrar resultado da rotina.",
                    );
                } else {
                    let _ = app.emit("jarvis:routines-updated", ());
                }
            }
        };
        match result {
            Ok((reply_text, response_mode, traces)) => {
                let failed = traces
                    .iter()
                    .any(|t| !matches!(t.status.as_str(), "ok" | "done"));
                let assistant_msg = StoredMessage {
                    id: Uuid::new_v4().to_string(),
                    role: "assistant".to_string(),
                    text: reply_text,
                    timestamp: Utc::now().to_rfc3339(),
                    mode: Some(response_mode),
                    tool_events: traces,
                };
                match storage::append_message(&state_arc.data_dir, &conv_id, assistant_msg.clone())
                {
                    Ok(_) => {
                        finish(if failed { "failed" } else { "done" });
                        let _ = app.emit(
                            "jarvis:chat-event",
                            json!({
                                "type": "done",
                                "turnId": turn_id, "conversationId": conv_id,
                                "message": assistant_msg
                            }),
                        );
                    }
                    Err(e) => {
                        finish("failed");
                        let _ = app.emit(
                            "jarvis:chat-event",
                            json!({
                                "type": "error",
                                "turnId": turn_id, "conversationId": conv_id,
                                "error": e
                            }),
                        );
                    }
                }
            }
            Err(err) if err == "CANCELLED" => {
                finish("cancelled");
                let _ = app.emit(
                    "jarvis:chat-event",
                    json!({
                        "type": "cancelled",
                        "turnId": turn_id, "conversationId": conv_id
                    }),
                );
            }
            Err(err) => {
                finish("failed");
                let _ = app.emit(
                    "jarvis:chat-event",
                    json!({
                        "type": "error",
                        "turnId": turn_id, "conversationId": conv_id,
                        "error": err
                    }),
                );
            }
        }
    });

    Ok(updated_conv)
}

#[tauri::command]
async fn send_message(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    conversation_id: String,
    text: String,
    image_base64: Option<String>,
    image_mime: Option<String>,
    occurrence: Option<String>,
    turn_id: Option<String>,
) -> Result<Conversation, String> {
    let attachment = image_base64
        .map(|b| b.trim().to_string())
        .filter(|b| !b.is_empty())
        .map(|data_base64| ImageAttachment {
            mime_type: image_mime
                .map(|m| m.trim().to_string())
                .filter(|m| !m.is_empty())
                .unwrap_or_else(|| "image/jpeg".to_string()),
            data_base64,
        });

    if let Some(key) = occurrence.as_deref() {
        if attachment.is_some() {
            return Err("Uma rotina agendada não pode incluir anexos.".into());
        }
        routines::claim(&state.data_dir, key, &text)?
    }
    let result = dispatch_chat_turn(
        app,
        Arc::clone(&state),
        conversation_id,
        text,
        attachment,
        occurrence.clone(),
        turn_id,
    )
    .await;
    if result.is_err() {
        if let Some(key) = occurrence.as_deref() {
            routines::finish(&state.data_dir, key, "failed")?
        }
    }
    result
}

#[tauri::command]
async fn cancel_chat(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    state.cancel_active_chat().await;
    Ok(())
}

#[tauri::command]
async fn resolve_tool_approval(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    approval_id: String,
    approved: bool,
) -> Result<(), String> {
    if !state.resolve_approval(&approval_id, approved).await {
        let _ = app.emit("jarvis:approval-resolved", json!({ "approvalId": approval_id, "approved": false }));
        return Err("Esta solicitação não está mais ativa.".into());
    } else {
        let _ = app.emit(
            "jarvis:approval-resolved",
            json!({ "approvalId": approval_id, "approved": approved }),
        );
    }
    Ok(())
}

#[tauri::command]
async fn get_context_snapshot(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    kind: context::ContextKind,
) -> Result<context::ContextPayload, String> {
    if window.label() != "main" {
        return Err("Contexto disponível apenas na janela principal do Jarvis.".to_string());
    }
    Ok(context::get_context_payload(state.inner().as_ref(), kind).await)
}

#[tauri::command]
async fn list_active_timers(state: State<'_, Arc<AppState>>) -> Result<Vec<ActiveTimer>, String> {
    Ok(state.list_active_timers().await)
}

#[tauri::command]
async fn cancel_timer(state: State<'_, Arc<AppState>>, id: String) -> Result<bool, String> {
    Ok(state.cancel_timer_by_id(&id).await)
}

#[tauri::command]
async fn list_elevenlabs_voices(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<ElevenLabsVoice>, String> {
    let key = get_api_key(&state.data_dir, KeySlot::Elevenlabs).ok_or_else(|| {
        "Salve sua chave da ElevenLabs para listar as vozes da conta.".to_string()
    })?;
    tts::list_elevenlabs_voices(&state.http, &key).await
}

#[tauri::command]
async fn synthesize_speech(
    state: State<'_, Arc<AppState>>,
    text: String,
) -> Result<SpeechOutput, String> {
    let cfg = state.config.read().await.clone();
    match cfg.tts_engine {
        TtsEngine::Off => Err("TTS desativado".to_string()),
        TtsEngine::Elevenlabs => {
            let key = get_api_key(&state.data_dir, KeySlot::Elevenlabs).ok_or_else(|| {
                "Chave da ElevenLabs não configurada. Abra Ajustes → Voz para colar sua chave."
                    .to_string()
            })?;
            let bytes = tts::synthesize_elevenlabs_mp3(
                &state.http,
                &state.data_dir,
                &key,
                &text,
                &cfg.elevenlabs_voice_id,
                &cfg.elevenlabs_model_id,
                cfg.tts_rate,
            )
            .await?;
            Ok(tts::encode_speech_output("audio/mpeg", &bytes))
        }
    }
}

#[tauri::command]
async fn transcribe_audio(
    state: State<'_, Arc<AppState>>,
    audio_base64: String,
    mime_type: String,
) -> Result<String, String> {
    llm::transcribe_audio(&state, &audio_base64, &mime_type).await
}

#[tauri::command]
async fn list_microphones() -> Result<Vec<mic::MicDeviceInfo>, String> {
    Ok(tokio::task::spawn_blocking(mic::list_microphones)
        .await
        .unwrap_or_default())
}

#[tauri::command]
async fn start_native_mic_recording(
    app: AppHandle,
    mic_ctrl: State<'_, Arc<mic::MicController>>,
    vad_enabled: bool,
    device_id: Option<String>,
) -> Result<(), String> {
    mic_ctrl.start_recording(app, vad_enabled, device_id)
}

#[tauri::command]
async fn stop_native_mic_recording(
    mic_ctrl: State<'_, Arc<mic::MicController>>,
) -> Result<mic::RecordedAudio, String> {
    let ctrl = Arc::clone(&mic_ctrl);
    tokio::task::spawn_blocking(move || ctrl.stop_recording())
        .await
        .map_err(|e| format!("Falha ao finalizar gravação: {e}"))
}

#[tauri::command]
async fn start_native_mic_test(
    app: AppHandle,
    mic_ctrl: State<'_, Arc<mic::MicController>>,
    device_id: Option<String>,
) -> Result<(), String> {
    mic_ctrl.start_mic_test(app, device_id)
}

#[tauri::command]
async fn stop_native_mic_test(mic_ctrl: State<'_, Arc<mic::MicController>>) -> Result<(), String> {
    mic_ctrl.stop_mic_test();
    Ok(())
}

#[tauri::command]
async fn set_native_wake_word(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    mic_ctrl: State<'_, Arc<mic::MicController>>,
    enabled: bool,
    device_id: Option<String>,
) -> Result<(), String> {
    mic_ctrl.set_wake_word(app, Arc::clone(&state), enabled, device_id)
}

#[tauri::command]
async fn set_native_wake_paused(
    mic_ctrl: State<'_, Arc<mic::MicController>>,
    paused: bool,
) -> Result<(), String> {
    mic_ctrl.set_wake_paused(paused);
    Ok(())
}

#[tauri::command]
async fn get_chatgpt_auth_status(
    state: State<'_, Arc<AppState>>,
) -> Result<ChatGptAuthStatus, String> {
    Ok(oauth::get_auth_status(&state.data_dir))
}

#[tauri::command]
async fn start_chatgpt_login(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    force_register: Option<bool>,
) -> Result<ChatGptLoginResult, String> {
    let (status, models) = oauth::start_chatgpt_login(
        &state.http,
        &state.data_dir,
        force_register.unwrap_or(false),
    )
    .await?;

    show_main_window(&app);

    let mut cfg = state.config.write().await;
    let current = cfg.chatgpt_model.trim().to_string();
    let legacy = current.is_empty() || current == "gpt-5" || current.starts_with("gpt-5.");
    let missing_in_catalog = !models.is_empty() && !models.iter().any(|m| m == &current);
    if legacy || missing_in_catalog {
        cfg.chatgpt_model = oauth::pick_best_chatgpt_model(&models, &[]);
        let _ = save_config_file(&state.data_dir, &cfg);
    }
    let selected_model = cfg.chatgpt_model.clone();
    drop(cfg);

    Ok(ChatGptLoginResult {
        status,
        models,
        selected_model,
    })
}

#[tauri::command]
async fn logout_chatgpt(
    state: State<'_, Arc<AppState>>,
    reset_registration: Option<bool>,
) -> Result<ChatGptAuthStatus, String> {
    oauth::logout_chatgpt(
        &state.http,
        &state.data_dir,
        reset_registration.unwrap_or(false),
    )
    .await
}

#[tauri::command]
async fn list_chatgpt_models(state: State<'_, Arc<AppState>>) -> Result<Vec<String>, String> {
    oauth::list_chatgpt_models(&state.http, &state.data_dir).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GoogleImportResult {
    config: AppConfig,
    key_status: AllKeyStatus,
    google_auth: GoogleAuthStatus,
}

#[tauri::command]
async fn get_google_auth_status(
    state: State<'_, Arc<AppState>>,
) -> Result<GoogleAuthStatus, String> {
    Ok(google_oauth::get_google_auth_status(&state.data_dir))
}

#[tauri::command]
async fn import_google_oauth_json(
    state: State<'_, Arc<AppState>>,
    json_text: String,
) -> Result<GoogleImportResult, String> {
    let (client_id, client_secret, project_id) =
        google_oauth::parse_google_credentials_json(&json_text)?;
    store_api_key(&state.data_dir, KeySlot::GoogleClientSecret, &client_secret)?;

    let mut cfg = state.config.write().await;
    cfg.gemini_auth_mode = GeminiAuthMode::Oauth;
    cfg.google_oauth_client_id = client_id;
    if let Some(pid) = project_id {
        if !pid.trim().is_empty() {
            cfg.google_oauth_project_id = pid;
        }
    }
    save_config_file(&state.data_dir, &cfg)?;
    let updated_cfg = cfg.clone();
    drop(cfg);

    Ok(GoogleImportResult {
        config: updated_cfg,
        key_status: get_all_key_status(&state.data_dir),
        google_auth: google_oauth::get_google_auth_status(&state.data_dir),
    })
}

#[tauri::command]
async fn start_google_login(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<GoogleAuthStatus, String> {
    let cfg = state.config.read().await.clone();
    let client_id = cfg.google_oauth_client_id.trim().to_string();
    if client_id.is_empty() {
        return Err(
            "Informe o OAuth Client ID do Google Cloud (ou importe o arquivo JSON) antes de entrar."
                .to_string(),
        );
    }
    let client_secret =
        get_api_key(&state.data_dir, KeySlot::GoogleClientSecret).ok_or_else(|| {
            "Informe o OAuth Client Secret do Google Cloud (ou importe o arquivo JSON) antes de entrar."
                .to_string()
        })?;
    let project_id = if cfg.google_oauth_project_id.trim().is_empty() {
        None
    } else {
        Some(cfg.google_oauth_project_id.trim().to_string())
    };

    let status = google_oauth::start_google_login(
        &state.http,
        &state.data_dir,
        &client_id,
        &client_secret,
        project_id.as_deref(),
    )
    .await?;

    show_main_window(&app);

    if cfg.gemini_auth_mode != GeminiAuthMode::Oauth {
        let mut guard = state.config.write().await;
        guard.gemini_auth_mode = GeminiAuthMode::Oauth;
        let _ = save_config_file(&state.data_dir, &guard);
    }

    Ok(status)
}

#[tauri::command]
async fn logout_google(state: State<'_, Arc<AppState>>) -> Result<GoogleAuthStatus, String> {
    google_oauth::logout_google(&state.http, &state.data_dir).await
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScreenCaptureOutput {
    data_base64: String,
    mime_type: String,
    width: u32,
    height: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BrowserPageOutput {
    url: String,
    final_url: String,
    title: String,
    text: String,
}

#[tauri::command]
async fn start_agent_task(
    window: tauri::WebviewWindow,
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    role: String,
    task: String,
    conversation_id: Option<String>,
) -> Result<String, String> {
    require_local(&window, &state).await?;

    if let Some(ref id) = conversation_id {
        storage::get_conversation(&state.data_dir, id)?;
    }
    let result =
        llm::spawn_background_agent(&app, &state, &role, None, &task, conversation_id).await?;
    Ok(result.trim_start_matches("ALREADY_RUNNING:").to_owned())
}

#[tauri::command]
async fn cancel_agent_task(
    state: State<'_, Arc<AppState>>,
    agent_id: String,
) -> Result<(), String> {
    let map = state.agent_cancels.lock().await;
    let tx = map.get(&agent_id).ok_or("Esta missão já terminou ou não está disponível.")?;
    tx.send(true).map_err(|_| "Não foi possível sinalizar a interrupção.".to_owned())
}

#[tauri::command]
async fn capture_screen(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
) -> Result<ScreenCaptureOutput, String> {
    require_local(&window, &state).await?;

    let _guard = tools::acquire_screen_capture_guard(&app).await;
    let (width, height, _rw, _rh, data_base64) =
        tokio::task::spawn_blocking(tools::capture_desktop_screen_blocking)
            .await
            .map_err(|e| format!("Falha na tarefa de captura de tela: {e}"))??;
    Ok(ScreenCaptureOutput {
        data_base64,
        mime_type: "image/jpeg".to_string(),
        width,
        height,
    })
}

#[tauri::command]
async fn fetch_browser_page(
    _state: State<'_, Arc<AppState>>,
    url: String,
) -> Result<BrowserPageOutput, String> {
    let (final_parsed, resp) = tools::safe_fetch_url(
        &url,
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        std::time::Duration::from_secs(15),
    )
    .await?;

    if !resp.status().is_success() {
        return Err(format!("O site retornou HTTP {}.", resp.status()));
    }

    let parsed = final_parsed.clone();
    let final_url = final_parsed.to_string();
    let html = resp
        .text()
        .await
        .map_err(|e| format!("Falha ao ler conteúdo da página: {e}"))?;

    let title = regex::Regex::new(r"(?is)<title[^>]*>(.*?)</title>")
        .ok()
        .and_then(|re| re.captures(&html))
        .map(|c| c[1].trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| parsed.host_str().unwrap_or("Página Web").to_string());

    let no_script = regex::Regex::new(
        r"(?is)<(script|style|noscript|svg)[^>]*>.*?</(script|style|noscript|svg)>",
    )
    .map(|re| re.replace_all(&html, " ").into_owned())
    .unwrap_or(html);
    let with_breaks = regex::Regex::new(r"(?i)</(p|div|h1|h2|h3|h4|li|br|tr|section|article)>")
        .map(|re| re.replace_all(&no_script, "\n").into_owned())
        .unwrap_or(no_script);
    let no_tags = regex::Regex::new(r"(?s)<[^>]+>")
        .map(|re| re.replace_all(&with_breaks, " ").into_owned())
        .unwrap_or(with_breaks);

    let decoded = no_tags
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ");

    let mut clean_lines = Vec::new();
    for line in decoded.lines() {
        let collapsed: String = line.split_whitespace().collect::<Vec<_>>().join(" ");
        if collapsed.len() >= 2 {
            clean_lines.push(collapsed);
        }
    }
    let joined = clean_lines.join("\n\n");
    let text: String = joined.chars().take(12_000).collect();

    Ok(BrowserPageOutput {
        url: parsed.to_string(),
        final_url,
        title,
        text,
    })
}

#[tauri::command]
async fn open_native_browser_window(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    _app: AppHandle,
    url: String,
    title: Option<String>,
) -> Result<(), String> {
    require_local(&window, &state).await?;

    let _ = title;
    let parsed = tools::validate_public_http_url(&url).await?;
    open::that(parsed.as_str()).map_err(|e| format!("Falha ao abrir no navegador padrão: {e}"))?;
    Ok(())
}

#[tauri::command]
async fn browser_sync_bounds(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
    initial_url: Option<String>,
) -> Result<browser::BrowserStatus, String> {
    browser::sync_bounds(&app, x, y, width, height, visible, initial_url.as_deref()).await
}

#[tauri::command]
async fn browser_set_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    browser::set_visible(&app, visible).await
}

#[tauri::command]
async fn browser_status(app: AppHandle) -> Result<browser::BrowserStatus, String> {
    browser::get_status(&app).await
}

#[tauri::command]
async fn browser_inspect_live(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    show_overlay: Option<bool>,
) -> Result<browser::BrowserInspectResult, String> {
    require_local(&window, &state).await?;

    browser::inspect_page(&app, show_overlay.unwrap_or(false)).await
}

#[tauri::command]
async fn browser_navigate(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    url: String,
) -> Result<browser::BrowserInspectResult, String> {
    require_local(&window, &state).await?;

    browser::navigate(&app, &url).await
}

#[tauri::command]
async fn browser_snapshot(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    show_overlay: Option<bool>,
) -> Result<browser::BrowserSnapshot, String> {
    require_local(&window, &state).await?;

    browser::capture_snapshot(&app, show_overlay.unwrap_or(false)).await
}

#[tauri::command]
async fn browser_back(app: AppHandle) -> Result<browser::BrowserStatus, String> {
    browser::go_back(&app).await
}

#[tauri::command]
async fn browser_forward(app: AppHandle) -> Result<browser::BrowserStatus, String> {
    browser::go_forward(&app).await
}

#[tauri::command]
async fn browser_reload(app: AppHandle) -> Result<browser::BrowserStatus, String> {
    browser::reload(&app).await
}

#[tauri::command]
async fn browser_click(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    element_id: Option<u32>,
    text: Option<String>,
    x: Option<f64>,
    y: Option<f64>,
    show_overlay: Option<bool>,
) -> Result<browser::BrowserInspectResult, String> {
    require_local(&window, &state).await?;

    let _ = browser::click(&app, element_id, text.as_deref(), x, y).await?;
    browser::inspect_page(&app, show_overlay.unwrap_or(false)).await
}

#[tauri::command]
async fn browser_type(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    text: String,
    element_id: Option<u32>,
    target_label: Option<String>,
    clear_first: Option<bool>,
    press_enter: Option<bool>,
    show_overlay: Option<bool>,
) -> Result<browser::BrowserInspectResult, String> {
    require_local(&window, &state).await?;

    let _ = browser::type_text(
        &app,
        &text,
        element_id,
        target_label.as_deref(),
        clear_first.unwrap_or(false),
        press_enter.unwrap_or(false),
    )
    .await?;
    browser::inspect_page(&app, show_overlay.unwrap_or(false)).await
}

#[tauri::command]
async fn browser_scroll(
    app: AppHandle,
    direction: String,
    amount: Option<i32>,
    show_overlay: Option<bool>,
) -> Result<browser::BrowserInspectResult, String> {
    let _ = browser::scroll_page(&app, &direction, amount).await?;
    browser::inspect_page(&app, show_overlay.unwrap_or(false)).await
}

#[tauri::command]
async fn browser_press_key(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    key: String,
    show_overlay: Option<bool>,
) -> Result<browser::BrowserInspectResult, String> {
    require_local(&window, &state).await?;

    let _ = browser::press_key(&app, &key).await?;
    browser::inspect_page(&app, show_overlay.unwrap_or(false)).await
}

#[tauri::command]
async fn read_clipboard_content(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
) -> Result<tools::ClipboardContent, String> {
    require_local(&window, &state).await?;

    tokio::task::spawn_blocking(tools::read_clipboard_blocking)
        .await
        .map_err(|e| format!("Falha ao ler área de transferência: {e}"))?
}

#[tauri::command]
async fn revert_file_change(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<String, String> {
    require_local(&window, &state).await?;
    let dir = state.data_dir.clone();
    tokio::task::spawn_blocking(move || tools::changes::restore(&dir, &id))
        .await
        .map_err(|e| format!("Falha ao reverter arquivo: {e}"))?
}

#[tauri::command]
async fn set_mascot_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    ensure_mascot_window(&app, visible)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn sync_mascot_state(
    app: AppHandle,
    mode: String,
    speaking: bool,
    theme: String,
    reduced: bool,
    bubble: Option<String>,
    reaction: Option<String>,
    muted: Option<bool>,
    wake_word: Option<bool>,
) -> Result<(), String> {
    let _ = app.emit_to(
        MASCOT_LABEL,
        "jarvis:mascot-state",
        json!({
            "mode": mode,
            "speaking": speaking,
            "theme": theme,
            "reduced": reduced,
            "bubble": bubble,
            "reaction": reaction,
            "muted": muted.unwrap_or(false),
            "wakeWord": wake_word.unwrap_or(false),
        }),
    );
    Ok(())
}

#[tauri::command]
async fn mascot_action(app: AppHandle, action: String) -> Result<(), String> {
    match action.as_str() {
        "listen" => {
            let _ = app.emit_to("main", "jarvis:tray-action", json!({ "action": "listen" }));
        }
        "open_chat" => {
            show_main_window(&app);
            let _ = app.emit_to(
                "main",
                "jarvis:tray-action",
                json!({ "action": "focus_chat" }),
            );
        }
        "new_chat" => {
            show_main_window(&app);
            let _ = app.emit_to(
                "main",
                "jarvis:tray-action",
                json!({ "action": "new_chat" }),
            );
        }
        "see_screen" => {
            let _ = app.emit_to(
                "main",
                "jarvis:tray-action",
                json!({ "action": "see_screen" }),
            );
        }
        "toggle_mute" => {
            let _ = app.emit_to(
                "main",
                "jarvis:tray-action",
                json!({ "action": "toggle_mute" }),
            );
        }
        "toggle_wake" => {
            let _ = app.emit_to(
                "main",
                "jarvis:tray-action",
                json!({ "action": "toggle_wake" }),
            );
        }
        "cycle_theme" => {
            let _ = app.emit_to(
                "main",
                "jarvis:tray-action",
                json!({ "action": "cycle_theme" }),
            );
        }
        "hide" => {
            let _ = ensure_mascot_window(&app, false);
            let _ = app.emit_to(
                "main",
                "jarvis:tray-action",
                json!({ "action": "hide_mascot" }),
            );
        }
        _ => {}
    }
    Ok(())
}

#[tauri::command]
async fn get_git_repo_status(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    path: String,
) -> Result<tools::GitRepoStatus, String> {
    require_local(&window, &state).await?;

    tokio::task::spawn_blocking(move || tools::git_repo_status_blocking(&path))
        .await
        .map_err(|e| format!("Falha ao ler status Git: {e}"))
        .and_then(|r| r)
}

#[tauri::command]
async fn git_commit_workspace(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    path: String,
    message: String,
) -> Result<String, String> {
    require_local(&window, &state).await?;

    tokio::task::spawn_blocking(move || tools::git_commit_blocking(&path, &message))
        .await
        .map_err(|e| format!("Falha ao commitar alterações: {e}"))
        .and_then(|r| r)
}

#[tauri::command]
async fn append_assistant_note(
    state: State<'_, Arc<AppState>>,
    conversation_id: String,
    text: String,
) -> Result<StoredMessage, String> {
    let msg = StoredMessage {
        id: Uuid::new_v4().to_string(),
        role: "assistant".to_string(),
        text,
        timestamp: Utc::now().to_rfc3339(),
        mode: Some("responding".to_string()),
        tool_events: Vec::new(),
    };
    storage::append_message(&state.data_dir, &conversation_id, msg.clone())?;
    Ok(msg)
}

#[tauri::command]
async fn run_terminal_command(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    ctrl: State<'_, Arc<terminal::TerminalController>>,
    command: String,
    cwd: Option<String>,
) -> Result<String, String> {
    require_local(&window, &state).await?;

    terminal::start_streaming_command(&app, &ctrl, command, cwd).await
}

#[tauri::command]
async fn cancel_terminal_command(
    ctrl: State<'_, Arc<terminal::TerminalController>>,
    id: String,
) -> Result<bool, String> {
    Ok(ctrl.cancel(&id).await)
}

#[tauri::command]
async fn list_skills(state: State<'_, Arc<AppState>>) -> Result<Vec<routines::SkillItem>, String> {
    routines::list_skills(&state.data_dir)
}

#[tauri::command]
async fn save_skill(
    state: State<'_, Arc<AppState>>,
    slug: String,
    name: String,
    description: String,
    prompt: String,
) -> Result<routines::SkillItem, String> {
    routines::save_skill(&state.data_dir, &slug, &name, &description, &prompt)
}

#[tauri::command]
async fn delete_skill(state: State<'_, Arc<AppState>>, id_or_slug: String) -> Result<bool, String> {
    routines::delete_skill(&state.data_dir, &id_or_slug)
}

#[tauri::command]
async fn list_routines(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<routines::RoutineItem>, String> {
    routines::list_routines(&state.data_dir)
}

#[tauri::command]
async fn create_routine(
    state: State<'_, Arc<AppState>>,
    name: String,
    schedule_kind: String,
    interval_minutes: Option<u32>,
    daily_hhmm: Option<String>,
    prompt: String,
) -> Result<routines::RoutineItem, String> {
    routines::create_routine(
        &state.data_dir,
        &name,
        &schedule_kind,
        interval_minutes,
        daily_hhmm.as_deref(),
        &prompt,
    )
}

#[tauri::command]
async fn toggle_routine(
    state: State<'_, Arc<AppState>>,
    id: String,
    enabled: bool,
) -> Result<routines::RoutineItem, String> {
    routines::toggle_routine(&state.data_dir, &id, enabled)
}

#[tauri::command]
async fn delete_routine(state: State<'_, Arc<AppState>>, id: String) -> Result<bool, String> {
    routines::delete_routine(&state.data_dir, &id)
}

#[tauri::command]
async fn get_companion_info(
    companion: State<'_, Arc<companion::CompanionState>>,
) -> Result<companion::CompanionInfo, String> {
    Ok(companion.info().await)
}

#[tauri::command]
async fn set_companion_enabled(
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<companion::CompanionState>>,
    enabled: bool,
) -> Result<companion::CompanionInfo, String> {
    {
        let mut cfg = state.config.write().await;
        cfg.companion_enabled = enabled;
        save_config_file(&state.data_dir, &cfg)?;
    }
    companion.enabled.store(enabled, Ordering::SeqCst);
    if !enabled {
        companion.revoke_sessions_and_rotate_code().await;
    }
    companion.notify_listener_config().await;
    Ok(companion.info().await)
}

#[tauri::command]
async fn set_companion_lan_enabled(
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<companion::CompanionState>>,
    lan_enabled: bool,
) -> Result<companion::CompanionInfo, String> {
    {
        let mut cfg = state.config.write().await;
        cfg.companion_lan_enabled = lan_enabled;
        save_config_file(&state.data_dir, &cfg)?;
    }
    let prev_lan = companion.lan_enabled.swap(lan_enabled, Ordering::SeqCst);
    if prev_lan != lan_enabled {
        companion.revoke_sessions_and_rotate_code().await;
    }
    companion.notify_listener_config().await;
    Ok(companion.info().await)
}

#[tauri::command]
async fn regenerate_companion_token(
    companion: State<'_, Arc<companion::CompanionState>>,
) -> Result<companion::CompanionInfo, String> {
    companion.revoke_sessions_and_rotate_code().await;
    Ok(companion.info().await)
}

#[tauri::command]
async fn allow_companion_firewall(
    companion: State<'_, Arc<companion::CompanionState>>,
) -> Result<String, String> {
    let port = companion.port.load(Ordering::SeqCst);
    tokio::task::spawn_blocking(move || companion::allow_companion_firewall_port(port))
        .await
        .map_err(|e| format!("Falha ao configurar firewall: {e}"))
        .and_then(|r| r)
}

#[tauri::command]
async fn set_companion_external_url(
    state: State<'_, Arc<AppState>>,
    companion: State<'_, Arc<companion::CompanionState>>,
    external_url: Option<String>,
) -> Result<companion::CompanionInfo, String> {
    let normalized = companion::normalize_external_url(external_url.as_deref().unwrap_or(""))?;
    {
        let mut cfg = state.config.write().await;
        cfg.companion_external_url = normalized.clone();
        save_config_file(&state.data_dir, &cfg)?;
    }
    {
        let mut ext_guard = companion.external_url.write().await;
        *ext_guard = normalized;
    }
    Ok(companion.info().await)
}

#[tauri::command]
async fn list_knowledge_sources(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<knowledge::KnowledgeSourceSummary>, String> {
    Ok(knowledge::list_sources(&state.data_dir))
}

#[tauri::command]
async fn index_knowledge_path(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    path: String,
    name: Option<String>,
) -> Result<knowledge::KnowledgeSourceSummary, String> {
    require_local(&window, &state).await?;

    let data_dir = state.data_dir.clone();
    tokio::task::spawn_blocking(move || knowledge::index_path(&data_dir, &path, name))
        .await
        .map_err(|e| format!("Falha ao indexar caminho na Base RAG: {e}"))?
}

#[tauri::command]
async fn remove_knowledge_source(
    state: State<'_, Arc<AppState>>,
    id_or_path: String,
) -> Result<bool, String> {
    knowledge::remove_source(&state.data_dir, &id_or_path)
}

#[tauri::command]
async fn search_knowledge_base(
    state: State<'_, Arc<AppState>>,
    query: String,
    limit: Option<usize>,
    source: Option<String>,
) -> Result<Vec<knowledge::KnowledgeHit>, String> {
    let data_dir = state.data_dir.clone();
    let max_hits = limit.unwrap_or(6).clamp(1, 20);
    tokio::task::spawn_blocking(move || {
        knowledge::search_knowledge(&data_dir, &query, max_hits, source.as_deref())
    })
    .await
    .map_err(|e| format!("Falha ao pesquisar na Base RAG: {e}"))
}

#[tauri::command]
async fn check_app_update() -> Result<updater::UpdateCheckResult, String> {
    updater::check_for_update().await
}

#[tauri::command]
async fn install_app_update(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    download_url: String,
    file_name: String,
) -> Result<String, String> {
    require_local(&window, &state).await?;

    updater::download_and_launch_installer(&app, &state.data_dir, &download_url, &file_name).await
}

#[tauri::command]
async fn list_local_models(
    state: State<'_, Arc<AppState>>,
    base_url: Option<String>,
) -> Result<Vec<String>, String> {
    let target = match base_url.filter(|s| !s.trim().is_empty()) {
        Some(u) => u,
        None => state.config.read().await.local_base_url.clone(),
    };
    llm::list_local_models(&state.http, &target).await
}

#[tauri::command]
async fn reindex_all_knowledge(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<knowledge::KnowledgeSourceSummary>, String> {
    require_local(&window, &state).await?;

    let data_dir = state.data_dir.clone();
    tokio::task::spawn_blocking(move || knowledge::reindex_all_sources(&data_dir))
        .await
        .map_err(|e| format!("Falha ao sincronizar Base RAG: {e}"))?
}

#[tauri::command]
async fn list_clipboard_history(
    clip: State<'_, Arc<clipboard_history::ClipboardHistoryState>>,
) -> Result<Vec<clipboard_history::ClipboardHistoryEntry>, String> {
    Ok(clip.list())
}

#[tauri::command]
async fn clear_clipboard_history(
    clip: State<'_, Arc<clipboard_history::ClipboardHistoryState>>,
) -> Result<(), String> {
    clip.clear();
    Ok(())
}

#[tauri::command]
async fn set_clipboard_history_paused(
    clip: State<'_, Arc<clipboard_history::ClipboardHistoryState>>,
    paused: bool,
) -> Result<bool, String> {
    Ok(clip.set_paused(paused))
}

#[tauri::command]
async fn get_clipboard_history_paused(
    clip: State<'_, Arc<clipboard_history::ClipboardHistoryState>>,
) -> Result<bool, String> {
    Ok(clip.is_paused())
}

#[tauri::command]
async fn list_mcp_servers(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<mcp::McpServerStatus>, String> {
    let servers = mcp::list_servers(&state.data_dir);
    let tools = state.mcp_cache.tools.read().await.clone();
    let errors = state.mcp_cache.last_errors.read().await.clone();
    Ok(servers
        .into_iter()
        .map(|srv| {
            let matched: Vec<String> = tools
                .iter()
                .filter(|t| t.server_id == srv.id)
                .map(|t| t.remote_name.clone())
                .collect();
            let last_error = errors.get(&srv.id).cloned();
            mcp::McpServerStatus {
                tool_count: matched.len(),
                tools: matched,
                last_error,
                server: srv,
            }
        })
        .collect())
}

#[tauri::command]
async fn save_mcp_server(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    name: String,
    transport: String,
    command: Option<String>,
    args: Option<Vec<String>>,
    url: Option<String>,
    enabled: Option<bool>,
) -> Result<Vec<mcp::McpServerStatus>, String> {
    require_local(&window, &state).await?;

    mcp::upsert_server(
        &state.data_dir,
        &name,
        &transport,
        command,
        args.unwrap_or_default(),
        url,
        enabled.unwrap_or(false),
    )?;
    state.mcp_cache.tools.write().await.clear();
    list_mcp_servers(state).await
}

#[tauri::command]
async fn toggle_mcp_server(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    id: String,
    enabled: bool,
) -> Result<Vec<mcp::McpServerStatus>, String> {
    require_local(&window, &state).await?;

    mcp::toggle_server(&state.data_dir, &id, enabled)?;
    state.mcp_cache.tools.write().await.clear();
    list_mcp_servers(state).await
}

#[tauri::command]
async fn delete_mcp_server(
    state: State<'_, Arc<AppState>>,
    id: String,
) -> Result<Vec<mcp::McpServerStatus>, String> {
    mcp::delete_server(&state.data_dir, &id)?;
    state.mcp_cache.tools.write().await.clear();
    list_mcp_servers(state).await
}

#[tauri::command]
async fn refresh_mcp_servers(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    approved: bool,
) -> Result<Vec<mcp::McpServerStatus>, String> {
    require_local(&window, &state).await?;
    if !approved {
        return Err("Confirme os servidores antes de iniciar a descoberta.".into());
    }
    Ok(mcp::refresh_mcp_tools(&state.http, &state.data_dir, &state.mcp_cache).await)
}

#[tauri::command]
async fn start_screen_copilot(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    copilot_ctrl: State<'_, Arc<copilot::ScreenCopilotController>>,
    target_window: Option<String>,
    interval_secs: Option<u64>,
    threshold_pct: Option<f32>,
    focus_goal: Option<String>,
) -> Result<copilot::ScreenCopilotStatus, String> {
    require_local(&window, &state).await?;

    Ok(copilot_ctrl
        .start(
            app,
            target_window,
            interval_secs.unwrap_or(8),
            threshold_pct.unwrap_or(8.0),
            focus_goal,
        )
        .await)
}

#[tauri::command]
async fn stop_screen_copilot(
    copilot_ctrl: State<'_, Arc<copilot::ScreenCopilotController>>,
) -> Result<copilot::ScreenCopilotStatus, String> {
    Ok(copilot_ctrl.stop().await)
}

#[tauri::command]
async fn get_screen_copilot_status(
    copilot_ctrl: State<'_, Arc<copilot::ScreenCopilotController>>,
) -> Result<copilot::ScreenCopilotStatus, String> {
    Ok(copilot_ctrl.status().await)
}

fn setup_tray(app: &AppHandle, state: Arc<AppState>) -> tauri::Result<()> {
    let toggle_item = MenuItem::with_id(
        app,
        "toggle",
        "Mostrar / Ocultar J.A.R.V.I.S.",
        true,
        None::<&str>,
    )?;
    let mascot_item = MenuItem::with_id(
        app,
        "mascot",
        "Mostrar / Ocultar Mascote",
        true,
        None::<&str>,
    )?;
    let listen_item = MenuItem::with_id(app, "listen", "Ouvir agora", true, None::<&str>)?;
    let new_chat_item = MenuItem::with_id(app, "new_chat", "Nova conversa", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &toggle_item,
            &mascot_item,
            &listen_item,
            &new_chat_item,
            &sep,
            &quit_item,
        ],
    )?;

    let icon = app
        .default_window_icon()
        .cloned()
        .or_else(|| tauri::image::Image::from_bytes(include_bytes!("../icons/icon.ico")).ok())
        .ok_or_else(|| tauri::Error::AssetNotFound("icons/icon.ico".into()))?;

    TrayIconBuilder::with_id("main-tray")
        .icon(icon)
        .tooltip("Jarvis")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "toggle" => toggle_main_window(app),
            "mascot" => toggle_mascot_window(app),
            "listen" => {
                show_main_window(app);
                let _ = app.emit("jarvis:tray-action", json!({ "action": "listen" }));
            }
            "new_chat" => {
                show_main_window(app);
                let _ = app.emit("jarvis:tray-action", json!({ "action": "new_chat" }));
            }
            "quit" => {
                state.quitting.store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let data_dir = match std::env::var_os("JARVIS_DATA_DIR").filter(|v| !v.is_empty()) {
                Some(custom) => std::path::PathBuf::from(custom),
                None => app.path().app_data_dir()?,
            };
            std::fs::create_dir_all(&data_dir)?;

            let cfg = load_config(&data_dir);
            let companion_enabled = cfg.companion_enabled;
            let companion_lan_enabled = cfg.companion_lan_enabled;
            let companion_external_url = cfg.companion_external_url.clone();
            let initial_shortcut = cfg.global_shortcut.clone();
            let app_state = Arc::new(AppState::new(data_dir, cfg).map_err(std::io::Error::other)?);

            app.manage(Arc::clone(&app_state));
            app.manage(Arc::new(mic::MicController::default()));
            app.manage(Arc::new(terminal::TerminalController::default()));
            let clip_history = Arc::new(clipboard_history::ClipboardHistoryState::default());
            app.manage(Arc::clone(&clip_history));
            app.manage(Arc::new(copilot::ScreenCopilotController::default()));
            let companion_state = Arc::new(companion::CompanionState::new());
            companion_state
                .enabled
                .store(companion_enabled, Ordering::SeqCst);
            companion_state
                .lan_enabled
                .store(companion_lan_enabled, Ordering::SeqCst);
            if let Ok(mut ext_guard) = companion_state.external_url.try_write() {
                *ext_guard = companion_external_url;
            }
            app.manage(Arc::clone(&companion_state));
            routines::start_routines_scheduler(app.handle().clone(), app_state.data_dir.clone());
            clip_history.set_paused(true);
            clipboard_history::start_clipboard_watcher(app.handle().clone(), clip_history);
            companion::start_companion_server(
                app.handle().clone(),
                Arc::clone(&app_state),
                companion_state,
            );

            #[cfg(windows)]
            if let Some(main_win) = app.get_webview_window("main") {
                grant_webview_microphone_permission(&main_win);
            }

            if let Err(err) = setup_tray(app.handle(), Arc::clone(&app_state)) {
                eprintln!("Aviso: falha ao inicializar bandeja do sistema: {err}");
            }

            if !initial_shortcut.trim().is_empty() {
                if let Err(err) = app.global_shortcut().register(initial_shortcut.as_str()) {
                    eprintln!(
                        "Aviso: atalho global '{}' indisponível: {err}",
                        initial_shortcut
                    );
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == browser::BROWSER_LABEL || window.label() == MASCOT_LABEL {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let state = window.state::<Arc<AppState>>();
                    if !state.quitting.load(Ordering::SeqCst) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
                return;
            }
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<Arc<AppState>>();
                let is_quitting = state.quitting.load(Ordering::SeqCst);
                let minimize_to_tray = state
                    .config
                    .try_read()
                    .map(|c| c.minimize_to_tray)
                    .unwrap_or(true);
                if !is_quitting && minimize_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler({
            let dispatch: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
                get_config,
                save_config,
                get_key_status,
                save_api_key,
                clear_api_key,
                test_connection,
                update_global_shortcut,
                list_conversations,
                get_conversation,
                create_conversation,
                set_conversation_project,
                rename_conversation,
                delete_conversation,
                list_projects,
                add_project,
                delete_project,
                pick_project_folder,
                toggle_fullscreen,
                get_fullscreen,
                list_memories,
                add_memory,
                delete_memory,
                send_message,
                cancel_chat,
                resolve_tool_approval,
                get_context_snapshot,
                list_active_timers,
                cancel_timer,
                list_elevenlabs_voices,
                synthesize_speech,
                transcribe_audio,
                list_microphones,
                start_native_mic_recording,
                stop_native_mic_recording,
                start_native_mic_test,
                stop_native_mic_test,
                set_native_wake_word,
                set_native_wake_paused,
                get_chatgpt_auth_status,
                start_chatgpt_login,
                logout_chatgpt,
                list_chatgpt_models,
                get_google_auth_status,
                import_google_oauth_json,
                start_google_login,
                logout_google,
                start_agent_task,
                cancel_agent_task,
                capture_screen,
                fetch_browser_page,
                open_native_browser_window,
                browser_sync_bounds,
                browser_set_visible,
                browser_status,
                browser_inspect_live,
                browser_navigate,
                browser_snapshot,
                browser_back,
                browser_forward,
                browser_reload,
                browser_click,
                browser_type,
                browser_scroll,
                browser_press_key,
                read_clipboard_content,
                revert_file_change,
                set_mascot_visible,
                sync_mascot_state,
                mascot_action,
                get_git_repo_status,
                git_commit_workspace,
                append_assistant_note,
                run_terminal_command,
                cancel_terminal_command,
                list_skills,
                save_skill,
                delete_skill,
                list_routines,
                create_routine,
                toggle_routine,
                delete_routine,
                get_companion_info,
                set_companion_enabled,
                set_companion_lan_enabled,
                set_companion_external_url,
                regenerate_companion_token,
                allow_companion_firewall,
                list_knowledge_sources,
                index_knowledge_path,
                remove_knowledge_source,
                search_knowledge_base,
                reindex_all_knowledge,
                check_app_update,
                install_app_update,
                list_local_models,
                list_clipboard_history,
                clear_clipboard_history,
                set_clipboard_history_paused,
                get_clipboard_history_paused,
                list_mcp_servers,
                save_mcp_server,
                toggle_mcp_server,
                delete_mcp_server,
                refresh_mcp_servers,
                start_screen_copilot,
                stop_screen_copilot,
                get_screen_copilot_status,
            ];
            move |invoke: tauri::ipc::Invoke<tauri::Wry>| {
                let view = invoke.message.webview();
                let label = view.label();
                if label != "main"
                    && !(label == "mascot" && invoke.message.command() == "mascot_action")
                {
                    invoke
                        .resolver
                        .reject("Janela sem permissão para este comando.");
                    return true;
                }
                dispatch(invoke)
            }
        })
        .run(tauri::generate_context!())
        .expect("failed to run the JARVIS desktop application");
}

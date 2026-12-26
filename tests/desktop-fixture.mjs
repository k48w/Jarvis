export function installMockIpc() {
  const callbacks = new Map();
  const events = new Map();
  const real = new Map();
  const sent = [];
  const visibility = [];
  let id = 0;
  let next;
  const iso = new Date().toISOString();
  const cfg = {
    provider: "local", permission_mode: "review", tts_engine: "off",
    chatgpt_model: "fixture", local_model: "fixture", web_search_enabled: true,
    wake_word_enabled: false, hands_free_mode: false, mic_device_id: "",
  };
  function emit(event, payload) {
    for (const [handler, name] of events) {
      if (name === event) callbacks.get(handler)?.({ event, id: handler, payload });
    }
  }
  window.__QA_CONTEXT__ = {
    sent, visibility, emit, setNext(value) { next = value; },
    resolve(value) { for (const done of real.values()) done(value); real.clear(); },
  };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
    transformCallback(callback, once) {
      const handler = ++id;
      callbacks.set(handler, (value) => {
        if (once) callbacks.delete(handler);
        callback(value);
      });
      return handler;
    },
    unregisterCallback(handler) { callbacks.delete(handler); },
    async invoke(command, args = {}) {
      if (command === "plugin:event|listen") {
        events.set(args.handler, args.event);
        return args.handler;
      }
      if (command === "plugin:event|unlisten") {
        events.delete(args.eventId);
        return;
      }
      if (command === "get_context_snapshot") {
        sent.push({ command, kind: args.kind });
        const result = next;
        next = undefined;
        if (result === "delay") return new Promise((resolve) => real.set(sent.length, resolve));
        if (result === "reject") throw new Error("mock network failure");
        return result;
      }
      if (command === "mascot_action") {
        sent.push({ command, action: args.action });
        return;
      }
      if (command === "open_native_browser_window") {
        sent.push({ command, url: args.url });
        return;
      }
      if (command === "resolve_tool_approval" || command === "revert_file_change") {
        sent.push({command, ...args});
        return "OK";
      }
      if (command === "start_native_mic_recording") {
        sent.push({command});
        return new Promise(resolve => real.set(sent.length, resolve));
      }
      if (command === "stop_native_mic_recording" || command === "cancel_chat") {
        sent.push({command});
        return {hadAudio:false};
      }
      if (command === "send_message") {
        sent.push({ command, id: args.conversationId, occurrence: args.occurrence });
        return { id: args.conversationId, messages: [] };
      }
      if (command === "browser_sync_bounds") {
        visibility.push(args.visible ?? true);
        return { url: "about:blank", title: "Navegador IPC de teste" };
      }
      if (command === "browser_set_visible") { visibility.push(args.visible); return; }
      if (command === "get_config") return cfg;
      if (command === "save_config") return Object.assign(cfg, args.config);
      if (command === "get_key_status") return {
        gemini: { configured: false, preview: null },
        google_client_secret: { configured: false, preview: null },
        elevenlabs: { configured: location.hash === "#mic-fixture", preview: null },
      };
      if (command === "get_chatgpt_auth_status" || command === "get_google_auth_status") {
        return { connected: false };
      }
      if (command === "create_conversation") {
        return { id: "mock-conv-" + ++id, title: "Nova conversa", created_at: iso, updated_at: iso, messages: [] };
      }
      if (command === "get_fullscreen" || command === "toggle_fullscreen") return false;
      if (command.startsWith("list_")) return [];
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener(_event, handler) { callbacks.delete(handler); },
  };
}

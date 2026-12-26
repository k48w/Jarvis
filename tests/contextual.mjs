import assert from "node:assert/strict";
import { mkdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { createServer, preview } from "vite";

const output = process.env.JARVIS_SCREENSHOTS ?? "/tmp/jarvis-contextual-proof";
await mkdir(output, { recursive: true });
const production = process.env.JARVIS_TEST_PRODUCTION === "1";
const server = production
  ? await preview({
    build: { outDir: process.env.JARVIS_DIST_DIR || "dist" },
    preview: { port: 0, host: "127.0.0.1" },
  })
  : await createServer({
    server: { port: 0, host: "127.0.0.1", fs: { allow: [process.cwd(), await realpath("node_modules")] } },
  });
if (!production) await server.listen();
const url = new URL("?app=1", server.resolvedUrls.local[0]).href;
const localOrigin = new URL(url).origin;
const external = new Set();
const errors = [];
let browser;

const exact = (p, name) => p.getByRole("button", { name, exact: true });
const composer = (p) => p.getByRole("textbox", { name: "Mensagem", exact: true });
const dialog = (p) => p.getByRole("dialog");
const nav = (p) => exact(p, "Abrir navegação");
const hidden = (locator) => locator.waitFor({ state: "hidden" });
const assertEventually = async (page, check, message) => {
  const deadline = Date.now() + 6000;
  while (!await check()) {
    assert.ok(Date.now() < deadline, message);
    await page.waitForTimeout(40);
  }
};

async function ready(p) {
  await p.goto(url);
  await composer(p).waitFor();
  await p.locator(".core-viewport canvas").first().waitFor();
  await p.evaluate(() => document.fonts.ready);
  assert.equal(await p.locator(".stage-fallback").count(), 0, "Real WebGL, not fallback");
}

async function navigate(p, name) {
  await nav(p).click();
  await exact(p, name).click();
  assert.equal(await nav(p).getAttribute("aria-expanded"), "false");
}

async function submit(p, text) {
  await composer(p).fill(text);
  await composer(p).press("Enter");
}

async function opened(p, kind, status = /ready|empty|error|loading/) {
  const panel = dialog(p);
  await panel.waitFor();
  const pattern = kind === "news" ? /notícias|resultados de busca/i : /notificaç|avisos/i;
  await panel.getByRole("heading", { name: pattern }).first().waitFor();
  await assertEventually(
    p,
    async () => {
      if (await panel.getAttribute("data-kind") !== kind) return false;
      // The loading node can disappear between separate count and attribute calls.
      const dataStatus = await panel.evaluate(el => el.querySelector(".context-feedback")?.getAttribute("data-status") ?? "ready");
      return status.test(dataStatus ?? "");
    },
    "Context surface should resolve to the expected kind and state",
  );
  assert.equal(await panel.count(), 1, "Never stack context dialogs");
  return panel;
}

async function waitForFocus(p, target) {
  await assertEventually(
    p, () => target.evaluate((el) => document.activeElement === el),
    "Keyboard focus must return to the opener or its logical successor",
  );
}

async function dismissViaEscape(p, restoreComposer = true) {
  await p.keyboard.press("Escape");
  await hidden(dialog(p));
  if (restoreComposer) await waitForFocus(p, composer(p));
}

async function checkFit(p, locator, message) {
  const box = await locator.boundingBox();
  const { width, height } = p.viewportSize();
  assert.ok(box && box.x >= -1 && box.y >= -1 && box.x + box.width <= width + 1
    && box.y + box.height <= height + 1, message);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "Viewport must not scroll horizontally");
}

async function proof(p, name, omitBackground = false) {
  const png = await p.screenshot({ path: path.join(output, name), animations: "disabled", omitBackground });
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
}

async function motionSignature(panel) {
  return panel.evaluate((el) => [el, ...el.querySelectorAll("*")].flatMap((n) => {
    const css = getComputedStyle(n);
    return css.animationName.split(", ").filter((name) => name !== "none");
  }).sort());
}

async function browserPreview(p) {
  await ready(p);
  await p.getByText(/Prévia do app/).first().waitFor();
  assert.equal(await nav(p).getAttribute("aria-expanded"), "false");
  for (const name of ["Agentes", "Terminal", "Histórico da conversa", "Ajustes"]) {
    await hidden(exact(p, name));
  }
  assert.equal(await dialog(p).count(), 0);
  assert.equal(await p.locator(".conversation-scroll.with-thread").count(), 0);
  assert.equal(await p.locator(".core-readout").count(), 0, "Technical readouts remain on demand");
  await checkFit(p, composer(p), "Input fits in idle cockpit");
  await proof(p, "JARVIS-01-repouso.png");

  await submit(p, "Jarvis, quais são as notícias de hoje?");
  const news = await opened(p, "news", /ready/);
  await news.getByText(/simulaç|simulad|prévia/i).first().waitFor();
  assert.equal(await news.locator(".context-news-lead").count(), 1);
  assert.equal(await news.locator(".context-notification-list").count(), 0);
  await checkFit(p, news, "Editorial briefing fits");
  const newsMotion = await motionSignature(news);
  assert.ok(newsMotion.length, "Normal-motion news has a designed entrance");
  assert.equal(await news.locator("a[href]").count(), 0, "Example news has no deceptive sources");
  await proof(p, "JARVIS-02-noticias-previa.png");

  // A modal owns focus; repeated Tab never escapes to hidden workspaces.
  for (let i = 0; i < 4; i++) {
    await p.keyboard.press("Tab");
    assert.ok(await news.evaluate((el) => el.contains(document.activeElement) || document.activeElement === document.body),
      "Tab must not interact with the background");
  }
  await dismissViaEscape(p);

  await submit(p, "Jarvis, me dê as notificações");
  const notifications = await opened(p, "notifications", /ready/);
  await notifications.getByText(/simulaç|simulad|prévia/i).first().waitFor();
  assert.equal(await notifications.locator(".context-news-lead").count(), 0);
  assert.equal(await notifications.locator(".context-notification-list").count(), 1);
  const notificationMotion = await motionSignature(notifications);
  assert.ok(notificationMotion.length, "Normal-motion notifications have a designed entrance");
  assert.notDeepEqual(new Set(newsMotion), new Set(notificationMotion),
    "News and notifications use distinct motion signatures");
  assert.equal(await notifications.locator("a[href]").count(), 0);
  await proof(p, "JARVIS-03-notificacoes-previa.png");
  await notifications.getByRole("button", { name: /fechar/i }).click();
  await hidden(notifications);
  await waitForFocus(p, composer(p));

  // Preview can open requested surfaces together, but never a competing stack.
  await submit(p, "Jarvis, me dê as notificações e as notícias de hoje");
  const combined = await opened(p, "notifications", /ready/);
  assert.equal(await combined.count(), 1);
  const newsControl = combined.getByRole("button", { name: /notícias/i });
  if (await newsControl.count()) {
    await newsControl.first().click();
    await opened(p, "news", /ready/);
    await dismissViaEscape(p);
  } else {
    await p.keyboard.press("Escape");
    const next = await opened(p, "news", /ready/);
    assert.equal(await next.count(), 1);
    await dismissViaEscape(p);
  }

  await submit(p, "Olá, tudo bem?");
  await p.locator(".console-thread .thread-user").first().waitFor();
  await p.locator(".console-thread .response-hud").first().waitFor();
  assert.equal(await dialog(p).count(), 0, "Ordinary chat remains ordinary chat");
  await proof(p, "JARVIS-04-conversa.png");

  // On-demand navigation, controls, and legacy drawers still work.
  await nav(p).focus();
  await nav(p).press("Enter");
  assert.equal(await exact(p, "Fechar navegação").getAttribute("aria-expanded"), "true");
  await p.keyboard.press("Escape");
  await waitForFocus(p, nav(p));
  await navigate(p, "Agentes");
  await p.getByRole("heading", { name: "Central de agentes" }).waitFor();
  await navigate(p, "Conversa");
  await composer(p).waitFor();
  await navigate(p, "Histórico da conversa");
  await p.getByRole("log", { name: "Histórico da conversa" }).waitFor();
  await exact(p, "Fechar histórico").click();
  await hidden(dialog(p));
  await navigate(p, "Ajustes");
  await p.getByRole("tab", { name: "IA", exact: true }).waitFor();
  await exact(p, "Fechar ajustes").click();
  await hidden(dialog(p));
  await p.keyboard.press("Control+k");
  await dialog(p).waitFor();
  await p.keyboard.press("Escape");
  await hidden(dialog(p));

  await exact(p, "Modo imersivo").click();
  await p.locator("main.immersive .observatory").waitFor();
  await hidden(composer(p));
  await exact(p, "Sair do modo imersivo").click();
  await composer(p).waitFor();

  await p.setViewportSize({ width: 1024, height: 768 });
  await navigate(p, "Nova conversa pelo menu");
  await p.locator(".console-welcome").waitFor();
  assert.equal(await p.locator(".conversation-scroll.with-thread").count(), 0);
  await checkFit(p, composer(p), "Compact idle composer fits");
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.reload();
  await composer(p).waitFor();
  await submit(p, "Notícias de hoje");
  const small = await opened(p, "news", /ready/);
  await checkFit(p, small, "Compact overlay fits");
  const longAnimation = await small.evaluate((el) =>
    el.getAnimations({ subtree: true }).some((a) => {
      const duration = Number(a.effect?.getComputedTiming().activeDuration);
      return duration > 100;
    }),
  );
  assert.equal(longAnimation, false, "Reduced motion must stop nonessential overlay animation");
  await proof(p, "JARVIS-05-noticias-1024x768.png");
  await dismissViaEscape(p);
  console.log("PASS browser preview: clean idle, live WebGL, both layouts/motions, one surface, disclosures, keyboard/focus, no prompts saved as chat, compact layout, reduced motion.");
  await mascots(p);
}

const SKIN_KEY = "jarvis.mascot.skin";
const SKINS = [
  ["Robô 3D", "robot-3d"],
  ["Holograma", "hologram"],
  ["Pixel Art", "pixel"],
  ["Clássico", "classic"],
];

function sprite(avatar, id) {
  return avatar.locator(`.mascot-sprite[data-skin="${id}"]`);
}

async function atlasStats(rendered) {
  await rendered.waitFor();
  const stats = await rendered.evaluate(async (el) => {
    const css = getComputedStyle(el);
    const source = /url\(["']?(.*?)["']?\)/.exec(css.backgroundImage)?.[1];
    if (!source) return { source: null };
    const img = new Image();
    img.src = source;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const cx = canvas.getContext("2d", { willReadFrequently: true });
    cx.drawImage(img, 0, 0);
    const w = canvas.width / 2, h = canvas.height / 2;
    const quadrants = [];
    for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const data = cx.getImageData(x, y, w, h).data;
      let visible = 0, hash = 2166136261;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 0) visible++;
        for (let channel = 0; channel < 4; channel++) hash = Math.imul(hash ^ data[i + channel], 16777619) >>> 0;
      }
      quadrants.push({ visible, hash });
    }
    return {
      source: img.src, width: canvas.width, height: canvas.height,
      quadrants, size: css.backgroundSize, rendering: css.imageRendering,
      position: css.backgroundPosition,
      box: el.getBoundingClientRect().toJSON(),
    };
  });
  assert.ok(stats.source, "Mascot atlas must actually load");
  assert.equal(new URL(stats.source).origin, localOrigin, "Raster asset stays bundled locally");
  assert.ok(stats.width >= 128 && stats.height >= 128 && stats.width % 2 === 0 && stats.height % 2 === 0,
    "The 2x2 atlas must decode to even dimensions");
  assert.ok(stats.quadrants.every((q) => q.visible > 0), "All four poses must contain visible pixels");
  assert.ok(stats.quadrants.every((q) => q.visible < stats.width * stats.height / 4),
    "Each floating character frame must preserve some transparent background");
  assert.equal(new Set(stats.quadrants.map((q) => q.hash)).size, 4, "All four assigned poses actually differ");
  assert.ok(stats.size.includes("200%"), "Only one atlas cell is visible at a time");
  assert.ok(stats.box.width > 0 && stats.box.height > 0, "Mascot has a rendered size");
  return stats;
}

async function mascots(p) {
  await p.setViewportSize({ width: 1440, height: 900 });
  const buddy = p.locator(".core-mascot-dock .mascot-buddy");
  const avatar = exact(p, "Interagir com o mascote J.A.R.V.I.S.");
  const skinMenu = p.getByRole("menu", { name: "Menu rápido do mascote" });
  const skinRadio = (label) => skinMenu.getByRole("menuitemradio", { name: label, exact: true });

  await avatar.waitFor();
  await assertEventually(p, () => buddy.getAttribute("data-skin").then((v) => v === "pixel"), "Pixel Art is the fresh default");
  await p.mouse.move(2, 2);
  await composer(p).focus();
  await assertEventually(p, () => buddy.locator(".mascot-pill").evaluate((el) => {
    const css = getComputedStyle(el);
    return Number(css.opacity) === 0 && css.pointerEvents === "none";
  }), "A resting pet cannot show a persistent toolbar");
  const face = await avatar.boundingBox();
  const input = await composer(p).boundingBox();
  assert.ok(face && input && (face.x >= input.x + input.width || face.y >= input.y + input.height ||
    input.x >= face.x + face.width || input.y >= face.y + face.height), "The pet must not cover the composer");
  await avatar.press("Shift+F10");
  await skinMenu.waitFor();
  assert.equal(await skinRadio("Pixel Art").getAttribute("aria-checked"), "true");
  assert.equal(await skinMenu.getByRole("menuitemradio").count(), 4);
  await checkFit(p, skinMenu, "Skin menu stays inside viewport");
  await proof(p, "JARVIS-06-mascotes-menu.png");
  await p.keyboard.press("Escape");
  await hidden(skinMenu);
  await waitForFocus(p, avatar);

  const atlasURLs = new Set();
  for (const [label, id] of SKINS) {
    await avatar.click({ button: "right" });
    await skinRadio(label).click();
    await hidden(skinMenu);
    assert.equal(await buddy.getAttribute("data-skin"), id);
    if (id === "classic") {
      const canvas = avatar.locator("canvas");
      await canvas.waitFor();
      await assertEventually(p, () => canvas.evaluate((el) => {
        const cx = el.getContext("2d");
        const pixels = cx.getImageData(0, 0, el.width, el.height).data;
        return pixels.some((value, index) => index % 4 === 3 && value > 0);
      }), "The optional Classic sprite actually draws a frame");
    } else {
      const stats = await atlasStats(sprite(avatar, id));
      atlasURLs.add(stats.source);
      if (id === "pixel") assert.equal(stats.rendering, "pixelated", "Pixel Art must use nearest-neighbour rendering in the app");
      console.log(`ATLAS ${id}: ${stats.width}×${stats.height}, all four unique non-empty poses`);
    }
    await waitForFocus(p, avatar);
  }
  assert.equal(atlasURLs.size, 3, "Distinct art directions must use distinct bundled atlases");
  await avatar.click({ button: "right" });
  await skinRadio("Holograma").click();
  await p.reload();
  await assertEventually(p, () => buddy.getAttribute("data-skin").then((v) => v === "hologram"), "Selection persists after reload");
  await avatar.click();
  await buddy.locator(".mascot-bubble").waitFor();
  await avatar.focus();
  await buddy.getByRole("button", { name: "Ativar microfone pelo mascote" }).waitFor();
  await buddy.getByRole("button", { name: "Nova conversa rápida" }).waitFor();

  await navigate(p, "Ajustes");
  await p.getByRole("tab", { name: "Visual", exact: true }).click();
  const toggle = p.getByLabel("Mostrar mascote animado");
  await toggle.uncheck();
  await exact(p, "Fechar ajustes").click();
  await hidden(avatar);
  await p.reload();
  await composer(p).waitFor();
  await hidden(avatar);
  await navigate(p, "Ajustes");
  await p.getByRole("tab", { name: "Visual", exact: true }).click();
  assert.equal(await toggle.isChecked(), false);
  await toggle.check();
  await exact(p, "Fechar ajustes").click();
  await avatar.waitFor();

  // Real same-origin browser documents must synchronize choices, not merely
  // respond to a fabricated StorageEvent. This is still not native WebView2.
  const mascotUrl = new URL("?window=mascot", url);
  const detached = await p.context().newPage();
  try {
    await detached.setViewportSize({ width: 264, height: 272 });
    await detached.emulateMedia({ reducedMotion: "reduce" });
    await detached.goto(mascotUrl.href);
    const detachedBuddy = detached.locator(".mascot-window-stage .mascot-buddy");
    await detached.locator(".mascot-window-stage .mascot-buddy[data-skin=hologram]").waitFor();
    const detachedAvatar = exact(detached, "Interagir com o mascote J.A.R.V.I.S.");
    await detachedAvatar.click({ button: "right" });
    await detached.getByRole("menuitemradio", { name: "Robô 3D", exact: true }).click();
    await assertEventually(p, () => buddy.getAttribute("data-skin").then((v) => v === "robot-3d"),
      "Selecting in a real second browser document updates the app");
    await p.bringToFront();
    await avatar.click({ button: "right" });
    await skinRadio("Holograma").click();
    await assertEventually(detached, () => detachedBuddy.getAttribute("data-skin").then((v) => v === "hologram"),
      "Selecting in the app updates the second browser document");
  } finally {
    await detached.close();
    await p.bringToFront();
  }

  // Exercise the separate mascot renderer without implying a Windows run.
  await p.setViewportSize({ width: 420, height: 480 });
  await p.goto(mascotUrl.href);
  await p.locator(".mascot-window-stage .mascot-buddy[data-skin=hologram]").waitFor();
  await avatar.click({ button: "right" });
  await checkFit(p, skinMenu, "Floating mascot selector fits the compact window");
  await proof(p, "JARVIS-07-mascotes-janela-renderizador.png");
  await p.keyboard.press("Escape");

  // Migration from all previously rejected variants; the classic remains a valid choice.
  for (const old of ["sentinel", "orbital", "vesper", "unknown"]) {
    await p.evaluate(({ key, old }) => localStorage.setItem(key, old), { key: SKIN_KEY, old });
    await p.reload();
    await p.locator(".mascot-window-stage .mascot-buddy[data-skin=pixel]").waitFor();
    await assertEventually(p, () => p.evaluate((key) => localStorage.getItem(key) === "pixel", SKIN_KEY),
      "Rejected skin setting is actually migrated to Pixel Art");
  }
  await p.evaluate((key) => localStorage.setItem(key, "classic"), SKIN_KEY);
  await p.reload();
  await p.locator(".mascot-window-stage .mascot-buddy[data-skin=classic]").waitFor();
  await avatar.locator("canvas").waitFor();

  // Restore the approved default after migration tests.
  await p.evaluate((key) => localStorage.setItem(key, "pixel"), SKIN_KEY);
  await p.reload();
  await p.locator(".mascot-window-stage .mascot-buddy[data-skin=pixel]").waitFor();
  console.log("PASS mascot browser renderer: three decoded atlases (four unique poses each) plus Classic, keyboard menu/focus, reaction, migration, persistence and disable, no permanent toolbar (not Windows).");
}

// Exercise the desktop path with a browser-only mocked Tauri IPC boundary.
// This never invokes Rust, WebView2, a live provider, or Windows permissions.
function installMockIpc() {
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

const setNative = (p, value) => p.evaluate((testValue) => window.__QA_CONTEXT__.setNext(testValue), value);
const calls = (p) => p.evaluate(() => window.__QA_CONTEXT__.sent);
const validUrl = "https://agenciabrasil.ebc.com.br/cultura";
const mockNews = {
  kind: "news", title: "Notícias de hoje", status: "ready", items: [
    { id: "qa-valid", title: "Manchete do teste IPC", summary: "<img src=x onerror=alert(1)>",
      source: "Fonte de teste", url: validUrl, timestamp: "2026-12-25T18:00:00Z" },
    { id: "qa-script", title: "URL de script não pode aparecer", summary: "Inválido", url: "javascript:alert(1)" },
    { id: "qa-internal", title: "Endereço local não pode aparecer", summary: "Inválido", url: "http://127.0.0.1/foo" },
  ],
};

async function signalChecks(p) {
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto(url + "#mic-fixture");
  await p.reload();
  const core = p.locator("#nucleus");
  const signal = state => assertEventually(p, async () => await core.getAttribute("data-signal") === state, state);
  const count = async command => (await calls(p)).filter(v => v.command === command).length;
  await composer(p).waitFor();
  await exact(p,"Falar pelo microfone").click();
  await signal("preparing");
  await assertEventually(p, () => p.evaluate(() =>
    document.querySelector(".core-status-trigger").getBoundingClientRect().bottom <=
      document.querySelector(".console-welcome h1").getBoundingClientRect().top
  ), "A connection notice must not place the microphone status over the greeting");
  await proof(p,"V2-Preparando-IPC.png");
  assert.equal(await core.getAttribute("data-state"), "idle");
  await exact(p,"Cancelar microfone").click();
  await p.evaluate(() => window.__QA_CONTEXT__.resolve());
  await signal("idle");
  await assertEventually(p,async()=>await count("stop_native_mic_recording")===1,"Discard late start");
  await exact(p,"Falar pelo microfone").click();
  await signal("preparing");
  await p.evaluate(() => window.__QA_CONTEXT__.resolve());
  await signal("listening");
  await proof(p,"V2-Escuta-IPC.png");
  await p.keyboard.press("Escape");
  await signal("idle");
  assert.equal(await count("send_message"),0);
  await submit(p,"Uma solicitação de teste");
  await signal("thinking");
  await proof(p,"V2-Processando-IPC.png");
  await exact(p,"Interromper").click();
  await signal("idle");
  assert.equal(await count("cancel_chat"),1);
  await waitForFocus(p,composer(p));
  console.log("PASS mock mic preparation, stale completion, listening, Escape and chat interruption");
}

async function queuedWork(p) {
  await ready(p);
  await submit(p,"Teste de continuidade");
  const turns=async()=> (await calls(p)).filter(v=>v.command==="send_message");
  await assertEventually(p,async()=> (await turns()).length===1,"Initial turn");
  const id=(await turns())[0].id;
  const emit=(name,payload)=>p.evaluate(([n,v])=>window.__QA_CONTEXT__.emit("jarvis:"+n,v),[name,{conversationId:id,...payload}]);
  const finish=()=>emit("chat-event",{type:"done",message:{id:crypto.randomUUID(),role:"assistant",text:"primeira ação",timestamp:new Date().toISOString(),mode:"responding",tool_events:[]}});
  for(const text of ["primeira ","ação"]) await emit("chat-event",{type:"delta",text});
  await p.getByText("primeira ação",{exact:true}).first().waitFor();
  const event={id:"routine",name:"Agenda",prompt:"Verificar horário",occurrence:crypto.randomUUID()};
  await emit("routine-trigger",event);
  await emit("routine-trigger",event);
  await p.waitForTimeout(450);
  assert.equal((await turns()).length,1);
  await finish();
  await assertEventually(p,async()=> (await turns()).length===2,"Queue resumes after done");
  assert.equal((await turns())[1].occurrence,event.occurrence);
  await finish();
  await p.waitForTimeout(600);
  assert.equal((await turns()).length,2);
  for(const approvalId of ["one","two"]) await emit("tool-approval-request",{approvalId,toolName:"write_file",title:"Revisar",description:"Alteração local",argsSummary:"qa.txt"});
  for(const approvalId of ["one","two"]) {
    await exact(p,"Recusar").click();
    await assertEventually(p,async()=> (await calls(p)).some(v=>v.approvalId===approvalId && v.approved===false),"Approval id rejected");
  }
  await emit("file-diff",{id:"snapshot",fileName:"qa.txt",path:"qa.txt",tool:"edit_file",existedBefore:true,oldContent:"alpha",newContent:"beta",timestamp:new Date().toISOString()});
  await navigate(p,"Alterações");
  await exact(p,"Desfazer alteração").click();
  await assertEventually(p,async()=> (await calls(p)).some(v=>v.command==="revert_file_change"),"Undo entered IPC");
  assert.deepEqual((await calls(p)).find(v=>v.command==="revert_file_change"),{command:"revert_file_change",id:"snapshot"});
  console.log("PASS queued routine, deltas, independent denials and ID-only undo over mock IPC");
}

async function nativePath(p) {
  console.log("Testing desktop route against a local mock IPC boundary.");
  await p.addInitScript(installMockIpc);
  await p.emulateMedia({ reducedMotion: "reduce" });
  await ready(p);
  assert.equal(await p.locator("main.web-preview").count(), 0);
  await setNative(p, mockNews);
  await submit(p, "Jarvis, notícias de hoje");
  const news = await opened(p, "news", /ready/);
  await news.getByText("Manchete do teste IPC", { exact: true }).waitFor();
  assert.equal(await news.getByText(/simulaç|simulad|prévia/i).count(), 0);
  assert.equal(await news.locator("img, iframe, script").count(), 0, "Incoming text is not executable markup or embeds");
  assert.ok((await news.innerText()).includes("<img src=x onerror=alert(1)>"), "Unsafe strings remain literal text");
  const source = news.getByRole("button", { name: "Abrir fonte em agenciabrasil.ebc.com.br: Manchete do teste IPC", exact: true });
  assert.equal(await news.getByRole("button", { name: /abrir fonte/i }).count(), 1);
  assert.equal(await news.getByText(/URL de script|Endereço local/).count(), 0);
  assert.deepEqual(await calls(p), [{ command: "get_context_snapshot", kind: "news" }],
    "No provider or navigation call before deliberate source activation");
  await source.click();
  assert.deepEqual((await calls(p)).at(-1), { command: "open_native_browser_window", url: validUrl },
    "One deliberate click sends exactly the validated URL");
  const motif = await news.locator(".context-news-lead").getAttribute("data-motif");
  assert.ok(motif, "Article content selects a visual motif");
  await dismissViaEscape(p);
  console.log("PASS typed IPC snapshot and one guarded source action.");

  await setNative(p, { ...mockNews, items: [{ ...mockNews.items[0], title: "Manchete do teste IPC A" }] });
  await submit(p, "Notícias de hoje");
  const alternative = await opened(p, "news", /ready/);
  assert.notEqual(await alternative.locator(".context-news-lead").getAttribute("data-motif"), motif,
    "Distinct headline can change editorial motif without randomizing the interface");
  await dismissViaEscape(p);

  // Optional proof from previously captured RSS transformed by the actual Rust
  // parser. The captured JSON never ships with the product or the test suite.
  if (process.env.JARVIS_CAPTURED_NEWS_JSON) {
    const captured = JSON.parse(await readFile(process.env.JARVIS_CAPTURED_NEWS_JSON, "utf8"));
    assert.equal(captured.kind, "news");
    assert.equal(captured.status, "ready");
    assert.ok(captured.items.length > 0);
    await setNative(p, captured);
    await submit(p, "Notícias de hoje");
    const realItems = await opened(p, "news", /ready/);
    await realItems.getByText(captured.items[0].title, { exact: true }).waitFor();
    assert.equal(await realItems.locator("article").count(), captured.items.length);
    assert.equal(await realItems.getByRole("button", { name: /abrir fonte em/i }).count(), captured.items.length);
    await proof(p, "JARVIS-noticias-reais-capturadas.png");
    await dismissViaEscape(p);
    console.log(`PASS captured feed presentation: ${captured.items.length} articles in production frontend using mock IPC; no network or Windows claim.`);
  }

  await setNative(p, { kind: "notifications", title: "Notificações do Jarvis", status: "empty",
    message: "Nenhum aviso de teste por aqui.", items: [] });
  await submit(p, "Jarvis, mostre as notificações");
  const empty = await opened(p, "notifications", /empty/);
  await empty.getByText("Nenhum aviso de teste por aqui.", { exact: true }).waitFor();
  assert.equal(await empty.locator("a[href]").count(), 0);
  assert.equal(await p.locator("#nucleus[data-projection]").count(), 0);
  await proof(p, "V2-Vazio-IPC.png");
  await dismissViaEscape(p);

  await setNative(p, "reject");
  await submit(p, "Jarvis, mostre as notícias de hoje");
  const error = await opened(p, "news", /error/);
  assert.equal(await error.locator("a[href]").count(), 0);
  assert.equal(await p.locator("#nucleus[data-projection]").count(), 0);
  await proof(p, "V2-Erro-IPC.png");
  assert.equal(await error.getByText("Manchete do teste IPC").count(), 0);
  assert.equal(await error.getByText(/simulaç|simulad|prévia|mock network failure/i).count(), 0,
    "Native failure cannot be relabeled as demo or expose underlying error details");
  await dismissViaEscape(p);

  // The same path must work for a voice event, not just clicks or typed input.
  await setNative(p, { kind: "notifications", title: "Notificações do Jarvis", status: "ready",
    items: [{ id: "timer:qa", title: "Foco", timestamp: new Date(Date.now()+60000).toISOString() }, { id: "voice", title: "Timer de teste concluído", summary: "Recebido via IPC de teste.", priority: "important" }] });
  await p.evaluate(() => window.__QA_CONTEXT__.emit("jarvis:wake-triggered", { command: "Mostre as notificações" }));
  const voice = await opened(p, "notifications", /ready/);
  await voice.getByText("Timer de teste concluído", { exact: true }).waitFor();
  assert.match(await voice.getByRole("timer").innerText(), /^00:\d\d:\d\d$/);
  await assertEventually(p, () => p.locator(".core-viewport").evaluate(el => {
    const frame = el.getBoundingClientRect();
    const canvas = el.querySelector("canvas")?.getBoundingClientRect();
    return canvas && Math.abs(canvas.width - frame.width) < 2 && Math.abs(canvas.height - frame.height) < 2;
  }), "Canvas fills the transformed viewport with reduced motion");
  await proof(p, "JARVIS-Nucleo-06-Timer-IPC.png");
  assert.equal(await voice.getAttribute("data-variant"), "priority", "A real important item changes notification composition");
  await dismissViaEscape(p, false);
  console.log("PASS empty/error handling and voice event routing.");

  // A slow snapshot may not reopen a dismissed overlay or spill over to a new conversation.
  await setNative(p, "delay");
  await submit(p, "Notícias de hoje");
  await opened(p, "news", /loading/);
  assert.equal(await p.locator("#nucleus[data-projection]").count(), 0);
  await dismissViaEscape(p);
  await navigate(p, "Nova conversa pelo menu");
  await p.evaluate((data) => window.__QA_CONTEXT__.resolve(data), mockNews);
  await p.waitForTimeout(300);
  assert.equal(await dialog(p).count(), 0, "An abandoned request cannot reopen after new chat");
  assert.equal(await p.getByText("Manchete do teste IPC").count(), 0);

  // Mock the embedded WebView2 child: it must be hidden while the overlay is
  // active and resume after close. Focus returns to the browser chat opener.
  await p.evaluate(() => window.__QA_CONTEXT__.emit("jarvis:browser-panel", {
    open: true, url: "https://example.com/", title: "Navegador IPC de teste",
  }));
  const browserInput = p.getByRole("textbox", { name: "Mensagem no navegador", exact: true });
  await browserInput.waitFor();
  const lastVisible = () => p.evaluate(() => window.__QA_CONTEXT__.visibility.at(-1));
  await assertEventually(p, async () => await lastVisible() === true, "Child WebView2 must be shown when its panel opens");
  await setNative(p, mockNews);
  await browserInput.fill("Notícias de hoje");
  await browserInput.press("Enter");
  await opened(p, "news", /ready/);
  await assertEventually(p, async () => await lastVisible() === false, "Overlay must hide child WebView2");
  await dismissViaEscape(p, false);
  await waitForFocus(p, browserInput);
  await assertEventually(p, async () => await lastVisible() === true, "Child WebView2 must resume after close");
  console.log("PASS mocked desktop IPC: real frontend routing, no provider, literal text and URL validation, empty/error, voice dispatch, stale reply cancellation, child WebView hide/resume + focus. No Rust/Windows claim.");
}

async function nativeMascotPath(p) {
  // Same production UI entry point, in exactly the logical size of the
  // desktop pet window. The state stream and IPC remain controlled mocks.
  await p.setViewportSize({ width: 264, height: 272 });
  await p.emulateMedia({ reducedMotion: "no-preference" });
  await p.goto(new URL("?window=mascot", url).href);
  const buddy = p.locator(".mascot-window-stage .mascot-buddy");
  const avatar = exact(p, "Interagir com o mascote J.A.R.V.I.S.");
  const skinMenu = p.getByRole("menu", { name: "Menu rápido do mascote" });
  await buddy.waitFor();
  await avatar.waitFor();

  const emit = (mode, extra = {}) => p.evaluate((payload) =>
    window.__QA_CONTEXT__.emit("jarvis:mascot-state", payload),
    { mode, speaking: false, theme: "cyan", reduced: false, reaction: null, ...extra });
  const expectMode = async (id, mode, pose) => {
    const art = sprite(avatar, id);
    await assertEventually(p, async () =>
      await art.getAttribute("data-mode") === mode &&
      (!pose || await art.getAttribute("data-pose") === pose),
      `Actual event updates ${id} to mode ${mode} / pose ${pose ?? "(any)"}`);
    return art;
  };
  const animationState = (art) => art.evaluate((el) => {
    const list = [el, ...el.querySelectorAll("*")].flatMap((node) =>
      getComputedStyle(node).animationName.split(", ").filter((name) => name !== "none"));
    for (const pseudo of ["::before", "::after"]) {
      list.push(...getComputedStyle(el, pseudo).animationName.split(", ").filter((name) => name !== "none"));
    }
    return list;
  });

  for (const [label, id] of SKINS.filter(([, id]) => id !== "classic")) {
    await avatar.click({ button: "right" });
    await skinMenu.getByRole("menuitemradio", { name: label, exact: true }).click();
    await hidden(skinMenu);
    await p.mouse.move(1, 1);
    await avatar.blur();
    await emit("idle", { reduced: true });
    const idle = await expectMode(id, "idle", "idle");
    const start = await atlasStats(idle);
    await checkFit(p, idle, `Actual ${id} pet artwork fits 264×272`);
    if (id === "pixel") assert.equal(start.rendering, "pixelated", "Pixel art remains sharp in the compact renderer");
    await proof(p, `JARVIS-mascote-${id}.png`, true);

    await emit("listening");
    const listening = await expectMode(id, "listening", "listening");
    const receive = await animationState(listening);
    const listenPosition = await listening.evaluate((el) => getComputedStyle(el).backgroundPosition);
    assert.notEqual(listenPosition, start.position, "Listening selects another atlas cell");
    assert.ok(receive.length > 0, "Listening is visibly animated when motion is on");

    await emit("thinking");
    const thinking = await expectMode(id, "thinking", "thinking");
    const thinkPosition = await thinking.evaluate((el) => getComputedStyle(el).backgroundPosition);
    const thinkAnimations = await animationState(thinking);
    assert.ok(thinkAnimations.length > 0, "Thinking has its own animation");
    assert.notEqual(thinkPosition, listenPosition);
    assert.notDeepEqual(thinkAnimations, receive, "Different actual modes use distinct motion");

    await emit("responding", { speaking: true });
    const speaking = await expectMode(id, "responding", "delighted");
    assert.equal(await speaking.getAttribute("data-talking"), "true", "Speech event reaches the sprite");

    await emit("alert");
    const alert = await expectMode(id, "alert", "listening");
    assert.equal(await alert.getAttribute("data-alert"), "true", "Alert event reaches the display");

    await emit("idle", { reaction: "cheer" });
    const delighted = await expectMode(id, "idle", "delighted");
    assert.equal(await delighted.getAttribute("data-reaction"), "cheer");
    const delightedPosition = await delighted.evaluate((el) => getComputedStyle(el).backgroundPosition);
    assert.equal(new Set([start.position, listenPosition, thinkPosition, delightedPosition]).size, 4,
      "Every pose selects a unique atlas quadrant");
    assert.ok((await animationState(delighted)).length > 0, "Completion reaction animates");

    await emit("thinking", { reduced: true });
    const reduced = await expectMode(id, "thinking", "thinking");
    await assertEventually(p, () => animationState(reduced).then((animations) => animations.length === 0),
      "Reduced-motion event suppresses nonessential animation");
    console.log(`PASS live UI events (mock IPC): ${label} idle/listening/thinking/responding/alert/completion, unique poses and reduced motion; full standalone capture.`);
  }

  // The detached pet must still be able to send existing action requests.
  await emit("idle", { reduced: true });
  await avatar.focus();
  await buddy.getByRole("button", { name: "Nova conversa rápida" }).click();
  assert.deepEqual((await calls(p)).at(-1), { command: "mascot_action", action: "open_chat" });
  await emit("listening", { reduced: true });
  await buddy.getByRole("button", { name: "Ativar microfone pelo mascote" }).click();
  assert.deepEqual((await calls(p)).at(-1), { command: "mascot_action", action: "listen" });

  // A main-window change should be reflected in the detached window.
  await p.evaluate(({ key, next }) => {
    const old = localStorage.getItem(key);
    localStorage.setItem(key, next);
    window.dispatchEvent(new StorageEvent("storage", { key, oldValue: old, newValue: next, storageArea: localStorage }));
  }, { key: SKIN_KEY, next: "robot-3d" });
  await assertEventually(p, () => buddy.getAttribute("data-skin").then((v) => v === "robot-3d"), "Storage change updates the detached pet");
  await p.evaluate(({ key, next }) => {
    localStorage.setItem(key, next);
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: next, storageArea: localStorage }));
  }, { key: SKIN_KEY, next: "pixel" });
  await assertEventually(p, () => buddy.getAttribute("data-skin").then((v) => v === "pixel"), "Pixel default restored");
}

try {
  const chromiumPath = process.env.JARVIS_TEST_CHROMIUM;
  const args = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
  if (chromiumPath) args.push("--no-sandbox", "--disable-dev-shm-usage", "--single-process");
  browser = await chromium.launch({
    ...(chromiumPath ? { executablePath: chromiumPath } : { channel: "chrome" }),
    headless: true, args,
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    if (target.origin === localOrigin || target.protocol === "data:" || target.protocol === "blob:") {
      return route.continue();
    }
    external.add(target.origin);
    return route.abort();
  });
  const browserPage = await context.newPage();
  browserPage.on("pageerror", (err) => errors.push(String(err)));
  await browserPreview(browserPage);
  await browserPage.close();
  const nativePage = await context.newPage();
  nativePage.on("pageerror", (err) => errors.push(String(err)));
  nativePage.on("dialog", (record) => {
    errors.push("Unexpected JS dialog " + record.message());
    void record.dismiss();
  });
  await nativePath(nativePage);
  await queuedWork(nativePage);
  await nativeMascotPath(nativePage);
  await signalChecks(nativePage);
  assert.deepEqual([...external], [], "No fixture network calls");
  assert.deepEqual(errors, [], "No uncaught page errors");
  console.log("PASS contextual integration; no external requests or page errors. Captures:", output);
} finally {
  await browser?.close();
  if (production) await new Promise((resolve, reject) => server.httpServer.close((e) => e ? reject(e) : resolve()));
  else await server.close();
}

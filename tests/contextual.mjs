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
      const feedback = panel.locator(".context-feedback");
      const dataStatus = await feedback.count() ? await feedback.getAttribute("data-status") : "ready";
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

async function proof(p, name) {
  const png = await p.screenshot({ path: path.join(output, name), animations: "disabled" });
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

async function mascots(p) {
  await p.setViewportSize({ width: 1440, height: 900 });
  const buddy = p.locator(".core-mascot-dock .mascot-buddy");
  const avatar = exact(p, "Interagir com o mascote J.A.R.V.I.S.");
  const skinMenu = p.getByRole("menu", { name: "Menu rápido do mascote" });
  const skinRadio = (label) => skinMenu.getByRole("menuitemradio", { name: label, exact: true });

  await avatar.waitFor();
  await assertEventually(p, () => buddy.getAttribute("data-skin").then((v) => v === "sentinel"), "Sentinela is the fresh default");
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
  assert.equal(await skinRadio("Sentinela").getAttribute("aria-checked"), "true");
  assert.equal(await skinMenu.getByRole("menuitemradio").count(), 4);
  await checkFit(p, skinMenu, "Skin menu stays inside viewport");
  await proof(p, "JARVIS-06-mascotes-menu.png");
  await p.keyboard.press("Escape");
  await hidden(skinMenu);
  await waitForFocus(p, avatar);

  for (const [label, id] of [["Órbita", "orbital"], ["Vesper", "vesper"], ["Clássico", "classic"], ["Sentinela", "sentinel"]]) {
    await avatar.click({ button: "right" });
    await skinRadio(label).click();
    await hidden(skinMenu);
    assert.equal(await buddy.getAttribute("data-skin"), id);
    await (id === "classic" ? avatar.locator("canvas") : avatar.locator(`svg[data-skin="${id}"]`)).waitFor();
    await waitForFocus(p, avatar);
  }
  await avatar.click({ button: "right" });
  await skinRadio("Órbita").click();
  await p.reload();
  await assertEventually(p, () => buddy.getAttribute("data-skin").then((v) => v === "orbital"), "Selection persists after reload");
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

  // Exercise the separate mascot renderer without implying a Windows run.
  const mascotUrl = new URL("?window=mascot", url);
  await p.setViewportSize({ width: 420, height: 480 });
  await p.goto(mascotUrl.href);
  await p.locator(".mascot-window-stage .mascot-buddy[data-skin=orbital]").waitFor();
  await avatar.click({ button: "right" });
  await checkFit(p, skinMenu, "Floating mascot selector fits the compact window");
  await proof(p, "JARVIS-07-mascotes-janela-renderizador.png");
  await p.keyboard.press("Escape");
  console.log("PASS mascot browser renderer: four art selections, keyboard menu/focus, reaction, persistence and disable, no permanent idle toolbar; standalone renderer (not Windows).");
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
      if (command === "open_native_browser_window") {
        sent.push({ command, url: args.url });
        return;
      }
      if (command === "send_message") {
        sent.push({ command });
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
        elevenlabs: { configured: false, preview: null },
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
  await dismissViaEscape(p);

  await setNative(p, "reject");
  await submit(p, "Jarvis, mostre as notícias de hoje");
  const error = await opened(p, "news", /error/);
  assert.equal(await error.locator("a[href]").count(), 0);
  assert.equal(await error.getByText("Manchete do teste IPC").count(), 0);
  assert.equal(await error.getByText(/simulaç|simulad|prévia|mock network failure/i).count(), 0,
    "Native failure cannot be relabeled as demo or expose underlying error details");
  await dismissViaEscape(p);

  // The same path must work for a voice event, not just clicks or typed input.
  await setNative(p, { kind: "notifications", title: "Notificações do Jarvis", status: "ready",
    items: [{ id: "voice", title: "Timer de teste concluído", summary: "Recebido via IPC de teste.", priority: "important" }] });
  await p.evaluate(() => window.__QA_CONTEXT__.emit("jarvis:wake-triggered", { command: "Mostre as notificações" }));
  const voice = await opened(p, "notifications", /ready/);
  await voice.getByText("Timer de teste concluído", { exact: true }).waitFor();
  assert.equal(await voice.getAttribute("data-variant"), "priority", "A real important item changes notification composition");
  await dismissViaEscape(p, false);
  console.log("PASS empty/error handling and voice event routing.");

  // A slow snapshot may not reopen a dismissed overlay or spill over to a new conversation.
  await setNative(p, "delay");
  await submit(p, "Notícias de hoje");
  await opened(p, "news", /loading/);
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
  assert.deepEqual([...external], [], "No fixture network calls");
  assert.deepEqual(errors, [], "No uncaught page errors");
  console.log("PASS contextual integration; no external requests or page errors. Captures:", output);
} finally {
  await browser?.close();
  if (production) await new Promise((resolve, reject) => server.httpServer.close((e) => e ? reject(e) : resolve()));
  else await server.close();
}

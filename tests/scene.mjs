import assert from "node:assert/strict";
import { mkdir, realpath } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

export async function verifyAssistant(
  page,
  screenshotPath,
  options = { isDesktop: false },
) {
  const main = page.getByRole("main");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const navigate = async (name) => {
    await button("Abrir navegação").click();
    await button(name).click();
  };
  const state = (name) =>
    main.and(page.locator(`[data-state="${name}"]`)).waitFor();
  const message = page.getByRole("textbox", { name: "Mensagem", exact: true });

  const submit = async (text, result) => {
    await message.fill(text);
    await Promise.all([state("thinking"), button("Enviar").click()]);
    await state(result);
  };

  await state("idle");
  assert.equal(
    await message.evaluate((el) => el.tagName),
    "TEXTAREA",
  );
  await page.locator("canvas").first().waitFor();

  await button("Modo imersivo").click();
  await message.waitFor({ state: "hidden" });
  await button("Sair do modo imersivo").click();
  await message.waitFor();

  // History and persistent Memory drawer checks
  await navigate("Histórico da conversa");
  await page.getByRole("log", { name: "Histórico da conversa" }).waitFor();
  await page.getByRole("tab", { name: /^Memória/ }).click();
  const memInput = page.getByRole("textbox", { name: "Nova memória", exact: true });
  await memInput.fill("Preferência de teste E2E");
  await button("Salvar").click();
  await page.getByText("Preferência de teste E2E", { exact: true }).waitFor();
  const confirmation = async accept => {
    const dialog = page.waitForEvent("dialog");
    const click = button("Remover memória").click();
    const prompt = await dialog;
    const expected = prompt.type() === "confirm" && prompt.message().includes("Excluir esta memória");
    if (expected && accept) await prompt.accept();
    else await prompt.dismiss();
    await click;
    assert.ok(expected);
  };
  await confirmation(false);
  await page.getByText("Preferência de teste E2E", { exact: true }).waitFor();
  await confirmation(true);
  await page
    .getByText("Preferência de teste E2E", { exact: true })
    .waitFor({ state: "detached" });
  await button("Fechar histórico").click();
  await page.getByRole("dialog").waitFor({ state: "detached" });

  if (!options.isDesktop) {
    await submit("Olá", "responding");
    await state("idle");
    await submit("alerta", "alert");
  }

  const png = await page.screenshot({ path: screenshotPath });
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.ok(png.readUInt32BE(16) > 0 && png.readUInt32BE(20) > 0);

  await navigate("Ajustes");

  await page.getByRole("tab", { name: "IA", exact: true }).click();
  const providerSelect = page.getByRole("combobox", { name: "Provedor de IA" });
  await providerSelect.selectOption("chatgpt");
  await button("Entrar com ChatGPT (OAuth)").waitFor();
  await providerSelect.selectOption("gemini");
  await button("Conta Google (OAuth)").click();
  await button("Entrar com Google (OAuth)").waitFor();
  await button("Chave da API (AI Studio)").click();

  await page.getByRole("tab", { name: "Voz", exact: true }).click();
  const ttsEngineSelect = page.getByRole("combobox", { name: "Motor de voz" });
  assert.equal(await ttsEngineSelect.inputValue(), "elevenlabs");
  const replyModeSelect = page.getByRole("combobox", { name: "Economia de créditos" });
  assert.equal(await replyModeSelect.inputValue(), "brief");
  await page.getByRole("combobox", { name: "Modelo ElevenLabs" }).waitFor();
  await page.getByRole("textbox", { name: "Voice ID da ElevenLabs" }).waitFor();
  await button("Testar voz").waitFor();

  await page.getByRole("tab", { name: "Sistema", exact: true }).click();
  await page.getByRole("combobox", { name: "Modo de permissão" }).selectOption("review");

  await page.getByRole("tab", { name: "Visual", exact: true }).click();
  await page.getByLabel("Qualidade gráfica").selectOption("Low");
  await page.getByLabel("Reduzir movimento").check();
  await page.waitForTimeout(200);
  await button("Fechar ajustes").click();

  await page.reload();
  await state("idle");

  await navigate("Ajustes");
  await page.getByRole("tab", { name: "Sistema", exact: true }).click();
  assert.equal(
    await page.getByRole("combobox", { name: "Modo de permissão" }).inputValue(),
    "review",
  );
  await page.getByRole("tab", { name: "Visual", exact: true }).click();
  assert.equal(
    await page.getByLabel("Qualidade gráfica").inputValue(),
    "Low",
  );
  assert.ok(await page.getByLabel("Reduzir movimento").isChecked());
  await button("Fechar ajustes").click();

  // Agents remains reachable through the compact navigation.
  await navigate("Agentes");
  await page.getByRole("heading", { name: "Central de agentes" }).waitFor();
  await navigate("Conversa");
  await message.waitFor();
  await button("Abrir navegação").click();
  assert.equal(await button("Navegador").count(), 0);
  await button("Fechar navegação").click();

  if (!options.isDesktop) {
    // Trigger contextual browser split-pane via chat (Codex-style)
    await message.fill("abre o navegador embutido");
    await button("Enviar").click();
    await page.getByRole("textbox", { name: "Barra de endereço" }).waitFor();
    await button("Abrir navegação").click();
    await button("Navegador").waitFor();
    await button("Fechar navegação").click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(path.dirname(screenshotPath), "assistant-browser.png") });

    // Close browser tab and verify it vanishes cleanly
    await button("Fechar navegador").click();
    await message.waitFor();
    await button("Abrir navegação").click();
    assert.equal(await button("Navegador").count(), 0);
    await button("Fechar navegação").click();

    // Trigger an agent via chat and inspect the mission in its permanent workspace.
    await state("idle");
    await message.fill("crie um agente para pesquisar IA");
    await button("Enviar").click();
    await navigate("Agentes");
    await page.getByRole("heading", { name: "Central de agentes" }).waitFor();
    await page.getByText("Concluído", { exact: true }).first().waitFor();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(path.dirname(screenshotPath), "assistant-agents.png") });
    await navigate("Conversa");
    await message.waitFor();
  }

  console.log(`Verified assistant states and saved ${screenshotPath}`);
}

async function runBrowserTest() {
  const { createServer, preview } = await import("vite");
  const production = process.env.JARVIS_TEST_PRODUCTION === "1";
  const server = production
    ? await preview({
      build: { outDir: process.env.JARVIS_DIST_DIR || "dist" },
      preview: { port: 0, host: "127.0.0.1" },
    })
    : await createServer({
      server: { port: 0, host: "127.0.0.1", fs: { allow: [process.cwd(), await realpath("node_modules")] } },
    });
  let browser;
  try {
    if (!production) await server.listen();
    const executablePath = process.env.JARVIS_TEST_CHROMIUM;
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : { channel: "chrome" }),
      args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        ...(executablePath ? ["--no-sandbox", "--disable-dev-shm-usage", "--single-process"] : [])],
    });
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (msg) => {
      if (msg.type() === "error" && !msg.text().includes("404 (Not Found)")) {
        errors.push(msg.text());
      }
    });
    const base = server.resolvedUrls.local[0];
    await page.route("**/*", (route) => {
      const requestUrl = new URL(route.request().url());
      if (requestUrl.origin === new URL(base).origin || requestUrl.protocol === "data:") return route.continue();
      if (route.request().resourceType() === "document") {
        return route.fulfill({ contentType: "text/html", body: "<title>Página de teste local</title><p>Prévia de navegação</p>" });
      }
      return route.abort();
    });
    await page.goto(base);
    await page
      .getByRole("heading", { name: /O assistente nativo do Windows para/i })
      .waitFor();
    await page
      .getByRole("button", { name: /Abrir prévia interativa/i })
      .click();
    const screenshotDir = process.env.JARVIS_SCREENSHOTS ?? "docs";
    await mkdir(screenshotDir, { recursive: true });
    await verifyAssistant(page, path.join(screenshotDir, "assistant.png"), { isDesktop: false });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if (production) await new Promise((resolve, reject) => server.httpServer.close((e) => e ? reject(e) : resolve()));
    else await server.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await runBrowserTest();
}

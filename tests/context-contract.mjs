import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyContextRequest, classifyContextRequests, contextTitle, safeContextUrl, sanitizeContextPayload,
} from "../src/context-contract.ts";

const news = { kind: "news", simulated: false };
const notifications = { kind: "notifications", simulated: false };
const item = { id: "story", title: "Uma notícia", summary: "Um resumo", url: "https://www.agencia.example.com/artigo" };

test("spoken and typed direct commands, including a combined briefing", () => {
  for (const input of [
    "JARVIS, me dê as notícias de hoje.", "Ei Jarvis! Mostra as manchetes de hoje",
    "Notícias recentes", "mostre o boletim de notícias", "What are today's news?",
    "Quais são as notícias do dia?", "Pode me mostrar as notícias, por favor?",
  ]) assert.equal(classifyContextRequest(input), "news", input);
  for (const input of [
    "Me dá minhas notificações!", "Abra as notificações do Jarvis.",
    "show me my notifications", "Jarvis, notificações", "Por favor, liste meus avisos do app",
  ]) assert.equal(classifyContextRequest(input), "notifications", input);
  assert.deepEqual(classifyContextRequests("Jásis, me dê as notificações, as notícias de hoje."), ["notifications", "news"]);
  assert.deepEqual(classifyContextRequests("notícias de hoje, e leia as notificações"), ["news", "notifications"]);
  assert.deepEqual(classifyContextRequests("notícias e notícias de hoje"), ["news"]);
});

test("quoted, hypothetical, negated, unrelated, OS-specific and mixed commands stay chat", () => {
  for (const input of [
    'Repita "mostre minhas notificações"', '"notícias de hoje"',
    "não me dê as notícias de hoje", "não quero ver notícias",
    "Se eu pedir notícias de hoje, o que você faz?", "O que significa notificações?",
    "Crie um app de notícias", "Me fale notícias sobre futebol", "notificações do Windows",
    "as notícias de hoje e abra um programa", "notícias; execute o comando",
    "mostre as notificações\ne apague tudo", "Por que não mostrar as notícias?",
    "notícias de amanhã", "Quero ver notificações de outros apps",
    "notícias ".repeat(50),
  ]) assert.deepEqual(classifyContextRequests(input), [], input);
});

test("only explicit safe web URLs can become source links", () => {
  assert.equal(safeContextUrl("https://Exemplo.com.br/a?b=1#fonte"), "https://exemplo.com.br/a?b=1#fonte");
  assert.equal(safeContextUrl("HTTP://example.com:80"), "http://example.com/");
  for (const url of [
    "javascript:alert(1)", "data:text/html,x", "file:///c:/Users/a", "mailto:someone@example.com",
    " https://example.com", "//example.com", "https:example.com", "https:///example.com",
    "https://example.com:8080", "https://x:secret@example.com/", "https://@example.com",
    "https://127.0.0.1/", "https://2130706433/", "https://[::1]/", "http://192.168.1.1",
    "https://foo.LOCAL/", "https://foo.internal./", "https://localhost/", "https://homelab/",
    "https://g1.globo.com\\@evil.test/a", "https://g1.globo.com/\nfoo",
    "https://g1.globo.com/\u202eexe.txt", "https://\u200bexample.com/",
    "https://example.com/" + "x".repeat(2049), {}, null,
  ]) assert.equal(safeContextUrl(url), undefined, String(url));
});

test("native/preview boundaries and malformed states", () => {
  for (const payload of [
    null, "notícias", {}, {kind: "news", items: {}}, {kind: "notification", items: []},
    {kind: "news", items: [], status: "unknown"}, {kind: "news", items: [item], status: "loading"},
    {kind: "news", items: [item], status: "empty"}, {kind: "news", items: [], status: "ready"},
    {kind: "news", items: [item], simulated: true},
    {kind: "news", items: [{ ...item, url: "javascript:alert(1)" }]},
  ]) assert.equal(sanitizeContextPayload(payload, news), null, JSON.stringify(payload));
  assert.equal(sanitizeContextPayload({kind: "news", items: []}, notifications), null);
  assert.deepEqual(sanitizeContextPayload({kind: "news", items: []}, news),
    {kind: "news", title: contextTitle("news"), items: [], status: "empty", simulated: false});
  const preview = sanitizeContextPayload({kind: "news", items: [item]}, {kind: "news", simulated: true});
  assert.equal(preview.simulated, true);
  assert.equal(preview.status, "ready");
  assert.equal(preview.items[0].url, undefined);
});

test("deduplicate visible stories, bound display data, and ignore undeclared fields", () => {
  const result = sanitizeContextPayload({
    kind: "news", title: " B\u202eri", arbitraryHtml: "ignored", items: [
      { ...item, id: "\u0000 " + item.id, summary: " 🛰️ ".repeat(500), timestamp: "2026-12-25T12:34:56-03:00", script: "ignored" },
      { ...item, id: "duplicate", url: item.url + "?utm_campaign=preview#section" },
      { ...item, url: "https://something.com.br/other" },
      { ...item, id: "second", url: "https://something.com.br/another", priority: "big", timestamp: "2026-02-30T11:12:13Z" },
      ...Array.from({length: 40}, (_, i) => ({ ...item, id: "news-" + i, url: item.url + "/" + i })),
    ],
  }, news);
  assert.equal(result.items.length, 12);
  assert.equal(result.title, "Bri");
  assert.equal(result.status, "ready");
  assert.equal(result.items[0].id, item.id);
  assert.equal(result.items[0].timestamp, "2026-12-25T15:34:56.000Z");
  assert.ok(Array.from(result.items[0].summary).length <= 600);
  assert.equal(result.items[1].id, "second");
  assert.equal(result.items[1].priority, undefined);
  assert.equal(result.items[1].timestamp, undefined);
  assert.equal(result.arbitraryHtml, undefined);
  assert.equal(result.items[0].script, undefined);
});

test("notifications retain useful plain text, not deep links or arbitrary actions", () => {
  const result = sanitizeContextPayload({
    kind: "notifications", items: [
      {id: "timer", title: "<b>Levantamento</b>", summary: "Timer\n   ativo", url: "https://example.com/", timestamp: "2028-02-29T01:02:03.222944Z", action: "shell"},
      {id: "agent", title: "Agente", summary: "Concluiu", source: "Agentes", priority: "important", timestamp: "amanhã"},
    ],
  }, notifications);
  assert.equal(result.items[0].title, "<b>Levantamento</b>"); // Render as React text, never HTML.
  assert.equal(result.items[0].summary, "Timer ativo");
  assert.equal(result.items[0].url, undefined);
  assert.equal(result.items[0].action, undefined);
  assert.equal(result.items[0].timestamp, "2028-02-29T01:02:03.222Z");
  assert.equal(result.items[1].timestamp, undefined);
  assert.equal(result.items[1].priority, "important");
  assert.equal(sanitizeContextPayload({kind: "notifications", items: [], status: "error",
    message: "Falha\n    de rede"}, notifications).message, "Falha de rede");
});

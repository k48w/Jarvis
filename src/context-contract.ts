/**
 * Narrow data boundary for on-demand surfaces. The caller chooses the kind and
 * whether it is a preview; model text is never a source of surface payloads.
 * All fields are display text, not HTML, Markdown, commands, or image URLs.
 */
export type ContextKind = "news" | "notifications";
export type ContextStatus = "loading" | "empty" | "error" | "ready";
export type ContextPriority = "normal" | "important";

export interface ContextItem {
  id: string;
  title: string;
  summary: string;
  source?: string;
  url?: string;
  timestamp?: string;
  activity?: "timer" | "elapsed" | "routine" | "agent";
  priority?: ContextPriority;
}

export interface ContextPayload {
  kind: ContextKind;
  title: string;
  items: ContextItem[];
  simulated?: boolean;
  status?: ContextStatus;
  message?: string;
}

const MAX_ITEMS = 12;
const MAX_INPUT_ITEMS = 36;
const BIDI_OR_INVISIBLE = /[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;
const URL_FORBIDDEN = /[\s\\\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u;

const toRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;

function cleanText(value: unknown, limit: number): string | undefined {
  if (typeof value !== "string") return undefined;
  // Bound work before normalization too, while allowing room for whitespace.
  const cleaned = value.slice(0, limit * 4)
    .normalize("NFC")
    .replace(BIDI_OR_INVISIBLE, "")
    .replace(/[\u0000-\u001f\u007f-\u009f\s]+/gu, " ")
    .replace(/[\uD800-\uDFFF]/gu, "\ufffd")
    .trim();
  const chars = Array.from(cleaned);
  if (!chars.length) return undefined;
  return chars.length > limit ? chars.slice(0, limit - 1).join("").trimEnd() + "…" : cleaned;
}

/**
 * Only render navigable links to normal public-looking domains. This is a
 * presentation filter, not a DNS/redirect or server-side fetch policy. Links
 * still need explicit user activation and must never be loaded as embeds.
 */
export function safeContextUrl(input: unknown): string | undefined {
  if (typeof input !== "string" || input.length > 2048 || !/^https?:\/\//i.test(input)
    || URL_FORBIDDEN.test(input)) return undefined;
  let parsed: URL;
  try { parsed = new URL(input); } catch { return undefined; }
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
    parsed.username || parsed.password || parsed.port) return undefined;
  const authority = input.slice(input.indexOf("://") + 3).split(/[/?#]/, 1)[0];
  if (!authority || authority.includes("@")) return undefined;
  const host = parsed.hostname.replace(/\.$/, "").toLowerCase();
  const labels = host.split(".");
  if (host.length > 253 || labels.length < 2 ||
    labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return undefined;
  const tld = labels.at(-1) ?? "";
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(tld) ||
    /^(?:localhost|local|internal|lan|home|test|invalid|example|onion|arpa)$/.test(tld)) return undefined;
  return parsed.href.length <= 2048 ? parsed.href : undefined;
}

function cleanTimestamp(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 40) return undefined;
  const match = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.exec(value);
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const maxDay = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  if (day < 1 || day > maxDay || hour > 23 || minute > 59 || second > 59) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

export function contextTitle(kind: ContextKind): string {
  return kind === "news" ? "Notícias" : "Notificações do Jarvis";
}

function dedupUrl(url: string): string {
  const key = new URL(url);
  key.hash = "";
  const trackingNames = new Set<string>();
  key.searchParams.forEach((_value, name) => {
    if (/^(?:utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(name)) trackingNames.add(name);
  });
  trackingNames.forEach((name) => key.searchParams.delete(name));
  key.searchParams.sort();
  return key.href;
}

/**
 * Validate only the result of the dedicated contextual IPC call or a bundled
 * fixture. The simulated flag is set by the runtime, never opted into by data.
 */
export function sanitizeContextPayload(
  raw: unknown,
  options: { kind: ContextKind; simulated: boolean },
): ContextPayload | null {
  const { kind, simulated } = options;
  const payload = toRecord(raw);
  if ((kind !== "news" && kind !== "notifications") || typeof simulated !== "boolean"
    || !payload || payload.kind !== kind || !Array.isArray(payload.items)
    || (payload.simulated !== undefined && typeof payload.simulated !== "boolean")
    || (!simulated && payload.simulated === true)) return null;
  const state = payload.status;
  if (state !== undefined && state !== "loading" && state !== "error" &&
    state !== "empty" && state !== "ready") return null;
  if ((state === "loading" || state === "error" || state === "empty") && payload.items.length > 0) return null;

  const items: ContextItem[] = [];
  const ids = new Set<string>(), urls = new Set<string>();
  for (const rawItem of payload.items.slice(0, MAX_INPUT_ITEMS)) {
    const item = toRecord(rawItem);
    if (!item) continue;
    const id = cleanText(item.id, 128);
    const title = cleanText(item.title, 160);
    if (!id || !title || ids.has(id)) continue;
    // Notifications are local records, not executable deep links.
    const url = kind === "news" && !simulated ? safeContextUrl(item.url) : undefined;
    if (kind === "news" && !simulated && !url) continue;
    const urlKey = url ? dedupUrl(url) : undefined;
    if (urlKey && urls.has(urlKey)) continue;
    ids.add(id);
    if (urlKey) urls.add(urlKey);
    const summary = cleanText(item.summary, 600) ?? "";
    const source = cleanText(item.source, 80);
    const timestamp = cleanTimestamp(item.timestamp);
    const priority = item.priority === "important" || item.priority === "normal" ? item.priority : undefined;
    items.push({
      id, title, summary,
      ...(kind === "notifications" && /^(timer|elapsed|routine|agent):/.test(id)
        ? { activity: id.split(":")[0] as ContextItem["activity"] } : {}),
      ...(source && { source }),
      ...(url && { url }),
      ...(timestamp && { timestamp }),
      ...(priority && { priority }),
    });
    if (items.length === MAX_ITEMS) break;
  }
  // A broken or rejected response is different from a source with no entries.
  if (!items.length && (payload.items.length > 0 || state === "ready")) return null;
  const message = cleanText(payload.message, 360);
  return {
    kind, title: cleanText(payload.title, 160) ?? contextTitle(kind), items,
    status: state ?? (items.length ? "ready" : "empty"), simulated,
    ...(message && { message }),
  };
}

const REQUEST_PREFIX = /^(?:(?:por favor[, ]+)?(?:me )?(?:mostre|mostra|de|da|diga|diz|fale|fala|leia|le|liste|lista|abra|abre|traga|traz|exiba|exibe|quero ver|quero saber|quais sao|o que tem em|o que saiu n[ao]s|pode (?:me )?(?:mostrar|dar|dizer|ler|listar|abrir|trazer|exibir)) |(?:can you )?(?:please )?(?:show me|give me|list|read|open|what are) )/;
const NEWS = /^(?:(?:as |a |um |o |the )?(?:ultimas noticias|noticias(?: (?:de hoje|do dia|recentes|atuais))?|manchetes(?: (?:de hoje|do dia|recentes))?|(?:resumo|boletim) (?:de|das) noticias(?: de hoje)?|(?:today'?s news|latest news|news today|news|headlines|news briefing|daily briefing)))$/;
const NOTIFICATIONS = /^(?:as |minhas |as minhas |meus |os |my |the )?(?:notificacoes(?: (?:recentes|do jarvis|do app|do aplicativo|de hoje))?|avisos(?: (?:do jarvis|do app|do aplicativo))?|(?:jarvis )?notifications)$/;

function cleanRequest(input: string): string {
  return input.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()
    .replace(/^(?:(?:oi|ei|hey|ok|ola)[, ]+)?(?:jarvis|javis|jasis|jarves|jervis)(?:[,!: ]+|$)/, "")
    .replace(/[?!.,]+$/u, "").trim()
    .replace(/^(?:por favor|please)[, ]+/u, "")
    .replace(/[, ]+(?:por favor|please)$/u, "")
    .replace(/\s+/gu, " ");
}

function classifySingleRequest(input: string): ContextKind | null {
  const request = input.replace(REQUEST_PREFIX, "");
  if (NEWS.test(request)) return "news";
  if (NOTIFICATIONS.test(request)) return "notifications";
  return null;
}

/** Whole-utterance intent matching: quoted, negated and mixed-action prompts
 * should remain normal chat. At most two recognized surfaces, never a stack. */
export function classifyContextRequests(input: string): ContextKind[] {
  if (typeof input !== "string" || input.length > 240 || /["`“”‘’\r\n]/u.test(input)) return [];
  const normalized = cleanRequest(input);
  const atoms = normalized.split(/\s*,\s*(?:(?:e|and)\s+)?|\s+(?:e|and)\s+/u);
  if (atoms.length > 2) return [];
  const kinds = atoms.map(classifySingleRequest);
  if (kinds.some((kind) => kind === null)) return [];
  return [...new Set(kinds as ContextKind[])];
}

/** Use the plural matcher when the UI can handle a combined briefing. */
export function classifyContextRequest(input: string): ContextKind | null {
  const kinds = classifyContextRequests(input);
  return kinds.length === 1 ? kinds[0] : null;
}

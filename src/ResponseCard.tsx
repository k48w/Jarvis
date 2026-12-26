import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { AudioLines, Check, Copy, Volume2, WrapText } from "lucide-react";
import { safeContextUrl } from "./context-contract";
import { TurnActivity } from "./TurnActivity";
import type { ToolTrace } from "./bridge";
import { readBlocks, tableText } from "./reading";

function renderInline(line: string, keyPrefix: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const regex = /(\[[^\[\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let last = 0;
  let k = 0;
  for (const m of line.matchAll(regex)) {
    const idx = m.index ?? 0;
    if (idx > last) parts.push(line.slice(last, idx));
    const token = m[0];
    if (token.startsWith("[")) {
      const linkMatch = /^\[([^\[\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      const url = safeContextUrl(linkMatch?.[2]);
      if (linkMatch && url) {
        parts.push(
          <a
            key={`${keyPrefix}-a-${k++}`}
            href={url}
            target="_blank"
            rel="noreferrer"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        parts.push(token);
      }
    } else if (token.startsWith("**")) {
      parts.push(<strong key={`${keyPrefix}-b-${k++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`")) {
      parts.push(<code key={`${keyPrefix}-c-${k++}`}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("*")) {
      parts.push(<em key={`${keyPrefix}-i-${k++}`}>{token.slice(1, -1)}</em>);
    }
    last = idx + token.length;
  }
  if (last < line.length) parts.push(line.slice(last));
  return parts;
}

function CopyButton({ text, label }: { text: string | (() => string); label: string }) {
  const [result, setResult] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(typeof text === "string" ? text : text());
      setResult("Copiado");
    } catch {
      setResult("Falha ao copiar");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setResult(""), 2000);
  }
  return (
    <button type="button" className="read-action" aria-label={label} title={label} onClick={copy}>
      {result === "Copiado" ? <Check /> : <Copy />}
      <span aria-live="polite">{result || (label === "Copiar tabela" ? label : "Copiar")}</span>
    </button>
  );
}

function highlight(text: string, lang: string) {
  // Bounded, text-only highlighting. Keep the exact source for copying.
  if (!/^(?:js|jsx|ts|tsx|javascript|typescript|json)$/i.test(lang) || text.length > 16000) return text;
  const tokens = /\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\b(?:const|let|var|return|async|await|function|export|import|from|if|else|new|true|false|null|\d+(?:\.\d+)?)\b/g;
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(tokens)) {
    const token = match[0];
    const kind = token.startsWith("/") ? "comment" : /^["']/.test(token) ? "string" : /^\d/.test(token) ? "number" : "keyword";
    parts.push(text.slice(last, match.index), <span key={match.index} data-token={kind}>{token}</span>);
    last = match.index + token.length;
  }
  return [...parts, text.slice(last)];
}

function CodeSample({ text, lang, receiving }: { text: string; lang: string; receiving: boolean }) {
  const [wrap, setWrap] = useState(false);
  return (
    <div className="read-code" data-wrap={wrap || undefined}>
      <div>
        <span>{lang}{receiving ? " · recebendo" : ""}</span>
        <button type="button" className="read-action" aria-pressed={wrap}
          aria-label="Quebrar linhas do código" title="Quebrar linhas do código"
          onClick={() => setWrap(value => !value)}>
          <WrapText /> Ajustar
        </button>
        <CopyButton label="Copiar código" text={text} />
      </div>
      <pre tabIndex={0} aria-label={lang}><code>{receiving ? text : highlight(text, lang)}</code></pre>
    </div>
  );
}

export const MarkdownBlocks = memo(function MarkdownBlocks({ text, streaming }: { text: string; streaming?: boolean }) {
  return (
    <div className="reading-prose" data-short={text.length <= 200 || undefined}>
      {readBlocks(text).map((block, i) => {
        const inline = (s: string) => renderInline(s, String(i));
        switch (block.type) {
          case "heading": {
            const H = block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4";
            return <H key={i}>{inline(block.text)}</H>;
          }
          case "list": {
            const List = block.start === undefined ? "ul" : "ol";
            return <List key={i} start={block.start}>{block.items.map((s, j) => <li key={j}>{inline(s)}</li>)}</List>;
          }
          case "quote":
            return <blockquote key={i}>{inline(block.text)}</blockquote>;
          case "table":
            return (
              <div className="table-group" key={i}>
                <div className="read-table" tabIndex={0} role="region" aria-label="Tabela da resposta">
                <table>
                  <thead><tr>{block.header.map((s, j) =>
                    <th scope="col" key={j} style={{textAlign: block.align[j]}}>{inline(s)}</th>)}</tr></thead>
                  <tbody>{block.rows.map((row, r) =>
                    <tr key={r}>{row.map((s, j) =>
                      <td key={j} style={{textAlign: block.align[j]}}>{inline(s)}</td>)}</tr>)}</tbody>
                </table>
                </div>
                {!streaming && <CopyButton label="Copiar tabela" text={() => tableText(block.header, block.rows)} />}
              </div>
            );
          case "code":
            return <CodeSample key={i} text={block.text} lang={block.lang} receiving={block.open && !!streaming} />;
          default:
            return <p key={i}>{inline(block.text)}</p>;
        }
      })}
    </div>
  );
});

export function ResponseCard({
  text, streaming, speaking, canReplay, onReplay, interrupted, traces,
}: {
  text: string;
  streaming: boolean;
  speaking: boolean;
  canReplay: boolean;
  onReplay: () => void;
  traces?: ToolTrace[];
  interrupted?: "cancelled" | "error";
}) {
  if (!text && !traces?.length) return null;
  return (
    <div className="subtitle response-hud">
      <div className="response-hud-head">
        <span className="response-tag">
          <AudioLines aria-hidden /> J.A.R.V.I.S.
          <span role="status">{streaming ? "Respondendo" : speaking ? "Falando" : ""}</span>
        </span>
        <div className="response-actions">
          {canReplay && !streaming && (
            <button type="button" className="read-action" aria-label="Ouvir resposta novamente" onClick={onReplay}>
              <Volume2 /> Ouvir
            </button>
          )}
          <CopyButton label="Copiar resposta" text={text} />
        </div>
      </div>
      {traces && <TurnActivity traces={traces} />}
      <div className="response-body">
        <MarkdownBlocks text={text} streaming={streaming} />
      </div>
      {interrupted && <p className="read-interrupted" role="status">
        {interrupted === "cancelled" ? "Resposta interrompida" : "Resposta incompleta"} · Trecho temporário até o próximo pedido.
      </p>}
    </div>
  );
}

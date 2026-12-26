import { memo } from "react";
import { FileText } from "lucide-react";

// The saved user message is plain text. Fold the appended text for display
// only. Never treat a delimiter or filename as permission to access a file.
export const UserText = memo(function UserText({ text }: { text: string }) {
  const marker = /\n\n--- Anexo: ([^\r\n]+) ---\r?\n/.exec(text);
  const long = text.length > 680 || text.split("\n", 10).length === 10;
  if (!marker && !long) return <p>{text}</p>;
  const excerpt = marker ? text.slice(0, marker.index) : Array.from(text.slice(0, 350)).slice(0, 300).join("").split("\n", 4).join("\n");
  const content = marker ? text.slice(marker.index + 2) : text;
  const body = marker ? text.slice(marker.index + marker[0].length) : text;
  const count = body.split("\n").length;
  return (
    <div className="user-text">
      <p>{excerpt}{!marker && "…"}</p>
      <details data-whole={!marker || undefined}>
        <summary>
          <FileText size={15} aria-hidden />
          <b>{marker ? "Texto incluído · " + marker[1] : "Ler mensagem completa"}</b>
          <small>{count === 1 ? body.length + " caracteres" : count + " linhas"}</small>
        </summary>
        <pre tabIndex={0} aria-label="Conteúdo enviado">{content}</pre>
      </details>
    </div>
  );
});

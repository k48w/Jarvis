// A deliberately small Markdown subset. Unknown markup stays visible as text.
type Align = "left" | "right" | "center";
type Block =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph" | "quote"; text: string }
  | { type: "list"; start?: number; items: string[] }
  | { type: "code"; lang: string; text: string; open: boolean }
  | { type: "table"; header: string[]; align: Align[]; rows: string[][] };

function cells(line: string) {
  const result: string[] = [];
  let cell = "", inline = false;
  for (let i = line.startsWith("|") ? 1 : 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\" && line[i + 1] === "|") { cell += "|"; i++; continue; }
    if (ch === "`") inline = !inline;
    if (!inline && ch === "|") {
      result.push(cell.trim());
      cell = "";
    } else cell += ch;
  }
  if (cell || !line.endsWith("|")) result.push(cell.trim());
  return result;
}

const listItem = /^(?:[-*•+]|(\d{1,9})[.)])\s+(.+)$/;
export function readBlocks(raw: string): Block[] {
  const blocks: Block[] = [];
  const lines = raw.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i++].trim();
    if (!line) continue;
    const fence = /^```([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      const start = i;
      while (i < lines.length && lines[i].trim() !== "```") i++;
      blocks.push({ type: "code", lang: fence[1] || "código",
        text: lines.slice(start, i).join("\n"), open: i === lines.length });
      i++;
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      continue;
    }
    const item = listItem.exec(line);
    if (item) {
      const start = item[1] ? Number(item[1]) : undefined;
      const items = [item[2]];
      while (i < lines.length) {
        const next = listItem.exec(lines[i].trim());
        if (!next || (start === undefined ? !!next[1] : Number(next[1]) !== start + items.length)) break;
        items.push(next[2]);
        i++;
      }
      blocks.push({ type: "list", start, items });
      continue;
    }
    if (line.includes("|") && lines[i]?.includes("|")) {
      const header = cells(line);
      const rule = cells(lines[i].trim());
      if (rule.length >= 2 && rule.length <= 32 && rule.length === header.length &&
          rule.every(s => /^:?-{3,}:?$/.test(s))) {
        i++;
        const align: Align[] = rule.map(s => s.endsWith(":") ? s.startsWith(":") ? "center" : "right" : "left");
        const rows: string[][] = [];
        while (lines[i]?.includes("|")) {
          const row = cells(lines[i].trim());
          if (row.length !== header.length) break;
          rows.push(row);
          i++;
        }
        blocks.push({ type: "table", header, align, rows });
        continue;
      }
    }
    blocks.push(/^>\s/.test(line) ? { type: "quote", text: line.slice(2) } : { type: "paragraph", text: line });
  }
  return blocks;
}

// Keep each source value in one column. Neutralize spreadsheet formulas.
export function tableText(header: string[], rows: string[][]) {
  const cell = (value: string) => {
    const clean = value.replace(/[\t\r\n]/g, " ").trim();
    return /^[=+\-@＝＋－＠]/u.test(clean) && !/^-?\d+([.,]\d+)?$/.test(clean) ? "'" + clean : clean;
  };
  return [header, ...rows].map(row => row.map(cell).join("\t")).join("\n");
}

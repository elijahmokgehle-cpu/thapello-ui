function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function inlineTokens(text) {
  return text.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).filter(Boolean).map((token) => {
    const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      const href = safeHttpUrl(link[2]);
      return href ? { type: "link", text: link[1], href } : { type: "text", text: token };
    }
    if (token.startsWith("**") && token.endsWith("**")) return { type: "strong", text: token.slice(2, -2) };
    if (token.startsWith("`") && token.endsWith("`")) return { type: "code", text: token.slice(1, -1) };
    if (token.startsWith("*") && token.endsWith("*")) return { type: "emphasis", text: token.slice(1, -1) };
    return { type: "text", text: token };
  });
}

function tableCells(line) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

function isTableSeparator(line) {
  return line.includes("|") && tableCells(line).every((cell) => /^:?-{3,}:?$/.test(cell));
}

export function parseAssistantMarkdown(value = "") {
  const blocks = [];
  let paragraph = [];
  let list = null;
  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push({ type: "paragraph", lines: paragraph.map(inlineTokens) });
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    blocks.push(list);
    list = null;
  };

  const lines = String(value).split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    if (line.includes("|") && lines[index + 1] && isTableSeparator(lines[index + 1])) {
      flushParagraph(); flushList();
      const headers = tableCells(line).map(inlineTokens);
      const rows = [];
      index += 2;
      while (index < lines.length && lines[index].trim() && lines[index].includes("|")) {
        const cells = tableCells(lines[index]);
        rows.push(headers.map((_, cellIndex) => inlineTokens(cells[cellIndex] || "")));
        index += 1;
      }
      index -= 1;
      blocks.push({ type: "table", headers, rows });
      continue;
    }
    if (heading) {
      flushParagraph(); flushList();
      blocks.push({ type: "heading", level: Math.min(3, heading[1].length), content: inlineTokens(heading[2]) });
    } else if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      list ||= { type: "list", ordered, items: [] };
      list.items.push(inlineTokens((bullet || numbered)[1]));
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph(); flushList();
  return blocks;
}

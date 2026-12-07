type Token = {
  text: string;
  start: number;
  end: number;
  kind: "name" | "string" | "symbol";
};

type Range = { from: number; to: number };
type Edit = { start: number; end: number; text: string };

// Keep source offsets and ignore delimiters in strings and comments.
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /[ \t\r]+|(?:\/\/|#)[^\n]*|"(?:[^"\\\r\n]|\\[^\r\n])*"|'(?:[^'\\\r\n]|\\[^\r\n])*'|[@$]?[A-Za-z_][\w]*|[^ \t\r]/gy;
  for (const match of source.matchAll(pattern)) {
    const text = match[0];
    if (/^[ \t\r]/.test(text) || text.startsWith("//") || text.startsWith("#")) continue;
    const kind = text.length >= 2 && (text.startsWith('"') || text.startsWith("'"))
      ? "string" : /^[@$]?[A-Za-z_]/.test(text) ? "name" : "symbol";
    tokens.push({ text, start: match.index, end: match.index + text.length, kind });
  }
  return tokens;
}

const closing = new Map([["(", ")"], ["[", "]"], ["{", "}"]]);

function pairs(tokens: Token[]): Map<number, number> {
  const result = new Map<number, number>();
  const stack: number[] = [];
  tokens.forEach(({ text }, index) => {
    if (closing.has(text)) stack.push(index);
    if (text === ")" || text === "]" || text === "}") {
      const start = stack.pop();
      if (start !== undefined && closing.get(tokens[start].text) === text) {
        result.set(start, index);
      } else {
        stack.length = 0;
      }
    }
  });
  return result;
}

function argumentsOf(tokens: Token[], brackets: Map<number, number>, open: number): Range[] {
  const end = brackets.get(open);
  if (end === undefined) return [];
  const ranges: Range[] = [];
  let start = open + 1;
  for (let i = start; i <= end; i++) {
    if (i === end || tokens[i].text === ",") {
      let from = start;
      let to = i;
      while (from < to && tokens[from].text === "\n") from++;
      while (from < to && tokens[to - 1].text === "\n") to--;
      if (from < to || i !== end) ranges.push({ from, to });
      start = i + 1;
    } else {
      i = brackets.get(i) ?? i;
    }
  }
  return ranges;
}

function stringValue(tokens: Token[], range: Range): string | undefined {
  const token = tokens[range.from];
  if (range.to !== range.from + 1 || token?.kind !== "string") return;
  try {
    return JSON.parse(token.text) as string;
  } catch {
    return undefined;
  }
}

const ruleFields = new Set(["Input", "Select", "TextArea"]);

export function normalizeOpenUI(source: string): { source: string; diagnostics: string[] } {
  const tokens = tokenize(source);
  const brackets = pairs(tokens);
  const references = new Map<string, Range>();
  const edits: Edit[] = [];
  const diagnostics = new Set<string>();

  // OpenUI Lang allows forward references, and the last assignment wins.
  for (let i = 0; i < tokens.length; i++) {
    if (i > 0 && tokens[i - 1].text !== "\n") continue;
    if (tokens[i].kind !== "name" || tokens[i + 1]?.text !== "=") continue;
    const from = i + 2;
    let to = from;
    while (to < tokens.length && tokens[to].text !== "\n") {
      to = (brackets.get(to) ?? to) + 1;
    }
    references.set(tokens[i].text, { from, to });
    i = to - 1;
  }

  function resolve(range: Range): Range {
    const seen = new Set<string>();
    while (range.to === range.from + 1 && tokens[range.from].kind === "name") {
      const name = tokens[range.from].text;
      const next = references.get(name);
      if (!next || seen.has(name)) break;
      seen.add(name);
      range = next;
    }
    return range;
  }

  function replace(range: Range, replacement: string) {
    if (range.from === range.to) return;
    const start = tokens[range.from].start;
    const end = tokens[range.to - 1].end;
    // Inside a replacement, preserve newlines discarded along with punctuation.
    const lineCount = (value: string) => value.match(/\n/g)?.length ?? 0;
    const missingLines = lineCount(source.slice(start, end)) - lineCount(replacement);
    edits.push({ start, end, text: replacement + "\n".repeat(Math.max(0, missingLines)) });
  }

  function editedText(range: Range): string {
    const start = tokens[range.from].start;
    const end = tokens[range.to - 1].end;
    let value = source.slice(start, end);
    for (const edit of edits.filter(edit => edit.start >= start && edit.end <= end)
      .sort((a, b) => b.start - a.start)) {
      value = value.slice(0, edit.start - start) + edit.text + value.slice(edit.end - start);
    }
    return value;
  }

  // Work inside-out so swapping Form args also moves normalized inline children.
  for (let i = tokens.length - 2; i >= 0; i--) {
    const { text: name, kind } = tokens[i];
    if (kind !== "name" || tokens[i + 1].text !== "(") continue;
    if (name === "Query" || name === "Mutation" || name === "@Run") {
      diagnostics.add("Query(), Mutation(), and @Run are unavailable in Obsidian OpenUI blocks.");
    }
    const args = argumentsOf(tokens, brackets, i + 1);
    if (name === "Form" && args.length === 3 && args.every(arg => arg.from < arg.to)) {
      const fields = resolve(args[1]);
      const buttons = resolve(args[2]);
      if (tokens[fields.from]?.text === "[" && brackets.get(fields.from) === fields.to - 1
        && tokens[buttons.from]?.text === "Buttons" && brackets.get(buttons.from + 1) === buttons.to - 1) {
        const second = editedText(args[1]);
        const third = editedText(args[2]);
        const start = tokens[args[1].from].start;
        const end = tokens[args[2].to - 1].end;
        const separator = source.slice(tokens[args[1].to - 1].end, tokens[args[2].from].start);
        for (let j = edits.length - 1; j >= 0; j--) {
          if (edits[j].start >= start && edits[j].end <= end) edits.splice(j, 1);
        }
        edits.push({ start, end, text: third + separator + second });
      }
    }

    const rule = ruleFields.has(name) ? args[3] : undefined;
    if (rule) {
      const array = resolve(rule);
      if (tokens[array.from]?.text !== "[" || brackets.get(array.from) !== array.to - 1) continue;
      const properties: string[] = [];
      const parts = argumentsOf(tokens, brackets, array.from);
      for (const part of parts) {
        const value = stringValue(tokens, part);
        const match = /^(required|email|url|numeric|minLength|maxLength|min|max)(?::(-?\d+(?:\.\d+)?))?$/.exec(value ?? "");
        if (match && ["required", "email", "url", "numeric"].includes(match[1]) === (match[2] === undefined)) {
          properties.push(`${match[1]}: ${match[2] ?? "true"}`);
        } else if (value?.startsWith("pattern:")) {
          properties.push(`pattern: ${JSON.stringify(value.slice("pattern:".length))}`);
        } else {
          diagnostics.add("An input has an unsupported legacy validation rule.");
          break;
        }
      }
      if (properties.length === parts.length) {
        replace(rule, `{${properties.join(", ")}}`);
      }
    }

    if (name === "Button" && args[1]) {
      const raw = stringValue(tokens, resolve(args[1]));
      if (raw !== undefined) replace(args[1], `@ObsidianLegacy(${JSON.stringify(raw)})`);
    }
  }

  let normalized = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    normalized = normalized.slice(0, edit.start) + edit.text + normalized.slice(edit.end);
  }
  return { source: normalized, diagnostics: [...diagnostics] };
}

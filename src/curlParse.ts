// Parses "Copy as cURL" exports from Chrome-based browsers.
import { readFile } from "fs/promises";

export interface ParsedCurl {
  url: URL;
  headers: Record<string, string>;
  cookies: Map<string, string>;
  data: URLSearchParams;
}

// Split a curl command into arguments. Handles both Chrome's
// "Copy as cURL (bash)" and "Copy as cURL (cmd)" formats.
export function tokenize(text: string): string[] {
  const isCmd = text.includes('^"');
  const src = isCmd
    ? text.replace(/\^\r?\n/g, " ")
    : text.replace(/\\\r?\n/g, " ");

  const tokens: string[] = [];
  let cur = "";
  let inToken = false;
  let i = 0;

  const push = () => {
    if (inToken) tokens.push(cur);
    cur = "";
    inToken = false;
  };

  if (isCmd) {
    // cmd format: ^" opens/closes a quoted string, ^X is a literal X,
    // \^" is a literal quote
    let quoted = false;
    while (i < src.length) {
      const c = src[i];
      if (src.startsWith('^\\^"', i)) {
        // ^\^" is an escaped literal quote inside a string
        cur += '"';
        inToken = true;
        i += 4;
      } else if (c === "\\" && src[i + 1] === "^" && src[i + 2] === '"') {
        cur += '"';
        inToken = true;
        i += 3;
      } else if (c === "^" && src[i + 1] === '"') {
        quoted = !quoted;
        inToken = true;
        i += 2;
      } else if (c === "^" && i + 1 < src.length) {
        cur += src[i + 1];
        inToken = true;
        i += 2;
      } else if (c === '"') {
        quoted = !quoted;
        inToken = true;
        i++;
      } else if (/\s/.test(c) && !quoted) {
        push();
        i++;
      } else {
        cur += c;
        inToken = true;
        i++;
      }
    }
    push();
    return tokens;
  }

  // bash format: '...', $'...', "...", and backslash escapes
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      push();
      i++;
    } else if (c === "$" && src[i + 1] === "'") {
      i += 2;
      inToken = true;
      while (i < src.length && src[i] !== "'") {
        if (src[i] === "\\" && i + 1 < src.length) {
          const n = src[i + 1];
          cur += n === "n" ? "\n" : n === "t" ? "\t" : n === "r" ? "\r" : n;
          i += 2;
        } else cur += src[i++];
      }
      i++;
    } else if (c === "'") {
      i++;
      inToken = true;
      while (i < src.length && src[i] !== "'") cur += src[i++];
      i++;
    } else if (c === '"') {
      i++;
      inToken = true;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === "\\" && i + 1 < src.length) {
          cur += src[i + 1];
          i += 2;
        } else cur += src[i++];
      }
      i++;
    } else if (c === "\\" && i + 1 < src.length) {
      cur += src[i + 1];
      inToken = true;
      i += 2;
    } else {
      cur += c;
      inToken = true;
      i++;
    }
  }
  push();
  return tokens;
}

export function parseCookieString(s: string, into: Map<string, string>) {
  for (const part of s.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    into.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
}

export async function parseCurlFile(path: string): Promise<ParsedCurl> {
  const tokens = tokenize(await readFile(path, { encoding: "utf-8" }));
  if (tokens[0] !== "curl") {
    throw new Error(
      `${path} doesn't look like a "Copy as cURL" export (it should start with "curl").`
    );
  }

  let url: string | undefined;
  const headers: Record<string, string> = {};
  const cookies = new Map<string, string>();
  let data = "";

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    const next = tokens[i + 1];
    if (t === "--url") {
      url = next;
      i++;
    } else if (t === "-H" || t === "--header") {
      const colon = next.indexOf(":");
      const name = next.slice(0, colon).trim().toLowerCase();
      const value = next.slice(colon + 1).trim();
      if (name === "cookie") parseCookieString(value, cookies);
      else headers[name] = value;
      i++;
    } else if (t === "-b" || t === "--cookie") {
      parseCookieString(next, cookies);
      i++;
    } else if (
      t === "--data-raw" ||
      t === "--data" ||
      t === "-d" ||
      t === "--data-binary"
    ) {
      data = next;
      i++;
    } else if (!t.startsWith("-") && /^https?:\/\//.test(t) && !url) {
      url = t;
    }
  }

  if (!url) throw new Error(`Couldn't find a URL in ${path}.`);

  return {
    url: new URL(url),
    headers,
    cookies,
    data: new URLSearchParams(data),
  };
}

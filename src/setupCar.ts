// Builds templates/params.json and templates/cookieString.txt from
// "Copy as cURL" exports of PTS requests. See docs/NEW_CAR_SETUP.md.
//
// Usage: yarn setup-car [--dir templates/curl] [--out templates]

import { readFile, writeFile, copyFile, mkdir } from "fs/promises";
import { join } from "path";
import commandLineArgs from "command-line-args";
import { fileExists } from "./utils";

interface ParsedCurl {
  url: URL;
  headers: Record<string, string>;
  cookies: Map<string, string>;
  data: URLSearchParams;
}

// Split a curl command into arguments. Handles both Chrome's
// "Copy as cURL (bash)" and "Copy as cURL (cmd)" formats.
function tokenize(text: string): string[] {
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

function parseCookieString(s: string, into: Map<string, string>) {
  for (const part of s.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    into.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
}

async function parseCurlFile(path: string): Promise<ParsedCurl> {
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

function fail(msg: string): never {
  console.error(`\nERROR: ${msg}\n`);
  process.exit(1);
}

async function run() {
  const args = commandLineArgs([
    { name: "dir", type: String, defaultValue: join("templates", "curl") },
    { name: "out", type: String, defaultValue: "templates" },
  ]);

  const workshopPath = join(args.dir, "workshop.txt");
  const cookiesPath = join(args.dir, "cookies.txt");
  const wiringPath = join(args.dir, "wiring.txt");

  for (const p of [workshopPath, cookiesPath]) {
    if (!(await fileExists(p))) {
      fail(
        `Missing ${p}. See docs/NEW_CAR_SETUP.md for which request to copy into it.`
      );
    }
  }

  // ---- Workshop (TreeAndCover) request ----
  const ws = await parseCurlFile(workshopPath);
  const wsMatch = ws.url.pathname.match(
    /\/publication\/([^/]+)\/TreeAndCover\/workshop\//i
  );
  if (!wsMatch) {
    fail(
      `${workshopPath} is not the TreeAndCover request. Its URL is:\n  ${ws.url.pathname}\n` +
        `Expected something containing /publication/<environment>/TreeAndCover/workshop/`
    );
  }
  const environment = wsMatch[1];

  const template = JSON.parse(
    await readFile(join("templates", "params.json.template"), {
      encoding: "utf-8",
    })
  );
  const workshop: Record<string, string> = { ...template.workshop };

  // Copy every template field that the browser sent
  for (const key of Object.keys(workshop)) {
    const fromBody = ws.data.get(key);
    const fromQuery = ws.url.searchParams.get(key);
    if (fromBody !== null) workshop[key] = fromBody;
    else if (fromQuery !== null) workshop[key] = fromQuery;
  }

  // ---- Wiring (TableofContent) request: optional ----
  const wiring = {
    environment,
    bookType: "svg",
    languageCode: workshop.languageOdysseyCode || "ENUSA",
  };
  let usedWiringFile = false;
  if (await fileExists(wiringPath)) {
    const wr = await parseCurlFile(wiringPath);
    if (!/\/wiring\/TableofContent$/i.test(wr.url.pathname)) {
      fail(
        `${wiringPath} is not the wiring TableofContent request (singular "Content", on fordservicecontent.com). Its URL is:\n  ${wr.url.href.split("?")[0]}`
      );
    }
    const q = wr.url.searchParams;
    wiring.environment = q.get("environment") || wiring.environment;
    wiring.bookType = q.get("bookType") || wiring.bookType;
    wiring.languageCode = q.get("languageCode") || wiring.languageCode;
    if (q.get("book") && !workshop.WiringBookCode) {
      workshop.WiringBookCode = q.get("book")!;
    }
    usedWiringFile = true;
  }

  // ---- Cookies ----
  const ck = await parseCurlFile(cookiesPath);
  if (!/fordtechservice\.dealerconnection\.com$/i.test(ck.url.hostname)) {
    fail(
      `${cookiesPath} should be a request to www.fordtechservice.dealerconnection.com, but it's to ${ck.url.hostname}.`
    );
  }
  // fordtechservice cookies first, then the fordservicecontent ones
  // (CONTENT_AUTH, CONTENT_PERMISSIONS) from the workshop request
  const allCookies = new Map(ck.cookies);
  for (const [k, v] of ws.cookies) allCookies.set(k, v);

  const missing: string[] = [];
  for (const name of ["CONTENT_AUTH", "CONTENT_PERMISSIONS"]) {
    if (!allCookies.has(name)) missing.push(name);
  }
  if (ck.cookies.size === 0) missing.push("(any fordtechservice cookies)");
  if (missing.length) {
    fail(
      `These cookies are missing: ${missing.join(", ")}.\n` +
        `Make sure you used "Copy as cURL" (not "Copy URL") and that you're logged into PTS.`
    );
  }
  const cookieString = Array.from(allCookies)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");

  // ---- Check for anything still unfilled ----
  const required = [
    "vehicleId",
    "modelYear",
    "book",
    "bookTitle",
    "WiringBookCode",
    "WiringBookTitle",
  ];
  const unfilled = required.filter(
    (k) => !workshop[k] || workshop[k] === template.workshop[k]
  );

  // ---- Write output, backing up existing files ----
  await mkdir(args.out, { recursive: true });
  const paramsOut = join(args.out, "params.json");
  const cookiesOut = join(args.out, "cookieString.txt");
  for (const p of [paramsOut, cookiesOut]) {
    if (await fileExists(p)) await copyFile(p, p + ".bak");
  }

  const params = { ...template, workshop, wiring };
  await writeFile(paramsOut, JSON.stringify(params, null, 2) + "\n");
  await writeFile(cookiesOut, cookieString);

  // CONTENT_AUTH looks like permissions=~WSAG&expiration=20261202151755&...
  const auth = new URLSearchParams(allCookies.get("CONTENT_AUTH")!);
  const exp = auth.get("expiration");
  const expPretty = exp?.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/)
    ? exp.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})\d*$/, "$1-$2-$3 $4:$5")
    : exp;

  console.log(`
Wrote ${paramsOut} and ${cookiesOut} (old versions saved as .bak)

  Vehicle:        ${workshop.bookTitle} (vehicleId ${workshop.vehicleId})
  Workshop book:  ${workshop.book} (${workshop.booktype})
  Wiring book:    ${workshop.WiringBookCode} "${workshop.WiringBookTitle}"
  Environment:    ${environment}
  Wiring:         bookType=${wiring.bookType}, languageCode=${wiring.languageCode}${
    usedWiringFile ? "" : " (defaults: no wiring.txt given)"
  }
  Content access: ${auth.get("permissions")}, expires ${expPretty}
  Cookies:        ${allCookies.size} total
`);

  if (unfilled.length) {
    console.warn(
      `WARNING: still at template defaults or empty: ${unfilled.join(", ")}\n` +
        `Fill these in by hand in ${paramsOut} (see docs/NEW_CAR_SETUP.md, "Troubleshooting").\n`
    );
  }
  if (auth.get("permissions") !== `~W${workshop.book}`) {
    console.warn(
      `WARNING: CONTENT_AUTH is for ${auth.get("permissions")} but the workshop book is ~W${workshop.book}.\n` +
        `The cookies may be from a different car. Re-copy the requests after selecting this car in PTS.\n`
    );
  }
}

run().catch((e) => fail(e.message));

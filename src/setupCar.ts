// Builds templates/params.json and templates/cookieString.txt from
// "Copy as cURL" exports of PTS requests. See docs/NEW_CAR_SETUP.md.
//
// Usage: yarn setup-car [--dir templates/curl] [--out templates]
//
// Every car: workshop.txt + cookies.txt + wiring.txt
// (wiring.txt is optional for 2003 and newer). The contents of workshop.txt
// decide the era:
//   2003 and newer: "Copy as cURL" of the TreeAndCover request
//   Before 2003:    the Alphabetical Index link (or a cURL of it)

import { readFile, writeFile, copyFile, mkdir } from "fs/promises";
import { join } from "path";
import commandLineArgs from "command-line-args";
import { fileExists } from "./utils";
import { parseCurlFile, ParsedCurl } from "./curlParse";

function fail(msg: string): never {
  console.error(`\nERROR: ${msg}\n`);
  process.exit(1);
}

type WorkshopFile =
  | { era: "2003+"; curl: ParsedCurl; environment: string }
  | { era: "pre-2003"; indexUrl: URL; curl?: ParsedCurl };

// workshop.txt holds either the TreeAndCover cURL (2003 and newer) or the
// Alphabetical Index link (before 2003). Work out which from its contents.
async function readWorkshopFile(path: string): Promise<WorkshopFile> {
  const text = (await readFile(path, { encoding: "utf-8" })).trim();

  let curl: ParsedCurl | undefined;
  let url: URL;
  try {
    if (text.startsWith("curl")) {
      curl = await parseCurlFile(path);
      url = curl.url;
    } else {
      url = new URL(text.split(/\s+/)[0]);
    }
  } catch {
    fail(
      `Couldn't read ${path}. It should contain either:\n` +
        `  - 2003 and newer: a "Copy as cURL" of the TreeAndCover request\n` +
        `  - before 2003: the Alphabetical Index link\n` +
        `but it starts with:\n  ${text.slice(0, 120)}`
    );
  }

  const treeAndCover = url.pathname.match(
    /\/publication\/([^/]+)\/TreeAndCover\/workshop\//i
  );
  if (treeAndCover) {
    if (!curl) {
      fail(
        `${path} has the TreeAndCover URL, but it needs the whole request:\n` +
          `right-click the request → Copy → Copy as cURL (not Copy URL).`
      );
    }
    return { era: "2003+", curl, environment: treeAndCover[1] };
  }

  if (/\/pubs\/content\/~W[^/]+\//i.test(url.pathname)) {
    return { era: "pre-2003", indexUrl: url, curl };
  }

  fail(
    `${path} isn't a workshop request this script recognizes. Its URL is:\n  ${url.href.split("?")[0]}\n` +
      `Expected either:\n` +
      `  - 2003 and newer: .../publication/prod_.../TreeAndCover/workshop/... (Copy as cURL)\n` +
      `  - before 2003: .../pubs/content/~WSXX/.../XXXALPHAINDEX.HTM (the Alphabetical Index link)`
  );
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
      fail(`Missing ${p}. See docs/NEW_CAR_SETUP.md for what goes in it.`);
    }
  }
  const hasWiring = await fileExists(wiringPath);

  const workshopFile = await readWorkshopFile(workshopPath);
  const pre2003 = workshopFile.era === "pre-2003";
  if (pre2003 && !hasWiring) {
    fail(
      `Missing ${wiringPath}. It's required for cars made before 2003. See docs/NEW_CAR_SETUP.md.`
    );
  }

  const template = JSON.parse(
    await readFile(join("templates", "params.json.template"), {
      encoding: "utf-8",
    })
  );
  const workshop: Record<string, string> = { ...template.workshop };
  const pre_2003 = { ...template.pre_2003 };
  const wiring = {
    environment: "",
    bookType: "svg",
    languageCode: "ENUSA",
  };

  // ---- Cookies request (fordtechservice wiring/TableOfContents) ----
  const ck = await parseCurlFile(cookiesPath);
  if (!/fordtechservice\.dealerconnection\.com$/i.test(ck.url.hostname)) {
    fail(
      `${cookiesPath} should be a request to www.fordtechservice.dealerconnection.com, but it's to ${ck.url.hostname}.`
    );
  }
  // Its query string usually names the wiring book and vehicle, e.g.
  // ?booktitle=1995 Bronco&bookType=basic&book=ESJ&vehicleId=467
  const ckq = ck.url.searchParams;
  const ckBook = ckq.get("book");
  const ckBookTitle = ckq.get("booktitle") || ckq.get("bookTitle");
  const ckVehicleId = ckq.get("vehicleId");

  // ---- Workshop: TreeAndCover request (2003+) or index link (pre-2003) ----
  const ws = workshopFile.curl;
  if (workshopFile.era === "2003+") {
    const ws = workshopFile.curl;
    wiring.environment = workshopFile.environment;

    // Copy every template field that the browser sent
    for (const key of Object.keys(workshop)) {
      const fromBody = ws.data.get(key);
      const fromQuery = ws.url.searchParams.get(key);
      if (fromBody !== null) workshop[key] = fromBody;
      else if (fromQuery !== null) workshop[key] = fromQuery;
    }
    wiring.languageCode = workshop.languageOdysseyCode || wiring.languageCode;
  } else {
    const indexUrl = workshopFile.indexUrl;
    pre_2003.alphabeticalIndexURL = indexUrl.href;

    // /pubs/content/~WSSJ/... -> workshop book SSJ
    workshop.book = indexUrl.pathname.match(/\/~W([^/]+)\//i)![1];
    // Only the wiring requests name the car, e.g. "1995 Bronco"
    if (ckBookTitle) workshop.bookTitle = ckBookTitle;
    const year = ckBookTitle?.match(/^(19|20)\d{2}\b/);
    if (year) workshop.modelYear = year[0];
    // The template's newer-car placeholder doesn't apply here
    workshop.booktype = "";
  }

  // Fill wiring and vehicle details from the cookies request where missing
  const isUnset = (k: string) =>
    !workshop[k] || workshop[k] === template.workshop[k];
  if (ckBook && isUnset("WiringBookCode")) workshop.WiringBookCode = ckBook;
  if (ckBookTitle && isUnset("WiringBookTitle"))
    workshop.WiringBookTitle = ckBookTitle;
  if (ckVehicleId && isUnset("vehicleId")) workshop.vehicleId = ckVehicleId;

  // ---- Wiring TableofContent request (required pre-2003, optional otherwise) ----
  let wr: ParsedCurl | undefined;
  if (hasWiring) {
    wr = await parseCurlFile(wiringPath);
    if (!/\/wiring\/TableofContent$/i.test(wr.url.pathname)) {
      fail(
        `${wiringPath} is not the wiring TableofContent request (singular "Content", on fordservicecontent.com). Its URL is:\n  ${wr.url.href.split("?")[0]}`
      );
    }
    const q = wr.url.searchParams;
    wiring.environment = q.get("environment") || wiring.environment;
    wiring.bookType = q.get("bookType") || wiring.bookType;
    wiring.languageCode = q.get("languageCode") || wiring.languageCode;
    if (q.get("book") && isUnset("WiringBookCode")) {
      workshop.WiringBookCode = q.get("book")!;
    }
  }
  if (!wiring.environment) {
    fail(`Couldn't find the content environment (prod_...) in ${wiringPath}.`);
  }

  // ---- Combine cookies ----
  // fordtechservice cookies first, then the fordservicecontent ones
  // (CONTENT_AUTH, CONTENT_PERMISSIONS) from the content requests
  const allCookies = new Map(ck.cookies);
  for (const src of [wr, ws]) {
    if (src) for (const [k, v] of src.cookies) allCookies.set(k, v);
  }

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
  const required = pre2003
    ? ["modelYear", "vehicleId", "WiringBookCode", "WiringBookTitle"]
    : [
        "vehicleId",
        "modelYear",
        "book",
        "bookTitle",
        "WiringBookCode",
        "WiringBookTitle",
      ];
  const unfilled = required.filter(isUnset);

  // ---- Write output, backing up existing files ----
  await mkdir(args.out, { recursive: true });
  const paramsOut = join(args.out, "params.json");
  const cookiesOut = join(args.out, "cookieString.txt");
  for (const p of [paramsOut, cookiesOut]) {
    if (await fileExists(p)) await copyFile(p, p + ".bak");
  }

  const params = { ...template, workshop, wiring, pre_2003 };
  await writeFile(paramsOut, JSON.stringify(params, null, 2) + "\n");
  await writeFile(cookiesOut, cookieString);

  // CONTENT_AUTH looks like permissions=~WSAG&expiration=20261202151755&...
  const auth = new URLSearchParams(allCookies.get("CONTENT_AUTH")!);
  const expPretty = auth
    .get("expiration")
    ?.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})\d*$/, "$1-$2-$3 $4:$5");

  console.log(`
Wrote ${paramsOut} and ${cookiesOut} (old versions saved as .bak)

  Era:            ${pre2003 ? "before 2003 (alphabetical index)" : "2003 and newer"}
  Vehicle:        ${workshop.bookTitle} (${workshop.modelYear}, vehicleId ${workshop.vehicleId})
  Workshop book:  ${workshop.book}${workshop.booktype ? ` (${workshop.booktype})` : ""}${
    pre2003 ? `\n  Index:          ${pre_2003.alphabeticalIndexURL}` : ""
  }
  Wiring book:    ${workshop.WiringBookCode} "${workshop.WiringBookTitle}"
  Environment:    ${wiring.environment}
  Wiring:         bookType=${wiring.bookType}, languageCode=${wiring.languageCode}${
    hasWiring ? "" : " (defaults: no wiring.txt given)"
  }
  Cookies:        ${allCookies.size} total, content access expires ${expPretty}
`);

  if (unfilled.length) {
    console.warn(
      `WARNING: still at template defaults or empty: ${unfilled.join(", ")}\n` +
        `Fill these in by hand in ${paramsOut} (see docs/NEW_CAR_SETUP.md, "Troubleshooting").\n`
    );
  }
}

run().catch((e) => fail(e.message));

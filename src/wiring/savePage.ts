import { Page } from "playwright";
import { JSDOM } from "jsdom";
import fetchPageList, { BasicPagePageListItem } from "./fetchPageList";
import {
  WiringFetchParams,
  WiringTableOfContentsEntry,
} from "./fetchTableOfContents";
import fetchSvg from "./fetchSvg";
import { join, resolve } from "path";
import { writeFile } from "fs/promises";
import saveStream, { sanitizeName } from "../utils";
import fetchBasicPage from "./fetchBasicPage";

export interface WiringFetchPageParams extends WiringFetchParams {
  vehicleId: string;
  country: string;
}

export default async function savePage(
  params: WiringFetchPageParams,
  doc:
    | (WiringTableOfContentsEntry & { Type: "Page" })
    | (WiringTableOfContentsEntry & { Type: "BasicPage" }),
  browserPage: Page,
  folderPath: string
): Promise<void> {
  // "BasicPage" sections (older vehicles) are a single ready-made PDF,
  // named in the table of contents entry (e.g. "ESJ010.PDF")
  if (doc.Type === "BasicPage") {
    if (!doc.Filename) {
      console.error(`No PDF filename for wiring section ${doc.Title}, skipping...`);
      return;
    }
    console.log(`Saving ${doc.Title} (${doc.Filename})...`);
    const pdf = await fetchBasicPage(doc.Filename, params.book);
    await saveStream(pdf, join(folderPath, `${sanitizeName(doc.Title)}.pdf`));
    return;
  }

  // Need pageList per docNumber

  const pageList = await fetchPageList({
    ...params,
    cell: doc.Number,
    title: doc.Title,
    page: "1",
  });

  await writeFile(
    join(folderPath, "pageList.json"),
    JSON.stringify(pageList, null, 2)
  );

  for (const rawSubPage of pageList) {
    // Ford now returns page list entries as objects like
    // { cell: "003", page: "001", ... } instead of plain "001" strings
    const subPage: string | BasicPagePageListItem =
      typeof rawSubPage === "object" && rawSubPage && "page" in rawSubPage
        ? String((rawSubPage as { page: string | number }).page)
        : rawSubPage;

    console.log(
      `Saving page ${
        typeof subPage === "string" ? subPage : subPage.Text
      } of ${doc.Title}...`
    );

    if (typeof subPage !== "string") {
      console.error(
        `Unexpected page list entry for ${doc.Title}: ${JSON.stringify(subPage)}`
      );
      continue;
    }

    const svg = await fetchSvg(
      doc.Number,
      subPage,
      params.environment,
      params.vehicleId,
      params.book,
      params.languageCode
    );

    // parse the SVG into a DOM for manipulation
    const dom = new JSDOM(svg);
    const svgElement = dom.window.document.querySelector("svg");
    if (!svgElement) {
      console.error(
        `No SVG element found in Wiring SVG for ${doc.Title} ${subPage}`
      );
      continue;
    }

    svgElement.setAttribute("xmlns", "http://www.w3.org/2000/svg");

    let title = subPage;

    const headerElement = dom.window.document.getElementById("Header");
    if (headerElement) {
      const child = headerElement.firstElementChild;
      if (child && child.textContent) {
        title += ` ${sanitizeName(child.textContent)}`;
      }
    }

    const svgString = dom.serialize();

    // Save the SVG
    const svgPath = join(folderPath, `${title}.svg`);
    await writeFile(svgPath, svgString);

    // Print as PDF
    const pdfPath = join(folderPath, `${title}.pdf`);

    // can't use getSvgUrl here because the SVG is too big
    await browserPage.goto(`file:///${resolve(svgPath)}`);
    await browserPage.pdf({
      path: pdfPath,
      landscape: true,
    });
  }
}

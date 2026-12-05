/**
 * A fetched HTML page as Markdown: the DOM from linkedom, the main content picked out by Mozilla's
 * Readability (menus, footers, sidebars and scripts left behind), then turndown. A page Readability
 * finds no article in falls back to its body with the obvious chrome removed. Nothing here runs a
 * script or loads anything: linkedom only parses.
 */

import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import TurndownService from "turndown";

export interface ReadPage {
  /** The page's title, or empty when it has none. */
  readonly title: string;
  readonly markdown: string;
}

const CHROME =
  "script, style, noscript, template, iframe, object, embed, svg, canvas, form, nav, header, footer, aside";

export function htmlToMarkdown(html: string): ReadPage {
  const document = withoutChrome(html);
  const fallbackTitle = (document.querySelector("title")?.textContent ?? "").trim();
  // Readability changes the document it reads, so it gets its own copy. On a short page it can take
  // the whole body as the article, so the chrome is gone from its copy too.
  const article = new Readability(
    withoutChrome(html) as unknown as ConstructorParameters<typeof Readability>[0],
  ).parse();
  let content = article?.content ?? "";
  if (content.trim() === "") content = document.body?.innerHTML ?? "";
  const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });
  turndown.remove(["script", "style", "noscript", "iframe", "object", "embed", "form"]);
  const markdown = turndown
    .turndown(content)
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  return { title: (article?.title ?? "").trim() || fallbackTitle, markdown };
}

/** The page's DOM with its scripts, styles, menus, headers, footers and sidebars removed. */
function withoutChrome(html: string) {
  const { document } = parseHTML(html);
  for (const element of document.querySelectorAll(CHROME)) element.remove();
  return document;
}

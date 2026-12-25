/**
 * A fetched HTML page as Markdown: the DOM from jsdom, the main content picked out by Mozilla's
 * Readability (menus, footers, sidebars and scripts left behind), then turndown. A page Readability
 * finds no article in falls back to its body with the obvious chrome removed. Nothing here runs a
 * script or loads anything: jsdom does neither unless told to. A page can be built to take minutes to
 * read (tags nested thousands deep), and reading holds up everything else in the process, so it has a
 * time limit.
 */

import { runInNewContext } from "node:vm";
import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";
import TurndownService from "turndown";

export interface ReadPage {
  /** The page's title, or empty when it has none. */
  readonly title: string;
  readonly markdown: string;
}

/** How long reading one page may take, in milliseconds. A 2 MB article takes about 2 seconds. */
export const READ_TIMEOUT_MS = 5_000;

/** A page that could not be read safely; the message says why, for the model. */
export class PageUnreadable extends Error {
  override readonly name = "PageUnreadable";
}

const CHROME =
  "script, style, noscript, template, iframe, object, embed, svg, canvas, form, nav, header, footer, aside";

/** The page at `url` as Markdown, its links made absolute; throws `PageUnreadable`. */
export function htmlToMarkdown(
  html: string,
  url: string,
  timeoutMs: number = READ_TIMEOUT_MS,
): ReadPage {
  try {
    // The limit is the only use of `vm` here: it can stop a synchronous call that a timer cannot.
    return runInNewContext("read()", { read: () => read(html, url) }, { timeout: timeoutMs });
  } catch (error) {
    if ((error as { code?: unknown }).code === "ERR_SCRIPT_EXECUTION_TIMEOUT") {
      throw new PageUnreadable("The page took too long to read, so it was not read.");
    }
    if (error instanceof RangeError) {
      throw new PageUnreadable("The page is nested too deeply to read, so it was not read.");
    }
    throw error;
  }
}

function read(html: string, url: string): ReadPage {
  const document = withoutChrome(html, url);
  const fallbackTitle = (document.querySelector("title")?.textContent ?? "").trim();
  // Readability changes the document it reads, so it gets its own copy. On a short page it can take
  // the whole body as the article, so the chrome is gone from its copy too.
  const article = new Readability(withoutChrome(html, url)).parse();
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
function withoutChrome(html: string, url: string) {
  const { document } = new JSDOM(html, { url }).window;
  for (const element of document.querySelectorAll(CHROME)) element.remove();
  return document;
}

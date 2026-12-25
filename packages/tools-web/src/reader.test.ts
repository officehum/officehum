/** A page as Markdown: its title and main text, without its menus, sidebars, footer or scripts. */

import { describe, expect, it } from "vitest";
import { htmlToMarkdown, PageUnreadable } from "./reader.js";
import { fixtureText } from "./test-helpers.js";

const URL_READ = "https://shop.example/help/delivery";

describe("htmlToMarkdown", () => {
  it("keeps the title and the article, as Markdown", () => {
    const { title, markdown } = htmlToMarkdown(fixtureText("article.html"), URL_READ);
    expect(title).toBe("Acme Supplies | Delivery terms");
    expect(markdown).toContain("## Charges");
    expect(markdown).toContain("Delivery is free on orders over 250.00.");
    expect(markdown).toMatch(/^\s*[-*]\s+Mill Road warehouse: open 7am to 6pm/mu);
  });

  it("leaves out menus, sidebars, footers, styles and scripts", () => {
    const { markdown } = htmlToMarkdown(fixtureText("article.html"), URL_READ);
    for (const chrome of [
      "MENU-HOME",
      "MENU-SHOP",
      "SIDEBAR-ADVERT",
      "FOOTER-COPYRIGHT",
      "TRACKING-SCRIPT-TEXT",
      "INLINE-SCRIPT-TEXT",
      "color: red",
    ]) {
      expect(markdown).not.toContain(chrome);
    }
  });

  it("reads a page with no article from its body, still without scripts or menus", () => {
    const { title, markdown } = htmlToMarkdown(
      "<html><head><title>Short</title></head><body><nav>MENU</nav><p>Open 9 to 5.</p><script>EVIL()</script></body></html>",
      URL_READ,
    );
    expect(title).toBe("Short");
    expect(markdown).toContain("Open 9 to 5.");
    expect(markdown).not.toContain("MENU");
    expect(markdown).not.toContain("EVIL");
  });

  it("makes links absolute from the page's address", () => {
    const { markdown } = htmlToMarkdown(
      '<body><p>See <a href="/returns">returns</a>.</p></body>',
      URL_READ,
    );
    expect(markdown).toContain("[returns](https://shop.example/returns)");
  });

  it("reads a page nested as deeply as real ones are", () => {
    const { markdown } = htmlToMarkdown(`${"<div>".repeat(100)}Open 9 to 5.`, URL_READ);
    expect(markdown).toBe("Open 9 to 5.");
  });

  it.each([
    ["nested tags", "<div>".repeat(20_000)],
    ["nested formatting", "<b>".repeat(20_000)],
    ["nested lists", "<ul><li>".repeat(20_000)],
    ["nested tags to the size limit", "<div>".repeat(400_000)],
  ])("refuses a page of %s within its time limit", (_name, html) => {
    const started = performance.now();
    expect(() => htmlToMarkdown(`${html}text`, URL_READ, 500)).toThrow(PageUnreadable);
    expect(performance.now() - started).toBeLessThan(4_000);
  });
});

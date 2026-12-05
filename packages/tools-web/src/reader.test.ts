/** A page as Markdown: its title and main text, without its menus, sidebars, footer or scripts. */

import { describe, expect, it } from "vitest";
import { htmlToMarkdown } from "./reader.js";
import { fixtureText } from "./test-helpers.js";

describe("htmlToMarkdown", () => {
  it("keeps the title and the article, as Markdown", () => {
    const { title, markdown } = htmlToMarkdown(fixtureText("article.html"));
    expect(title).toBe("Acme Supplies | Delivery terms");
    expect(markdown).toContain("## Charges");
    expect(markdown).toContain("Delivery is free on orders over 250.00.");
    expect(markdown).toMatch(/^\s*[-*]\s+Mill Road warehouse: open 7am to 6pm/mu);
  });

  it("leaves out menus, sidebars, footers, styles and scripts", () => {
    const { markdown } = htmlToMarkdown(fixtureText("article.html"));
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
    );
    expect(title).toBe("Short");
    expect(markdown).toContain("Open 9 to 5.");
    expect(markdown).not.toContain("MENU");
    expect(markdown).not.toContain("EVIL");
  });
});

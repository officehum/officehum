/**
 * The relative links in a tree's `README.md` and `docs/`, and the ones that lead nowhere. The docs
 * check runs it on a checkout, and the check on a published copy runs it on that copy.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/** `README.md` and every Markdown file under `docs/`, as paths from the repository root. */
function documents(root: string): string[] {
  const found = ["README.md"];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".md")) found.push(path);
    }
  };
  walk("docs");
  return found.sort();
}

/** The lines of a Markdown file outside fenced code blocks, each with its 1-based line number. */
function proseLines(text: string): { line: string; number: number }[] {
  const lines: { line: string; number: number }[] = [];
  let fence: string | undefined;
  text.split("\n").forEach((line, index) => {
    const marker = /^\s*(```+|~~~+)/u.exec(line)?.[1];
    if (marker !== undefined) {
      if (fence === undefined) fence = marker[0];
      else if (marker[0] === fence) fence = undefined;
      return;
    }
    if (fence === undefined) lines.push({ line, number: index + 1 });
  });
  return lines;
}

/** The link targets on one prose line: inline `[text](target)` and reference `[id]: target`. */
export function linkTargets(line: string): string[] {
  // Inline code spans hold examples, not links.
  const prose = line.replace(/`[^`]*`/gu, "");
  const targets: string[] = [];
  for (const match of prose.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/gu)) {
    if (match[1] !== undefined) targets.push(match[1]);
  }
  const reference = /^\s*\[[^\]]+\]:\s+<?(\S+?)>?(?:\s|$)/u.exec(prose)?.[1];
  if (reference !== undefined) targets.push(reference);
  targets.push(...imageSources(prose));
  return targets;
}

/** The files an HTML image on one line shows: `<img src>` and each `<source srcset>`'s first URL. */
function imageSources(line: string): string[] {
  const sources: string[] = [];
  for (const match of line.matchAll(/<(?:img|source)\b[^>]*?\s(?:src|srcset)="([^"\s]+)/gu)) {
    if (match[1] !== undefined) sources.push(match[1]);
  }
  return sources;
}

/** GitHub's anchor for a heading: lower case, punctuation dropped, spaces to hyphens. */
export function slug(heading: string): string {
  return heading
    .replace(/<[^>]+>/gu, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/gu, "-");
}

/** Every anchor a Markdown file offers: its headings' slugs (numbered when repeated) and HTML ids. */
function markdownAnchors(text: string): Set<string> {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  for (const { line } of proseLines(text)) {
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/u.exec(line)?.[1];
    if (heading !== undefined) {
      const base = slug(heading);
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      anchors.add(count === 0 ? base : `${base}-${count}`);
    }
    for (const match of line.matchAll(/<a\s+(?:id|name)="([^"]+)"/gu)) {
      if (match[1] !== undefined) anchors.add(match[1]);
    }
  }
  return anchors;
}

/** Why a link from `from` to `target` does not resolve, or undefined when it does. */
function brokenLink(root: string, from: string, target: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:/iu.test(target)) return undefined; // https:, mailto: and the like
  const hash = target.indexOf("#");
  const pathPart = decodeURIComponent(hash === -1 ? target : target.slice(0, hash));
  const anchor = hash === -1 ? undefined : decodeURIComponent(target.slice(hash + 1));
  const file = pathPart === "" ? join(root, from) : resolve(root, dirname(from), pathPart);
  if (!existsSync(file)) return `${relative(root, file)} does not exist`;
  if (anchor === undefined || anchor === "") return undefined;
  if (statSync(file).isDirectory()) return `#${anchor} points into a folder`;
  const text = readFileSync(file, "utf8");
  if (file.endsWith(".md")) {
    return markdownAnchors(text).has(anchor)
      ? undefined
      : `${relative(root, file)} has no heading for #${anchor}`;
  }
  if (file.endsWith(".html")) {
    return text.includes(`id="${anchor}"`)
      ? undefined
      : `${relative(root, file)} has no id="${anchor}"`;
  }
  return undefined;
}

/** Every link in the tree's documents that does not resolve, as `file:line: target: why`. */
export function brokenLinks(root: string): string[] {
  const broken: string[] = [];
  for (const document of documents(root)) {
    const text = readFileSync(join(root, document), "utf8");
    for (const { line, number } of proseLines(text)) {
      for (const target of linkTargets(line)) {
        const problem = brokenLink(root, document, target);
        if (problem !== undefined) broken.push(`${document}:${number}: ${target}: ${problem}`);
      }
    }
  }
  return broken;
}

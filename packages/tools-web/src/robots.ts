/**
 * robots.txt, read the way RFC 9309 says: the group naming our product token applies, else the `*`
 * group; within it the longest matching rule wins, and `Allow` wins a tie. `*` matches any run of
 * characters and a trailing `$` anchors the end. A path no rule matches is allowed.
 */

interface Rule {
  readonly allow: boolean;
  readonly pattern: string;
}

/** Whether `robots` (the file's text) lets the agent named `token` fetch `path` (path and query). */
export function robotsAllows(robots: string, token: string, path: string): boolean {
  const rules = rulesFor(robots, token.toLowerCase());
  let best: Rule | undefined;
  for (const rule of rules) {
    if (rule.pattern === "" || !matches(rule.pattern, path)) continue;
    if (
      best === undefined ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow)
    ) {
      best = rule;
    }
  }
  return best?.allow ?? true;
}

/** The rules of the groups that name `token`, or failing that of the `*` groups. */
function rulesFor(robots: string, token: string): Rule[] {
  const named: Rule[] = [];
  const anyone: Rule[] = [];
  let agents: string[] = [];
  let inRules = false;
  for (const raw of robots.split(/\r?\n|\r/u)) {
    const line = raw.replace(/#.*$/u, "").trim();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === "user-agent") {
      // A user-agent line after rules starts a new group.
      if (inRules) agents = [];
      inRules = false;
      agents.push(value.toLowerCase());
      continue;
    }
    if (field !== "allow" && field !== "disallow") continue;
    inRules = true;
    const rule = { allow: field === "allow", pattern: value };
    if (agents.some((agent) => agent !== "*" && token.includes(agent))) named.push(rule);
    if (agents.includes("*")) anyone.push(rule);
  }
  return named.length > 0 ? named : anyone;
}

function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}${anchored ? "$" : ""}`, "u").test(path);
}

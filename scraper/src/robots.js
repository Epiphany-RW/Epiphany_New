// Minimal robots.txt reader (RFC 9309 matching: longest rule wins, Allow wins ties).
// Also reads Crawl-delay and Cloudflare-style Content-Signal lines for our group.

function toRegex(path) {
  const anchored = path.endsWith("$");
  const body = (anchored ? path.slice(0, -1) : path)
    .split("*")
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp("^" + body + (anchored ? "$" : ""));
}

export function parseRobots(txt, userAgent) {
  const token = userAgent.split("/")[0].toLowerCase();
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const raw of String(txt || "").split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [], crawlDelay: null, signals: {} }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if ((key === "allow" || key === "disallow") && val) cur.rules.push({ allow: key === "allow", path: val, re: toRegex(val) });
    else if (key === "crawl-delay" && !Number.isNaN(Number(val))) cur.crawlDelay = Number(val);
    else if (key === "content-signal") {
      for (const part of val.split(",")) {
        const [k, v] = part.split("=").map((s) => s.trim().toLowerCase());
        if (k && v) cur.signals[k] = v;
      }
    }
  }
  const named = groups.filter((g) => g.agents.some((a) => a !== "*" && token.startsWith(a)));
  const chosen = named.length ? named : groups.filter((g) => g.agents.includes("*"));
  const rules = chosen.flatMap((g) => g.rules);
  const crawlDelay = chosen.map((g) => g.crawlDelay).find((d) => d != null) ?? null;
  const contentSignals = Object.assign({}, ...chosen.map((g) => g.signals));

  return {
    crawlDelaySec: crawlDelay,
    contentSignals,
    /** False only when the site says ai-input=no for us. */
    aiInputAllowed: contentSignals["ai-input"] !== "no",
    isAllowed(pathAndQuery) {
      let best = null;
      for (const r of rules) {
        if (!r.re.test(pathAndQuery)) continue;
        if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
      }
      return best ? best.allow : true;
    },
  };
}

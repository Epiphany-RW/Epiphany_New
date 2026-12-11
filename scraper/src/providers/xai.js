// xAI (Grok) through its Responses API with plain fetch: no extra SDK.
// Docs (read 10 Dec 2026): https://docs.grok.com/docs/guides/structured-outputs
// and https://docs.grok.com/docs/guides/reasoning (docs.x.ai redirects there).

export const XAI_URL = "https://api.x.ai/v1/responses";

const fatal = (message) => Object.assign(new Error(message), { fatal: true });

function readText(data) {
  if (typeof data.output_text === "string" && data.output_text) return { text: data.output_text, refusal: false };
  let text = "";
  let refusal = false;
  for (const item of data.output || []) {
    if (item.type !== "message") continue;
    for (const c of item.content || []) {
      if (c.type === "output_text" && typeof c.text === "string") text += c.text;
      if (c.type === "refusal") refusal = true;
    }
  }
  return { text, refusal };
}

/**
 * @param {{apiKey: string, model: string, fetchImpl?: typeof fetch, sleep?: (ms:number)=>Promise<void>, maxRetries?: number, effort?: string}} o
 */
export function xaiLLM({ apiKey, model, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxRetries = 2, effort = "low" }) {
  return {
    provider: "xai",
    model,
    async complete({ system, user, schema }) {
      const body = JSON.stringify({
        model,
        input: [{ role: "system", content: system }, { role: "user", content: user }],
        text: { format: { type: "json_schema", name: "listings", schema, strict: true } },
        reasoning: { effort },
        max_output_tokens: 16000,
      });
      for (let attempt = 0; ; attempt++) {
        let res;
        try {
          res = await fetchImpl(XAI_URL, {
            method: "POST",
            headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
            body,
            signal: AbortSignal.timeout(180_000),
          });
        } catch (e) {
          if (attempt < maxRetries) { await sleep(2000 * 2 ** attempt); continue; }
          throw new Error(`xAI request failed: ${e.message}`);
        }
        if (res.status === 401 || res.status === 403) throw fatal(`xAI rejected the API key (HTTP ${res.status}). Check XAI_API_KEY.`);
        if (res.status === 404) throw fatal(`xAI does not know the model "${model}". Check SCRAPER_MODEL.`);
        if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
          const ra = Number(res.headers.get("retry-after"));
          await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 2000 * 2 ** attempt);
          continue;
        }
        if (!res.ok) {
          // Error bodies are logged without echoing anything that could contain the key.
          const detail = (await res.text()).replaceAll(apiKey, "[key]").slice(0, 300);
          throw new Error(`xAI error HTTP ${res.status}: ${detail}`);
        }
        const data = await res.json();
        const { text, refusal } = readText(data);
        const u = data.usage || {};
        return {
          text,
          stop: refusal ? "refusal" : data.status === "incomplete" ? "truncated" : "ok",
          detail: data.incomplete_details?.reason,
          usage: {
            input_tokens: u.input_tokens ?? u.prompt_tokens ?? 0,
            output_tokens: u.output_tokens ?? u.completion_tokens ?? 0,
            reasoning_tokens: u.output_tokens_details?.reasoning_tokens ?? u.completion_tokens_details?.reasoning_tokens ?? 0,
          },
        };
      }
    },
  };
}

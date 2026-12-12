// Groq through its OpenAI-compatible Chat Completions API with plain fetch: no extra SDK.
// Docs: https://console.groq.com/docs/structured-outputs (strict json_schema on openai/gpt-oss-*).

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

const fatal = (message) => Object.assign(new Error(message), { fatal: true });

/**
 * @param {{apiKey: string, model: string, fetchImpl?: typeof fetch, sleep?: (ms:number)=>Promise<void>, maxRetries?: number, effort?: string}} o
 */
export function groqLLM({ apiKey, model, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxRetries = 2, effort = "low" }) {
  return {
    provider: "groq",
    model,
    async complete({ system, user, schema }) {
      const body = JSON.stringify({
        model,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        response_format: { type: "json_schema", json_schema: { name: "listings", schema, strict: true } },
        reasoning_effort: effort,
        max_completion_tokens: 16000,
      });
      for (let attempt = 0; ; attempt++) {
        let res;
        try {
          res = await fetchImpl(GROQ_URL, {
            method: "POST",
            headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
            body,
            signal: AbortSignal.timeout(180_000),
          });
        } catch (e) {
          if (attempt < maxRetries) { await sleep(2000 * 2 ** attempt); continue; }
          throw new Error(`Groq request failed: ${e.message}`);
        }
        if (res.status === 401 || res.status === 403) throw fatal(`Groq rejected the API key (HTTP ${res.status}). Check GROQ_API_KEY.`);
        if (res.status === 404) throw fatal(`Groq does not know the model "${model}". Check the model in the admin panel.`);
        if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
          const ra = Number(res.headers.get("retry-after"));
          await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 2000 * 2 ** attempt);
          continue;
        }
        if (!res.ok) {
          const detail = (await res.text()).replaceAll(apiKey, "[key]").slice(0, 300);
          throw new Error(`Groq error HTTP ${res.status}: ${detail}`);
        }
        const data = await res.json();
        const choice = data.choices?.[0] || {};
        const msg = choice.message || {};
        const u = data.usage || {};
        return {
          text: typeof msg.content === "string" ? msg.content : "",
          stop: msg.refusal ? "refusal" : choice.finish_reason === "length" ? "truncated" : "ok",
          detail: choice.finish_reason,
          usage: {
            input_tokens: u.prompt_tokens ?? 0,
            output_tokens: u.completion_tokens ?? 0,
            reasoning_tokens: u.completion_tokens_details?.reasoning_tokens ?? 0,
          },
        };
      }
    },
  };
}

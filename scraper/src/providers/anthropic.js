// Anthropic (Claude) through the official SDK, structured output via output_config.format.
import Anthropic from "@anthropic-ai/sdk";

const fatal = (message) => Object.assign(new Error(message), { fatal: true });

export function anthropicLLM({ client, model }) {
  const c = client ?? new Anthropic();
  return {
    provider: "anthropic",
    model,
    async complete({ system, user, schema }) {
      let res;
      try {
        res = await c.messages.create({
          model,
          max_tokens: 16000,
          system,
          output_config: { effort: "low", format: { type: "json_schema", schema } },
          messages: [{ role: "user", content: user }],
        });
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw fatal(`Anthropic rejected the API key (${e.status}). Check ANTHROPIC_API_KEY.`);
        if (e instanceof Anthropic.NotFoundError) throw fatal(`Anthropic does not know the model "${model}".`);
        if (e instanceof Anthropic.RateLimitError) throw new Error("Anthropic rate limit, still limited after retries.");
        if (e instanceof Anthropic.APIError) throw new Error(`Anthropic API error ${e.status}: ${e.message}`);
        throw e;
      }
      const text = (res.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
      const u = res.usage || {};
      return {
        text,
        stop: res.stop_reason === "refusal" ? "refusal" : res.stop_reason === "max_tokens" ? "truncated" : "ok",
        detail: res.stop_details?.category,
        usage: { input_tokens: u.input_tokens ?? 0, output_tokens: u.output_tokens ?? 0, reasoning_tokens: 0 },
      };
    },
  };
}

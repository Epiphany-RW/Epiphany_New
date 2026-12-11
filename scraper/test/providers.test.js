import { test } from "node:test";
import assert from "node:assert/strict";
import { xaiLLM, XAI_URL } from "../src/providers/xai.js";
import { anthropicLLM } from "../src/providers/anthropic.js";
import { makeLLM, DEFAULT_MODELS } from "../src/providers/index.js";

const req = { system: "SYS", user: "USER", schema: { type: "object", properties: { listings: { type: "array" } }, required: ["listings"], additionalProperties: false } };

function xaiFetch(replies, calls = []) {
  return async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    const r = replies.shift();
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: r.headers || {} });
  };
}
const okBody = (text, extra = {}) => ({
  status: "completed",
  output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text }] }],
  usage: { input_tokens: 900, output_tokens: 120, output_tokens_details: { reasoning_tokens: 300 } },
  ...extra,
});

test("defaults: provider xai with grok-4.3; anthropic keeps claude-haiku-5-5", () => {
  assert.equal(DEFAULT_MODELS.xai, "grok-4.3");
  assert.equal(DEFAULT_MODELS.anthropic, "claude-haiku-5-5");
});

test("xAI: posts to the Responses API with a strict json_schema and a bearer key", async () => {
  const calls = [];
  const llm = xaiLLM({ apiKey: "test-key", model: "grok-4.3", fetchImpl: xaiFetch([{ body: okBody('{"listings":[]}') }], calls) });
  const r = await llm.complete(req);
  assert.equal(calls[0].url, XAI_URL);
  assert.equal(XAI_URL, "https://api.x.ai/v1/responses");
  assert.equal(calls[0].opts.headers.Authorization, "Bearer test-key");
  assert.equal(calls[0].body.model, "grok-4.3");
  assert.deepEqual(calls[0].body.text.format, { type: "json_schema", name: "listings", schema: req.schema, strict: true });
  assert.equal(calls[0].body.input[0].role, "system");
  assert.equal(r.text, '{"listings":[]}');
  assert.equal(r.stop, "ok");
  assert.equal(r.usage.input_tokens, 900);
  assert.equal(r.usage.output_tokens, 120);
  assert.equal(r.usage.reasoning_tokens, 300);
});

test("xAI: an incomplete reply is reported as truncated", async () => {
  const llm = xaiLLM({ apiKey: "k", model: "grok-4.3", fetchImpl: xaiFetch([{ body: okBody("{", { status: "incomplete" }) }]) });
  assert.equal((await llm.complete(req)).stop, "truncated");
});

test("xAI: a refusal content item is reported as a refusal", async () => {
  const body = { status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }], usage: {} };
  const llm = xaiLLM({ apiKey: "k", model: "grok-4.3", fetchImpl: xaiFetch([{ body }]) });
  assert.equal((await llm.complete(req)).stop, "refusal");
});

test("xAI: 429 is retried, then succeeds", async () => {
  const slept = [];
  const llm = xaiLLM({ apiKey: "k", model: "grok-4.3", sleep: async (ms) => slept.push(ms),
    fetchImpl: xaiFetch([{ status: 429, body: { error: "slow down" }, headers: { "retry-after": "3" } }, { body: okBody('{"listings":[]}') }]) });
  const r = await llm.complete(req);
  assert.equal(r.stop, "ok");
  assert.deepEqual(slept, [3000]);
});

test("xAI: a bad key is fatal and the message never contains the key", async () => {
  const llm = xaiLLM({ apiKey: "secret-value-123", model: "grok-4.3", fetchImpl: xaiFetch([{ status: 401, body: { error: "bad key secret-value-123" } }]) });
  await assert.rejects(llm.complete(req), (e) => e.fatal === true && !e.message.includes("secret-value-123"));
});

test("Anthropic adapter: structured output request, refusal mapped", async () => {
  let params;
  const client = { messages: { create: async (p) => { params = p; return { stop_reason: "refusal", content: [], usage: {} }; } } };
  const llm = anthropicLLM({ client, model: "claude-haiku-5-5" });
  const r = await llm.complete(req);
  assert.equal(params.model, "claude-haiku-5-5");
  assert.deepEqual(params.output_config.format, { type: "json_schema", schema: req.schema });
  assert.equal(r.stop, "refusal");
});

test("makeLLM picks the provider from SCRAPER_PROVIDER and needs that provider's key", () => {
  assert.throws(() => makeLLM({ env: { SCRAPER_PROVIDER: "xai" } }), /XAI_API_KEY/);
  assert.throws(() => makeLLM({ env: { SCRAPER_PROVIDER: "anthropic" } }), /ANTHROPIC_API_KEY/);
  assert.throws(() => makeLLM({ env: { SCRAPER_PROVIDER: "openai", XAI_API_KEY: "x" } }), /SCRAPER_PROVIDER/);
  const x = makeLLM({ env: { XAI_API_KEY: "x" } });
  assert.equal(x.provider, "xai");
  assert.equal(x.model, "grok-4.3");
  const a = makeLLM({ env: { SCRAPER_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "a", SCRAPER_MODEL: "claude-sonnet-5-5" } });
  assert.equal(a.provider, "anthropic");
  assert.equal(a.model, "claude-sonnet-5-5");
});

// One model call for the SAREE3 agents: Gemini first (free / cheap), Claude as backup.
//
// Drop-in for the old `fetch('https://api.anthropic.com/v1/messages')` calls:
// it takes and returns the Anthropic message shape (content blocks, tool_use,
// tool_result), so the agent loops in `assistant` and `wa-webhook` stay the same.
// Push `out.message` (not `{ role, content }`) into the history so Gemini gets
// its own parts back on the next turn.
//
// Secrets:
//   GEMINI_API_KEY      – from https://aistudio.google.com/apikey (enables Gemini)
//   GEMINI_MODEL        – optional, default "gemini-flash-latest"
//   ANTHROPIC_API_KEY   – Claude, used when Gemini is off, rate-limited or failing
//   ANTHROPIC_MODEL     – optional
//   LLM_PROVIDER        – optional: "gemini" (default when GEMINI_API_KEY is set) or "claude"

type Block =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string };

export type Msg = { role: 'user' | 'assistant'; content: string | Block[]; _gemini?: unknown[] };

export type Tool = { name: string; description?: string; input_schema: Record<string, unknown> };

export type ModelOut = {
  // deno-lint-ignore no-explicit-any
  content: any[]; // Anthropic-style blocks: text / tool_use
  stop_reason: 'tool_use' | 'end_turn';
  message: Msg; // push this into `messages` as the assistant turn
  provider: 'gemini' | 'claude';
};

export type ModelIn = {
  system: string;
  messages: Msg[];
  tools?: Tool[];
  tool_choice?: 'auto' | 'any';
  max_tokens?: number;
};

const CLAUDE_DEFAULT = 'claude-haiku-4-5-20251001';

/** True when at least one model is configured. */
export const hasModel = () => !!(Deno.env.get('GEMINI_API_KEY') || Deno.env.get('ANTHROPIC_API_KEY'));

export async function callModel(input: ModelIn): Promise<ModelOut> {
  const gemini = Deno.env.get('GEMINI_API_KEY');
  const claude = Deno.env.get('ANTHROPIC_API_KEY');
  const preferClaude = (Deno.env.get('LLM_PROVIDER') ?? '').toLowerCase() === 'claude';

  const order: Array<'gemini' | 'claude'> = [];
  if (preferClaude) { if (claude) order.push('claude'); if (gemini) order.push('gemini'); }
  else { if (gemini) order.push('gemini'); if (claude) order.push('claude'); }
  if (!order.length) throw new Error('no model configured (set GEMINI_API_KEY or ANTHROPIC_API_KEY)');

  let lastErr: unknown;
  for (const p of order) {
    try {
      return p === 'gemini' ? await callGemini(gemini!, input) : await callClaude(claude!, input);
    } catch (e) {
      lastErr = e;
      console.warn(`[llm] ${p} failed, ${order.indexOf(p) < order.length - 1 ? 'trying the next model' : 'no more models'}:`, String(e).slice(0, 300));
    }
  }
  throw lastErr;
}

// ── Claude ────────────────────────────────────────────────────────────────────

async function callClaude(key: string, input: ModelIn): Promise<ModelOut> {
  const messages = input.messages.map(({ role, content }) => ({ role, content })); // drop _gemini
  const body: Record<string, unknown> = {
    model: Deno.env.get('ANTHROPIC_MODEL') ?? CLAUDE_DEFAULT,
    max_tokens: input.max_tokens ?? 800,
    system: input.system,
    messages,
  };
  if (input.tools?.length) {
    body.tools = input.tools;
    if (input.tool_choice === 'any') body.tool_choice = { type: 'any' };
  }
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`anthropic ${res.status}: ${await res.text()}`);
  const out = await res.json();
  const content = (out.content ?? []) as Block[];
  return {
    content,
    stop_reason: out.stop_reason === 'tool_use' ? 'tool_use' : 'end_turn',
    message: { role: 'assistant', content },
    provider: 'claude',
  };
}

// ── Gemini ────────────────────────────────────────────────────────────────────

async function callGemini(key: string, input: ModelIn): Promise<ModelOut> {
  const model = Deno.env.get('GEMINI_MODEL') ?? 'gemini-flash-latest';
  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: input.system }] },
    contents: toGeminiContents(input.messages),
    // Room for the model's hidden "thinking" on top of the short visible reply.
    generationConfig: { maxOutputTokens: Math.max(4096, (input.max_tokens ?? 800) * 4) },
  };
  if (input.tools?.length) {
    body.tools = [{ functionDeclarations: input.tools.map(toGeminiFunction) }];
    body.toolConfig = { functionCallingConfig: { mode: input.tool_choice === 'any' ? 'ANY' : 'AUTO' } };
  }

  // Speed: by default the model "thinks" for a long time before each reply (10+ seconds on WhatsApp).
  // A small thinking budget keeps answers sensible and fast. GEMINI_THINKING_BUDGET changes it.
  (body.generationConfig as Record<string, unknown>).thinkingConfig = { thinkingBudget: Number(Deno.env.get('GEMINI_THINKING_BUDGET') ?? 256) };
  const send = () => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25_000),
  });
  let res = await send();
  if (res.status === 400) {
    const err = await res.text();
    if (!/think/i.test(err)) throw new Error(`gemini 400: ${err.slice(0, 500)}`);
    delete (body.generationConfig as Record<string, unknown>).thinkingConfig; // a model that doesn't take a budget
    res = await send();
  }
  if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 500)}`);
  const out = await res.json();
  const parts: any[] = out?.candidates?.[0]?.content?.parts ?? [];
  if (!parts.length) throw new Error(`gemini returned no content (${out?.candidates?.[0]?.finishReason ?? out?.promptFeedback?.blockReason ?? 'unknown'})`);

  const content: Block[] = [];
  for (const p of parts) {
    if (p.thought) continue; // hidden reasoning, not for the customer
    if (typeof p.text === 'string' && p.text.trim()) content.push({ type: 'text', text: p.text });
    if (p.functionCall?.name) {
      content.push({
        type: 'tool_use',
        id: `g_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
        name: p.functionCall.name,
        input: (p.functionCall.args ?? {}) as Record<string, unknown>,
      });
    }
  }
  const usesTools = content.some((b) => b.type === 'tool_use');
  return {
    content,
    stop_reason: usesTools ? 'tool_use' : 'end_turn',
    // Keep Gemini's raw parts (they carry "thought signatures" Gemini needs back next turn).
    message: { role: 'assistant', content, _gemini: parts },
    provider: 'gemini',
  };
}

function toGeminiContents(messages: Msg[]) {
  const toolNames = new Map<string, string>(); // tool_use id → tool name
  const contents: Array<{ role: 'user' | 'model'; parts: unknown[] }> = [];

  for (const m of messages) {
    const blocks: Block[] = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content;
    for (const b of blocks) if (b.type === 'tool_use') toolNames.set(b.id, b.name);

    if (m.role === 'assistant') {
      const parts = m._gemini ?? blocks.flatMap((b): unknown[] =>
        b.type === 'text' ? [{ text: b.text }] : b.type === 'tool_use' ? [{ functionCall: { name: b.name, args: b.input } }] : []);
      if (parts.length) contents.push({ role: 'model', parts });
      continue;
    }

    const parts = blocks.flatMap((b): unknown[] => {
      if (b.type === 'text') return b.text ? [{ text: b.text }] : [];
      if (b.type === 'tool_result') {
        let response: unknown;
        try { response = JSON.parse(b.content); } catch { response = b.content; }
        if (response === null || typeof response !== 'object' || Array.isArray(response)) response = { result: response };
        return [{ functionResponse: { name: toolNames.get(b.tool_use_id) ?? 'tool', response } }];
      }
      return [];
    });
    if (parts.length) contents.push({ role: 'user', parts });
  }
  return contents;
}

function toGeminiFunction(t: Tool) {
  const params = cleanSchema(t.input_schema);
  const hasParams = params && Object.keys((params as any).properties ?? {}).length > 0;
  return { name: t.name, description: t.description ?? '', ...(hasParams ? { parameters: params } : {}) };
}

/** Keep only the JSON-schema keys Gemini's function declarations accept. */
function cleanSchema(s: any): unknown {
  if (!s || typeof s !== 'object') return s;
  const out: Record<string, unknown> = {};
  if (s.type) out.type = String(s.type).toUpperCase();
  for (const k of ['description', 'enum', 'format', 'nullable', 'required']) if (s[k] !== undefined) out[k] = s[k];
  if (s.items) out.items = cleanSchema(s.items);
  if (s.properties) {
    out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, cleanSchema(v)]));
    if (!Object.keys(out.properties as object).length) delete out.properties;
  }
  if (out.type === 'OBJECT' && !out.properties) delete out.required;
  return out;
}

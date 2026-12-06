// One way to call Gemini that survives Google retiring models.
// Nov 2026: gemini-2.5-flash started answering 404 "no longer available to new users" and
// gemini-flash-latest was often 503 (busy), so voice notes, photos and menus stopped being read.
// Now: the configured model, then the "-latest" aliases, then whatever flash models the key
// can actually use (asked from Google once per function instance), with one retry when busy.

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
let discovered: string[] | null = null;

/** Flash models this key can call, newest first (no image, TTS, live or embedding models). */
async function discoverFlash(key: string): Promise<string[]> {
  if (discovered) return discovered;
  try {
    const res = await fetch(`${BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(8_000) });
    const out = await res.json();
    discovered = ((out?.models ?? []) as any[])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => String(m.name ?? '').replace(/^models\//, ''))
      .filter((n) => /flash/i.test(n) && !/image|tts|live|audio-dialog|embedding|thinking-exp|8b|omni|preview|exp/i.test(n))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  } catch {
    discovered = [];
  }
  return discovered;
}

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

export async function geminiGenerate(opts: {
  parts: Part[];
  /** Preferred model from a secret (e.g. GEMINI_MENU_MODEL); falls back automatically. */
  model?: string | null;
  json?: boolean;
  maxOutputTokens?: number;
  /** Per try. A model that doesn't answer in time is skipped (no second wait on it). */
  timeoutMs?: number;
  /** Short jobs (a voice note): try the quick "lite" model before the bigger one. */
  fast?: boolean;
}): Promise<{ text?: string; model?: string; error?: string }> {
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) return { error: 'no GEMINI_API_KEY' };
  const errors: string[] = [];
  const tried = new Set<string>();
  const started = Date.now();
  // Total time across all models, so a stuck model can't eat the whole budget.
  const budget = Math.max(60_000, (opts.timeoutMs ?? 40_000) * 3);

  // Models that refused "no thinking" (some newer ones must think a little): asked again without it.
  const mustThink = new Set<string>();
  const attempt = async (model: string): Promise<{ text?: string; retry?: boolean; gone?: boolean } | null> => {
    // Flash models think by default, which makes a 3-second voice note take 30+ seconds. Turn it off.
    const generationConfig: Record<string, unknown> = { maxOutputTokens: opts.maxOutputTokens ?? 2048 };
    if (opts.json) generationConfig.responseMimeType = 'application/json';
    // ("lite" models don't think by default, and some reject the setting.)
    if (!mustThink.has(model) && !/pro|lite/i.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    try {
      const res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: opts.parts }], generationConfig }),
        signal: AbortSignal.timeout(Math.min(opts.timeoutMs ?? 40_000, Math.max(5_000, budget - (Date.now() - started)))),
      });
      if (!res.ok) {
        const body = (await res.text()).slice(0, 300);
        // A 400 with the "no thinking" setting: ask once more without it (newer models refuse it,
        // sometimes with just "Request contains an invalid argument").
        if (res.status === 400 && generationConfig.thinkingConfig && !mustThink.has(model)) {
          mustThink.add(model);
          return attempt(model);
        }
        errors.push(`${model} HTTP ${res.status}: ${body.slice(0, 160)}`);
        return { retry: [429, 500, 503].includes(res.status), gone: [400, 404].includes(res.status) };
      }
      const out = await res.json();
      const text = (out?.candidates?.[0]?.content?.parts ?? [])
        .filter((p: any) => !p.thought && typeof p.text === 'string').map((p: any) => p.text).join('').trim();
      if (!text) { errors.push(`${model}: empty answer`); return {}; }
      return { text };
    } catch (e) {
      // Timed out or the connection dropped: move on to the next model rather than waiting again.
      errors.push(`${model}: ${String(e).slice(0, 120)}`);
      return {};
    }
  };

  const run = async (models: string[]) => {
    for (const model of models) {
      if (!model || tried.has(model) || Date.now() - started > budget) continue;
      tried.add(model);
      let r = await attempt(model);
      if (r?.retry && Date.now() - started < budget) {
        await new Promise((ok) => setTimeout(ok, 1500));
        r = await attempt(model);
      }
      if (r?.text) return { text: r.text, model };
    }
    return null;
  };

  const first = await run(opts.fast
    ? [opts.model ?? '', 'gemini-flash-lite-latest', 'gemini-flash-latest']
    : [opts.model ?? '', 'gemini-flash-latest', 'gemini-flash-lite-latest']);
  if (first) return first;
  const more = await run(await discoverFlash(key));
  if (more) return more;
  return { error: errors.join(' | ').slice(0, 900) };
}

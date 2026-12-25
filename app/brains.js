'use strict';
// ── Brains (2026-11-03) ─────────────────────────────────────────────────────
// Is the AI working, is the backup working, what does it cost, and how long
// will the credit last. Pure sums plus two small read-only checks; the server
// owns when they run (at start, at most hourly, and on Test).
//
// Prices are copied from the providers' own pages on the date below. Recheck
// them when that date is old: they change.

const PRICES = Object.freeze({
  checkedOn: '2026-11-03',
  deepseek: {
    source: 'https://api-docs.deepseek.com/quick_start/pricing',
    // deepseek-flash (V4.1). The app's model names are retired aliases billed at this price.
    perMillion: { hit: { off: 0.003, peak: 0.006 }, miss: { off: 0.15, peak: 0.30 }, out: { off: 0.6, peak: 1.2 } },
  },
  gemini: {
    source: 'https://ai.google.dev/gemini-api/docs/pricing',
    // Paid tier, through 2026-12-31 (doubles from 2027-01-01). Model row not confirmed as gemini-3.5-flash.
    perMillion: { in: 0.75, out: 3.75 },
    confirmed: false,
  },
});

/** DeepSeek's peak: 01:00–04:00 and 06:00–10:00 UTC, Monday to Friday. */
function isDeepSeekPeak(ms) {
  const d = new Date(Number(ms));
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const h = d.getUTCHours();
  return (h >= 1 && h < 4) || (h >= 6 && h < 10);
}

function providerOf(rec) {
  const p = String((rec && (rec.provider || String(rec.mode || '').split('/')[0])) || '').toLowerCase();
  return p;
}

/** Estimated dollars for one logged call, or null when the provider has no price here. */
function callCostUsd(rec) {
  const p = providerOf(rec);
  const inTok = Number(rec.input_tokens) || 0;
  const outTok = Number(rec.output_tokens) || 0;
  if (p === 'deepseek') {
    const band = isDeepSeekPeak(Date.parse(rec.ts) || Date.now()) ? 'peak' : 'off';
    const pm = PRICES.deepseek.perMillion;
    const hit = Math.min(inTok, Number(rec.cache_read_input_tokens) || 0);
    return (hit * pm.hit[band] + (inTok - hit) * pm.miss[band] + outTok * pm.out[band]) / 1e6;
  }
  if (p === 'gemini') {
    const pm = PRICES.gemini.perMillion;
    return (inTok * pm.in + outTok * pm.out) / 1e6;
  }
  return null;
}

/** The last 30 days of logged calls, by feature and provider, plus average daily spend over 14 days. */
function summarize(records, nowMs) {
  const now = Number(nowMs) || Date.now();
  const since30 = now - 30 * 864e5, since14 = now - 14 * 864e5;
  const out = { calls: 0, inputTokens: 0, outputTokens: 0, cacheHitTokens: 0, usd: 0, byFeature: {}, byProvider: {}, dailyUsd14: 0, unpriced: 0 };
  let usd14 = 0;
  for (const r of Array.isArray(records) ? records : []) {
    const t = Date.parse(r && r.ts);
    if (!Number.isFinite(t) || t < since30 || t > now) continue;
    const cost = callCostUsd(r);
    out.calls++;
    out.inputTokens += Number(r.input_tokens) || 0;
    out.outputTokens += Number(r.output_tokens) || 0;
    out.cacheHitTokens += Number(r.cache_read_input_tokens) || 0;
    if (cost == null) { out.unpriced++; } else { out.usd += cost; if (t >= since14) usd14 += cost; }
    const f = r.feature || 'other', p = providerOf(r) || 'unknown';
    out.byFeature[f] = out.byFeature[f] || { calls: 0, usd: 0, inputTokens: 0, avgInput: 0 };
    out.byFeature[f].calls++; out.byFeature[f].usd += cost || 0;
    out.byFeature[f].inputTokens += Number(r.input_tokens) || 0;
    out.byFeature[f].avgInput = Math.round(out.byFeature[f].inputTokens / out.byFeature[f].calls);
    out.byProvider[p] = out.byProvider[p] || { calls: 0, usd: 0 };
    out.byProvider[p].calls++; out.byProvider[p].usd += cost || 0;
  }
  out.dailyUsd14 = usd14 / 14;
  return out;
}

function runwayDays(balanceUsd, dailyUsd) {
  if (balanceUsd == null || !Number.isFinite(Number(balanceUsd))) return null;
  if (!(Number(dailyUsd) > 0)) return null;
  return Math.floor(Number(balanceUsd) / Number(dailyUsd));
}

const runwayWarn = (days) => days != null && days <= 7;

function maskKey(k) {
  const s = typeof k === 'string' ? k.trim() : '';
  return s ? 'set (ends …' + s.slice(-4) + ')' : 'not set';
}

function plain(status, msg) {
  if (status === 401 || status === 403) return 'key rejected: check it was copied in full';
  if (status === 402) return 'out of credit: top up';
  if (status === 429) return 'too many requests just now: try again in a minute';
  if (status >= 500) return 'the provider is having trouble right now';
  return msg ? String(msg).slice(0, 120) : 'unexpected reply (' + status + ')';
}

/** A free, read-only check: DeepSeek's balance, or Gemini's model list. Never sends anything but the key's own header. */
async function checkProvider(provider, key, fetchFn) {
  const at = Date.now();
  if (!key) return { provider, ok: false, detail: 'no key set', balanceUsd: null, at };
  const f = fetchFn || fetch;
  try {
    const r = provider === 'deepseek'
      ? await f('https://api.deepseek.com/user/balance', { headers: { Authorization: 'Bearer ' + key } })
      : await f('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key } });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch (e) {}
    if (r.status !== 200) return { provider, ok: false, detail: plain(r.status, j && j.error && (j.error.message || j.error.status)), balanceUsd: null, at };
    if (provider === 'deepseek') {
      const usd = j && Array.isArray(j.balance_infos) ? j.balance_infos.find((x) => x.currency === 'USD') : null;
      const bal = usd ? Number(usd.total_balance) : null;
      return { provider, ok: !(j && j.is_available === false), detail: j && j.is_available === false ? 'out of credit: top up' : 'working', balanceUsd: Number.isFinite(bal) ? bal : null, at };
    }
    return { provider, ok: true, detail: 'working', balanceUsd: null, at };
  } catch (e) {
    return { provider, ok: false, detail: "couldn't reach it: " + String(e.message || e).slice(0, 80), balanceUsd: null, at };
  }
}

/** One tiny real answer from Gemini, to prove the backup really answers. Costs a fraction of a cent. */
async function testGeminiAnswer(key, model, fetchFn) {
  const f = fetchFn || fetch;
  const started = Date.now();
  if (!key) return { ok: false, detail: 'no key set' };
  try {
    const r = await f('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model || 'gemini-3.5-flash') + ':generateContent', {
      method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with the single word OK.' }] }], generationConfig: { maxOutputTokens: 256 } }),
    });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch (e) {}
    if (r.status !== 200) return { ok: false, detail: plain(r.status, j && j.error && j.error.message), ms: Date.now() - started };
    const reply = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts ? j.candidates[0].content.parts.map((p) => p.text || '').join('').trim() : '';
    const why = j && j.candidates && j.candidates[0] && j.candidates[0].finishReason;
    return { ok: !!reply, detail: reply ? 'answered "' + reply.slice(0, 20) + '"' : 'no answer text' + (why ? ' (' + why + ')' : ''), ms: Date.now() - started };
  } catch (e) {
    return { ok: false, detail: "couldn't reach it: " + String(e.message || e).slice(0, 80), ms: Date.now() - started };
  }
}

module.exports = { PRICES, isDeepSeekPeak, callCostUsd, summarize, runwayDays, runwayWarn, maskKey, checkProvider, testGeminiAnswer };

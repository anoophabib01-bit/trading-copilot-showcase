'use strict';
// ── The way to the model on a cloud desk (stage 1, 2026-11-29) ───────────────
// On a cloud desk the plan's monthly allowance, through the relay, is the only
// way to the model. Before this, aiAvailable() in server.js was true whenever a
// DeepSeek or Gemini key sat in the desk's config, whatever the plan, and the
// provider chain put that key first. So a key in a cloud desk's config granted
// unlimited AI replies on any plan, outside the allowance.
//
// The owner's own app (cloud false) behaves exactly as before: his own key
// first, Gemini as the backup.
//
// Pure. server.js passes CLOUD_DESK and coach.on(); groq-agent.js holds no key
// when its relayOnly flag is set.

/** What a cloud screen is told when no AI reply can be made. Names no key. */
const NO_AI_CLOUD = 'AI replies are not available right now. Your rules, warnings and trade receipts all work.';
/** What a cloud desk answers when someone tries to save a key. */
const NO_OWN_KEY = 'This desk does not use a key of your own: AI replies come with your plan.';

/** An agent's error text as a cloud screen may show it. The relay refuses with "coach unavailable: <code>" (the
 * server matches that text to answer from the trader's data); a cloud trader is shown NO_AI_CLOUD instead.
 * The owner's app (cloud false) gets the text unchanged. */
function screenError(msg, cloud) {
  if (cloud && /coach unavailable:/i.test(String(msg || ''))) return NO_AI_CLOUD;
  return msg;
}

/** Is there a way to the model right now? coachOn: the plan includes replies and the month has room. */
function aiAvailable(cfg, cloud, coachOn) {
  if (cloud) return !!coachOn;
  const c = cfg || {};
  return !!((c.deepseekApiKey && !c.disableDeepSeek) || c.geminiApiKey) || !!coachOn;
}

/** The config as the provider chain and the key checks may see it. Cloud: a copy with the keys removed. */
function withoutOwnKeys(cfg, cloud) {
  if (!cloud) return cfg;
  const c = Object.assign({}, cfg);
  delete c.deepseekApiKey;
  delete c.geminiApiKey;
  return c;
}

module.exports = { NO_AI_CLOUD, NO_OWN_KEY, aiAvailable, withoutOwnKeys, screenError };

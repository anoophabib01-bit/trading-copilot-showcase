// "Plan ended" / "Trial ended" banner on the cloud desk (2026-11-13, Anoop: "itself to say Plan ended with a link to
// plans in both dark and light mode"). The plan state comes from the bridge (desk_plan) through /api/pp-state as
// `plan`; null = unknown or not a cloud desk, so nothing shows. live-data.js calls it on load and live-ws.js on its
// 30 s refresh, so the banner appears within about a minute of the plan ending and goes again after a payment.
// Colours are the theme variables only (--surface, --red, --text, --accent...), so it follows every skin, light and dark.
(function (root) {
  var PLANS_URL = 'https://www.payoutpartner.co/app/#plan';

  // Same wording rule as the web app and the add-on: a lapsed paid plan says "Plan ended", a finished trial "Trial ended".
  function planNotice(plan) {
    if (!plan || plan.live !== false) return null;
    var head = plan.reason === 'trial_used_on_this_pc' ? 'This PC already used a free trial' : plan.plan ? 'Plan ended' : 'Trial ended';
    return { head: head, body: 'Live warnings and new account updates are paused on this desk. What is already here stays readable.', link: 'See plans', href: PLANS_URL };
  }

  function show(plan) {
    var doc = root.document; if (!doc || !doc.body) return;
    var n = planNotice(plan), el = doc.getElementById('pp-plan-banner'), app = doc.getElementById('root');
    if (!n) {
      if (el) { el.remove(); doc.body.style.display = doc.body.style.flexDirection = ''; if (app) app.style.flex = app.style.minHeight = app.style.height = ''; }
      return;
    }
    if (!el) {
      el = doc.createElement('div');
      el.id = 'pp-plan-banner'; el.setAttribute('role', 'alert');
      el.style.cssText = 'flex:none;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:10px 16px;' +
        'background:color-mix(in srgb,var(--red) 14%,var(--surface));color:var(--text);border-bottom:1px solid var(--red);' +
        'font:500 13px/1.4 var(--font-ui,system-ui);z-index:50';
      el.innerHTML = '<span aria-hidden="true" style="width:8px;height:8px;border-radius:50%;background:var(--red);flex:none"></span>' +
        '<b data-h style="font-weight:700"></b><span data-b style="color:var(--text-mid,var(--text));flex:1 1 280px"></span>' +
        '<a data-l target="_top" rel="noopener" style="flex:none;padding:6px 14px;border-radius:6px;background:var(--accent);color:var(--accent-active-text);font-weight:700;text-decoration:none"></a>';
      // The page is a fixed full-height column: the banner takes a row and the desk shrinks to fit, never covered.
      doc.body.style.display = 'flex'; doc.body.style.flexDirection = 'column';
      if (app) { app.style.flex = '1 1 auto'; app.style.minHeight = '0'; app.style.height = 'auto'; }
      doc.body.insertBefore(el, doc.body.firstChild);
    }
    el.querySelector('[data-h]').textContent = n.head + '.';
    el.querySelector('[data-b]').textContent = n.body;
    var a = el.querySelector('[data-l]'); a.textContent = n.link; a.href = n.href;
  }

  root.PPPlanBanner = function (plan) { root.PP_PLAN = plan || null; if (root.document && root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', function () { show(root.PP_PLAN); }); else show(plan); };
  if (typeof module !== 'undefined' && module.exports) module.exports = { planNotice: planNotice, PLANS_URL: PLANS_URL };
})(typeof window !== 'undefined' ? window : globalThis);

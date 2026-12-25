# PayoutPartner — skinnable workspace mockup

Built from `references/payoutpartner-brief.md` wireframes (content and hierarchy fixed) and `references/maru-and-his-family.md` (theme story). **The original Co-Pilot kit (`ui_kits/copilot-desktop/`) is untouched.**

## Switching designs
Titlebar **Skin** control, or Tweaks → Design, or URL `?skin=original|cream|white|maru&mode=light|dark`.
- `original`: G5 (Paper / Indigo)
- `cream`: "PostHog". Cream canvas, olive ink, yellow CTA, IBM Plex Sans, 6px radii, pill chips
- `white`: "Coinbase". White canvas, #0052ff, Inter at weight 400 for display, pill buttons, 16px cards
- `maru`: warm ground, burnt-orange mark, Bricolage Grotesque + IBM Plex, square 2px corners

A skin is one class on `<html>` (`tokens/skins.css`), so every DS component reskins with it.

## Screens
Account Picker (⇄ Account) · left Account-health panel with today's Maru forming live · tabs Analysis, Journal, Trades, Insights, Plan, Cost, **Family Tree**, **What-if** · Jessi dock (coaching / rule-break / data-correction messages, quick replies).
States (Tweaks → State): normal, empty, loading, close to floor, breached, data-corrected.

## Maru storyline
- **Today:** the left panel and the Journal "month as Marus" strip. Insights explains the three forms (Wick / Body / Marubozu) with their gates (`maruForm()` in Maru.jsx).
- **Family:** the Family Tree tab. Recovery % sits on top. Root (own cash) → Elders (grey, best-day portrait, lesson) + Maru (live). Children grow from the account that paid out; the next child is dashed. Solid = fee repaid, hollow = not yet.
- **Earned gate:** the Next account card shows what's missing and never a buy button. The Partners shelf (Affiliate-tagged) appears only on Family Tree and Cost, dims while the gate is closed, and is hidden on breach.

Not built yet: Landing, Sign up / Login, Primer, Payment, Onboarding, mobile layouts.

## Workspace v3: `Workspace v3.html` (newest) — chat-centered
Jessi chat is the center and primary surface (your direction). v2 is kept aside.
- **Frame:** account panel left · chat center · opening a top-bar tab slides a panel over the chat with ✕ Back to chat.
- **Chat:** resizable preset S / M / L (M default; title-bar control + Tweaks). Quick-action buttons above the input (Full analysis, Run checklist, Mark NY levels, 4H bias, Power of 3, Log a trade). Voice button.
- **Chat can act, not just answer:** rich reply cards for the trade ticket (Confirm / Dismiss), the pre-trade checklist, a live chart reading, and a trade rendered as Maru — plus plain text + buttons. It also switches tabs/accounts, marks the chart and logs trades from the thread.
- Same left panel, guards, feed, chart tools, settings, recap, picker, alarms, tour and 5 skins as v2.

## v3 update — multi-instrument, forex-ready, beta feedback (latest)
Applied to v3 (shared files, so v2 inherits the data/components):
- **Instruments:** title-bar indicator shows the instrument being read (MNQ / MES / MGC / NQ / ES / GC) with a live pulse; click to switch; a toast fires on change ("📈 Now reading NQ…"). Figures follow the active instrument. Data in `PP.instruments`.
- **Futures / Forex:** Accounts tab has an asset-class toggle; Forex/CFD shows a "coming soon" panel but the base is in place (`PP.assetClass`).
- **Chat:** emojis + a typing indicator; answers prop-firm industry questions (evals, trailing drawdown, daily loss, consistency, payouts, forex) from `PP.faq`, not just the running account.
- **Rules:** added "Prop-firm basics" (plain-English) and a "Firm directory" of common futures & forex firms (`PP.basics`, `PP.firms`) — neutral, no recommendations.
- **Journal:** every trade carries its instrument; a "Running day" banner shows today's live trades and instruments; instrument filter added. The duplicate journal inside Review was removed (it points to the Journal tab).
- **Feedback:** PostHog-style 💬 widget (Idea / Bug / Love / Confusing + note + screenshot) in the title bar and the ⋯ menu.
- **Motion:** today's Maru breathes (`maru-live`); chat shows a typing animation.

### Known UI limits in the mockup (not production behaviour)
- Typed text in Settings/forms resets when a toggle flips (demo state only).
- The instrument switch changes the label/toasts but the sample figures are illustrative, not re-derived per instrument.
- Forex is a placeholder panel; no forex data or rules yet.
- Everything is sample data; nothing persists on reload.

## Onboarding flow: `Onboarding.html` (Maru skin)
New-user path, one file, internal steps: **Landing** (hero with Maru, the earn-your-next-account loop, partners strip) → **Sign up / Log in** (split screen, Google option) → **Primer** (revised: 6 steps, each illustrated by a Maru candle — eval, drawdown floor, daily loss, target & payout, Maru forms, the earned loop) → **First account** (asset class incl. Forex SOON, firm, size) → **Plans** → **Confirmation**. "Enter my desk" opens `Workspace v3.html?skin=maru&mode=light`. Deep-link a step with `?s=landing|signup|primer|account`.

## Safety / going live
- **Snapshot:** the full current design is frozen at `ui_kits/_snapshots/payoutpartner-2026-10-26/` — nothing here is lost if v3 changes or fails; pull any old piece from there.
- **v1 (clean 3-tab) and v2 (tabbed)** remain alongside v3. v3 + Maru is the chosen direction; Onboarding leads into it.

### Payment / plans (in Onboarding)
After "Add your first account": three tiers with a monthly/yearly toggle (−20% yearly) — **Rookie** $19/$15, **Funded** $39/$31 (most popular), **Desk** $79/$63. A "10-day free trial, no card" path sits below. Investment-framing copy ("An eval costs more than this") and three motivating quotes. Paying or starting the trial lands on a confirmation that shows the account added (Lucid A · 50K · EVAL, Active or Trial · 10 days), then "Enter my desk" → Workspace v3 (Maru). Deep-link `?s=payment`.

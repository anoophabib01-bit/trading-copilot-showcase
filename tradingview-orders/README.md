# TradingView orders: the removed order code (backup)

On 2026-11-20 Anoop asked for everything related to placing orders to be removed from the app, and for the
removed code to be kept here. Since then the app places, closes and cancels **no** orders, anywhere: not on
the local desk, not on a cloud desk, not from Telegram, not from an agent. Every guard warns; the trader acts
in the platform.

Nothing in this folder is loaded by the app. It is a record and a way back.

## What was removed, and where it is now

| Removed | What it did | Kept here |
|---|---|---|
| Confirm flow (`handleTradeConfirm`, `placeMarketOrder`, double-submit guard, freshness check) | Sent an approved ticket to the broker (TradingView, or NinjaTrader with its order switch) | `snippets/server-confirm.txt`, `app/trade-confirm-rules.js`, `app/trade-confirm-dedup.js`, `app/confirm-expiry.js`, `app/order-gateway.js` |
| ASSIST (the You / Partner switch) | Offered a ticket for every fired setup of a playbook allowed to trade; CONTROL could submit with no click | `snippets/server-assist-tickets.txt`, `app/autonomy-ticket.js`, `app/autonomy-exec.js` |
| The Judge's `TRADE_TICKET` line | Turned a GO verdict into a one-click ticket | `snippets/server-judge.txt`, `app/trade-ticket-parse.js` |
| Order from the panel, Jessi's `panel_order` tool | Raised a ticket with stop and target | `snippets/server-panel-order.txt` |
| Auto-close | Closed a position at the per-trade stop, at the protection stop/target, and reduced an oversize position (with a Jev fast-confirm) | `snippets/server-auto-close.txt` |
| Order cancel | Cancelled a working order | `snippets/server-order-cancel.txt` |
| Telegram `/close`, `/yes`, order from a message | Closed everything, or placed an order, after `/yes` | `snippets/telegram-orders.txt` |
| AI entry gate in shadow | Recorded the state at every entry order | `app/ai-decision-gate*.js` |
| Live-orders relaunch | The watchdog restarted an armed session with `launch-live.bat` | `snippets/server-arming.txt`, `app/session-arming.js`, `app/launch-live.bat` |
| NinjaTrader order calls | `/order`, `/close`, `/cancel` on the desktop bridge | `snippets/nt8-adapter-orders.txt` |
| Screens | Ticket pop-up and Confirm, Offer a ticket, You / Partner, the classic page's ticket card, form and toggle | `snippets/ui-orders.txt`, `snippets/classic-ui-orders.txt` |
| Launchers | `START PAYOUTPARTNER (LIVE ORDERS).bat`, `... V3 (LIVE ORDERS).bat`, `START SIM101 GUARD TEST.bat` | `launchers/` |
| The free tier's softening of an order refusal | `tier.applyTier` | `snippets/tier-applyTier.txt` |
| Tests of all of the above | | `app/test/` (`*.removed.js` are single tests cut out of files that stayed) |

`original-before-removal/` holds whole copies of every file that was edited, as they were just before the
removal. The git history has the same: the commit before the removal is `b9930280` on `feat/trial-to-plan`.

## What stayed

- The guards still watch and **warn**: per-trade stop, position protection, the oversize guard, the size freeze,
  the rulebook checks and the GO badge (`prop-risk-check.js`). They close nothing.
- The size calculator ("Size from your stop") still works; it never sent anything.
- Read-only broker calls (positions, account, orders list) are untouched.
- The TradingView project (`tradingview-mcp/`) and the NinjaTrader add-on still contain their own order tools.
  The app can no longer reach them: `mcp-tool-policy.isOrderTool` refuses every order tool at the bridge.

## Bringing it back

Do not paste it back piecemeal. Restore from the commit before the removal and re-apply, and treat it as a new
feature: it needs Anoop's word, the launchers, the tests, and a live Sim101 test before any real account.

`tools/` holds the small scripts used to cut and save the code during the removal.

# MNQ Co-Pilot — Architecture Overview

*Rewritten 2026-10-01 against the code as it actually stands. The previous
revision (2026-09-18) described 27 modules; there are 155. It also stated
`server.js` was "~4000+ lines" (it is 20,142) and pointed at two modules by the
wrong path. Those numbers mattered — see "Documentation drift" below.*

This document explains how the whole app fits together for someone who has
never seen the codebase: the process model, the subsystems, the WebSocket
protocol, and the path from a click in the browser to a real order. For
per-agent detail (personas, prompts, tools) see `AGENTS.md`. For the cold-start
tour see `HANDOVER.md`.

## Scale, measured

| | |
|---|---|
| `app/` modules | **246** files, **70,045** lines (230 at the root + 16 in `core/`) |
| `app/server.js` | **24,256** lines — 138 `require`s, 125 WebSocket cases, 31 `handle*` functions, 24 `start*` monitors, 30 `setInterval` sites, 170 `broadcast` sites, 114 module-level `let`s |
| `app/renderer/` | 21,594 lines (`app.js` alone 15482) |
| Tests | **4,975** across 423 files (`node --test`, no framework) |
| Runtime processes | 3 (server, `tradingview-mcp` child, TradingView Desktop) + optional watchdog |

Read that top-to-bottom before planning any change: the single-file server is
the dominant architectural fact of this codebase.

## What this is

A personal trading co-pilot for MNQ (Micro Nasdaq) and MGC (Micro Gold)
futures. It watches a live TradingView Desktop chart, enforces hand-authored
discipline rules, and runs purpose-built LLM agents (a coach, a debate panel, a
scalper, a post-session analyst, typed Jev batteries) over that chart and the
trader's own history. On a strict opt-in path it can place and close real
market orders.

The design centre of gravity is **not** prediction. It is **preventing a known
set of self-inflicted losses** — oversizing, revenge trading, sizing up after a
loss, trading past a day stop. Every architectural decision below is downstream
of that, and the dominant failure mode the app must defend against is **a
protection that is silently not working.**

## Process model

No build step, no framework routing.

```
"START PAYOUTPARTNER.bat"  (or "START PAYOUTPARTNER (LIVE ORDERS).bat" for real orders)
  → launches TradingView Desktop with --remote-debugging-port=9222 (CDP)
  → waits ~30s for it to boot
  → node app/server.js                       main process, listens on :7433
       └─ spawns tradingview-mcp/src/server.js as a child
            (newline-delimited JSON-RPC over stdio)
            └─ drives TradingView Desktop over Chrome DevTools Protocol
  → opens a browser window at http://localhost:7433
```

`app/server.js` is a raw `http` server + `ws` WebSocketServer. `express` is a
listed dependency with no Express routing anywhere. The UI is a plain page
(`app/renderer/index.html` + ~20 scripts), **not** a packaged Electron app —
`app/main.js` / `preload.js` are a secondary shell not on the primary launch
path.

`TV_ALLOW_LIVE_ORDERS=1` is set only by the LIVE ORDERS launcher. Without it
`tradingview-mcp` does not even *register* `trading_place_market_order`, so
every guard runs in detect-and-alarm mode. This is a deliberate standing
decision, not a bug.

## Subsystems

155 modules cluster into ten subsystems. Only the load-bearing members are
named; the rest follow their cluster's conventions.

### 1. AI transport and routing
`groq-agent.js` (919 ln) is the single provider-agnostic transport despite its
historical name — OpenAI-shaped SSE plus the tool-execution loop, for every
persona. `provider-chain.js` is the routing policy: DeepSeek
`deepseek-v4-flash-vision-exp` primary, then a two-step fail-open ladder
(`deepseek-v4-flash` → `gemini-3.5-flash`, Gemini being break-glass only and
**alarmed in the UI** when it answers). `claude-agent.js` holds prompts and
tool schemas **only** — it talks to no API. `tier.js` gates refusals by licence
tier. `typesafe-client.js` / `typesafe-router.js` / `typesafe-battery.js` /
`typesafe-journal.js` are the separate TypeSafe (Jev) path for **typed**
judgments rather than prose.

**A provider must be added to BOTH `provider-chain.js`'s `KNOWN_PROVIDERS` and
`groq-agent.js`'s `VALID_PROVIDERS`.** One without the other is skipped
*silently*. DeepSeek requests must send `thinking: {type:'disabled'}` unless
`max_tokens` is also raised to ~16000.

### 2. TradingView bridge
`mcp-bridge.js` owns the child process and exposes two **independently tracked**
health signals that have diverged and caused real bugs: `ready` (child process
up, handshake done) and `tvConnected` (a 30s `tv_health_check` proving the CDP
socket is alive). Neither proves the **broker panel** is readable — that
conflation is the origin of several incidents.

`priority-lock.js` provides `withBrokerLock` and `withChartLock`: FIFO
serialisation over the single TradingView connection, with a high-priority fast
lane for the position read (measured lock depth reached 7, turning a 5s cadence
into an effective 20–30s) bounded by an anti-starvation rule. `tv-tool-args.js`,
`mcp-quote.js`, `chart-bar-cache.js` and `panel-repair.js` surround it.

### 3. The broker feed and P&L
`tv-broker-feed.js` (1,689 ln — the second-largest module) folds the broker
panel into trades using balance-delta-at-flat. `positions-read-quality.js` is
the **G28 arbiter**: given zero position rows, is the account genuinely flat or
is the table simply not painting? It decides from evidence *outside* the panel
(a working TP/SL order cannot exist without a position; the signed net of
today's filled orders). `position-events.js`, `broker-verify.js` (three-way
reconciliation), `agent-pnl.js` (ONE day-P&L number for every agent),
`equity-peak.js` and `account-floor.js` complete it.

Day P&L reads `gr_history` first. `balance_ledger` is the wrong store on a
mixed-`pnlBasis` day and is reported as a disagreement, never silently
resolved.

### 4. Enforcement — the guards that can act
This is the safety-critical spine.

| Module | Enforces |
|---|---|
| `order-gateway.js` | **the refusal primitive** — one answer to "may this order go out?" |
| `oversize-guard.js` | reduces a position over `sizeCap` back to the cap |
| `per-trade-stop.js` + `position-protection.js` | per-trade max loss; app-side stop/target band |
| `trade-confirm-rules.js` / `-dedup.js` | the no-override confirm gate + double-submit guard |
| `autonomy-gate.js` / `-modes.js` / `-exec.js` / `-ticket.js` | the ASSIST toggle — OFF or ASSIST, nothing else (collapsed from a four-rung ladder 2026-10-01) |
| `firm-rules.js` / `firm-packs.js` | per-prop-firm drawdown type as a branch, not a string |
| `drawdown-guard.js`, `slot-guard.js`, `coach-guard.js` | account floor, slot identity, advisory bounds |
| `core/size-freeze-guard.js` | size-up-after-loss (moved out of `renderer/` 2026-10-01, Gap 3) |

**Autonomy has one mode: ASSIST.** Collapsed 2026-10-01 from
MYSELF → SHADOW → ASSIST → CONTROL at Anoop's request ("instead of confusing in
4 modes lets merge all the modes into just one as ASSIST"). CONTROL —
unattended order placement — is gone, and gone from `EXECUTING_MODES` by
construction, so **no configuration can let the app place an order without a
click**. That also retires the evidence bar and the C-ADX waiver that had made
unattended execution genuinely reachable. SHADOW is gone as a *mode* only:
shadow recording is per-playbook (`shadowOnly` in `playbook-registry.js`) and
continues. Legacy persisted modes migrate toward safety per value —
`live → assist` (tighter), `shadow → off` (shadow placed nothing, so it must
not gain the ability to).

**Exactly two code paths can place an order**, and both take their *decision*
from `orderGateway.decideOrder()`: `placeMarketOrder()` (the gateway proper) and
`handleTradeConfirm`'s bracket path, which bypasses the gateway's *mechanics*
only — deliberately, documented at the call site, because it sits inside
`withChartLock`, avoids `withBrokerLock`, and carries a stop/target bracket the
gateway's intent shape does not model. That split is sound: one decision, two
mechanisms.

Three guards (oversize, per-trade stop, position protection) ride **one**
positions read and therefore share **one** liveness truth —
`positionReadLiveness()` in `server.js`, measured against
`OVERSIZE_STALE_READ_MS` (4× the watch cadence). Green requires a *recent
successful read*, never a config flag. This exists because on 2026-09-30 all
three went blind together off a single empty-but-rendered positions table and
the only badge on screen stayed green; see `oversize-guard.js`'s header.

### 5. Playbooks and detectors (no AI)
`playbook-spec.js` makes playbooks A/B/C executable; `playbook-registry.js`
gives each its own switch; `playbook-c.js` is engulfing-bar validity;
`detectors.js` (532 ln) holds the bar patterns; `amd-phase.js` is the pure PO3
phase detector; `htf-alignment.js` is the single gate above every playbook
(15M decides, 1H reports); `signal-ledger` → `signal-outcome` →
`signal-verdict` → `drift-edge` is the measurement chain — **the strongest
closed loop in the app**.

### 6. Accounts, firms and instruments
`instruments.js` holds the contract specs every dollar figure depends on.
`firm-rules.js` is one engine for every prop firm's drawdown.
`accounts-index.js`, `account-db.js`, `account-snapshot.js`, `verify-slot.js`,
`slot-guard.js`, `journey-tracker.js`, `payout-eligibility.js`,
`lifetime-history.js` / `-store.js`, `trader-profile.js`,
`prop-firm-doctrine.js`.

### 7. Memory and learning
`pattern-memory.js` + `-store.js` + **THE LOOP** detect *repeats* against an
append-only episode ledger and speak only about today. `chat-archive.js`
captures everything in the chat pane via a MutationObserver — completeness is
structural, not 111 instrumented call sites. `failure-chain.js` reconstructs
*why* a day failed (the turning point, not the biggest loser) and attributes
every losing dollar to exactly one cause by fixed precedence, so the dollars add
up to the day. `mistake-patterns.js` (F1–F4), `armed-detectors.js`,
`advice-store.js` / `advice-grader.js`, `answer-store.js`, `mind-log.js`,
`journal-notes.js`, `trade-ledger.js`, `expectancy.js`, `counterfactual.js`,
`composite-score.js`.

### 8. Protocols and self-check
Four named protocols, each pure-decision with a thin runner in `server.js`:
`feed-protocol.js` (**Protocol 2**, live-feed integrity — 7 checks, auto-repair,
evidence report), `health-protocol.js` (**1**, every 3 days),
`trust-protocol.js` (**3**), `risk-protocol.js` (reachable only from
`scripts/risk-protocol-check.js`). Plus `watchdog.js` / `watchdog-status.js`
(separate supervisor process), `watcher-liveness.js`, `consistency-check.js`,
`coverage-report.js`, `crash-logger.js`.

Every check carries four things: a verdict (`pass`/`fail`/**`unknown`, never
folded into pass**), the downstream *impact* in plain terms, a machine-readable
*rectify* action or null, and the *evidence* behind the verdict.

### 9. Bars, recording and replay
`bar-recorder.js`, `bar-archive.js`, `bar-recovery.js`, `bar-schedule.js` build
the intraday history TradingView will not give. `trade-forensics.js` (MAE/MFE),
`forensics-report.js`, `backtest.js`, `shadow-recorder.js`, `overnight-scan.js`,
`hour-edge.js`.

### 10. Surfaces
`live-status.js` renders `sessions/Now.md` as a **rewritten-whole projection**,
never an append. `now-page.js` is the phone surface. `week-rollup.js` (740 ln) +
`week-store.js` are the Week tab, with a money × process quadrant verdict
because disc% and P&L are inversely correlated in Anoop's own data.
`day-plan.js`, `today-status.js`, `session-arming.js`, `session-windows.js`
(DST-aware IST), `in-trade.js` (624 ln), `exit-drift.js`, `exit-battery.js`,
`reply-style.js`, `voice-intent.js`, `telegram-bot.js`.

## The WebSocket protocol

Every client→server interaction flows through **one** dispatcher — 124 `case`
labels on `msg.type` — into 31 `handle*` functions. `send(ws, obj)` replies to
one client; `broadcast(obj)` pushes to all, from 170 sites.

The protocol splits roughly into: chat/agents (`chat-send`, `jessi-chat-send`,
`debate-chat-send`, `scalper-chat-send`, `jessi-voice-send`,
`post-session-review`), state (`config-set`, `mode-switch`, `rules-get/set`,
`trading-mode-get/set`, `firm-select`), guards and status
(`oversize-guard-status/-toggle`, `position-guards-status`, `watchers-get`,
`autonomy-get/set`, `perf-get`), monitors (`*-check-now`, `*-monitor-toggle`),
protocols and repair (`feed-protocol-run`, `health-protocol-run`,
`trust-protocol-run`, `mount-panel-tables`, `restart-watchers`,
`drop-phantom-trades`, `merge-duplicate-rows`), trading
(`trade-confirm-request`, `order-cancel`, `panel-order-request`,
`signal-decision`), and data/reporting (`week-report-get`, `forensics-get`,
`lifetime-get`, `session-*`, `data-*`).

**A broadcast with no client `case` reads exactly like a working feature.**
`ws-client.js`'s `default: break` drops it silently. Four remain unwired:
`journal-saved`, `reviews-loaded`, `reply-audit-data`, `bar-record-data` (all
non-risk; the risk broadcasts were wired after the 2026-09-23 audit).

## Rules are data, not code

`app/rules.json` is the single source of truth for every discipline number —
size cap, trades/session, daily loss tiers, session windows as IST minutes.
`loadRules()`/`getActiveRules()` read it at runtime. **No persona, prompt or
module may hardcode a number that already lives there**; past bugs came from
exactly that drift.

Three independent axes select state:
- **`mode`** (`eval` | `funded`) — which account's rules/data apply, persisted
  in `~/.trading-copilot-config.json`.
- **`tradingMode`** (`standard` | `scalper`) — the Scalper overlay.
- **the active firm pack** (`firm-packs.js`) — whose drawdown math applies.

## Live monitors and cadences

24 `start*` functions own 30 timers. The ones that matter:

| Cadence | What |
|---|---|
| 5s | positions read (`TV_POSITION_WATCH_MS`) — feeds all three acting guards |
| 5s | guard-status heartbeat (`startOversizeStatusHeartbeat`) |
| 10s | broker account poll (`TV_BROKER_POLL_MS`) — the authoritative fold |
| 60s | panel watchdog, PO3, C-ADX, HTF cache |
| 15m | shadow resolver |
| 1h | week auto-freeze |
| 3 days | Protocol 1 |

`ALL_MONITORS` is the watchdog's restart list and covers **7** of the 24 — see
Gap 5.

## Crash guards

`uncaughtException` / `unhandledRejection` handlers at the top of `server.js`
log and deliberately **keep the process alive**. This process runs the
monitors, the agents, the guards and the bridges for a live trading session. Any
new code path must not be the one that finally brings it down.

---

# Architecture gaps (2026-10-01)

Each is measured, not impressionistic. Ordered by what can cost money.

### Gap 1 — `server.js` is a 20,142-line monolith
135 requires, 124 WS cases, 111 module-level `let`s, 30 timers, 170 broadcast
sites in one file. Its sections *are* cleanly delineated (largest: a 1,421-line
broker-panel watchdog, then 815 for the WS server, 730 for the positions-read
arbiter, 572 for the debate system), so extraction is mechanical rather than
risky. The cost today is that no one — human or agent — can hold the file in
view, and shared mutable state (111 `let`s) means a change in one section can
affect another with no type or test boundary between them.

### Gap 2 — Six modules are built, unit-tested, and wired to nothing
~1,247 lines of module code plus ~839 lines of passing tests that can never run
in production:

**RESOLVED 2026-10-01 (P2).** Each was decided on its own, not as a batch.

| Module | Lines | Decision |
|---|---|---|
| `ai-decision-gate.js` | 256 | **WIRED IN SHADOW.** See below. |
| `condition-candidates.js` | 241 | deleted — research path, with its tests |
| `feature-separation.js` | 236 | deleted — the dead half of a dead pair |
| `markov-regime.js` | 233 | deleted — research path, with its tests |
| `verify-slot.js` | 198 | **KEPT — it was never dead.** See below. |
| `agreement-filter.js` | 161 | deleted — research path, with its tests |
| `unified-data.js` | 120 | deleted — superseded; `DATA/unified/` does not exist |

`verify-slot.js` was listed as an orphan in error. It calls `main()` at its last
line: it is a standalone operator diagnostic (`node app/verify-slot.js`,
"is my new evaluation actually saving?"), and nothing requires it **by design**.
Unreferenced is not the same as unreachable. So this gap was six modules, not
seven, and the deleted code is recoverable with
`git log --diff-filter=D -- app/markov-regime.js`.

`ai-decision-gate.js` is now observed rather than dormant or live, because an AI
gate in front of entries is a real behaviour change on a live-money account.
`ai-decision-gate-shadow.js` runs it in SHADOW: it records the decision-time
state for every ENTRY to `DATA/ai_gate_shadow/<day>.jsonl` and refuses nothing.
Three properties make that structurally true rather than a promise — `observe()`
returns a record no caller reads, it is invoked **after** the gateway has already
decided, and it makes **no provider call**, so no network round trip or outage
can reach the order path. Scoring is an offline replay against the captured
state, which is the only part that cannot be reconstructed afterwards. Promotion
is `rules.json`'s `aiDecisionGate.live`, deliberately a separate key from
`shadow` so turning the record off and turning enforcement on cannot be one
edit. Exits are not even observed: `bypassesGate()` is consulted first.

Passing tests on unreachable code is the most expensive kind of false
confidence — it looks like coverage. That is why the four went with their tests.

### Gap 3 — Layering inversion: the server required safety logic out of `renderer/`
**RESOLVED 2026-10-01 (P3).** Four pure modules moved from `app/renderer/` to
**`app/core/`**, which is now the home for logic both sides share:

| Module | Why it could not stay in the UI folder |
|---|---|
| `core/size-freeze-guard.js` | the **size-up-after-loss rule**, required by `trade-confirm-rules.js` — the no-override order gate |
| `core/day-rollup.js` | the **trading-day boundary**, required by `server.js`, `trade-tags.js` |
| `core/trade-identity.js` | CSV↔live reconciliation, required by `tv-broker-feed.js` |
| `core/fold-only.js` | the fold-row predicate, required by `server.js` |

A rule the server enforces on real orders no longer lives in the UI directory.
Thirteen `require()`s were re-pointed across `trade-confirm-rules.js`,
`trade-tags.js`, `tv-broker-feed.js`, `risk-protocol.js`, `server.js`, two
scripts and seven test files.

`renderer/index.html` is **deliberately unchanged**. The page still asks for
these by bare basename (`<script src="size-freeze-guard.js">`), and the static
handler resolves an unmatched basename out of `app/core/` — the same arrangement
`SHARED_ROOT_MODULES` already used for `mind-log.js`. Rewriting the tags to point up
into the core directory would 404: a browser normalises a leading "/../" away
before the request is ever sent, so the server would search `renderer/` for a
path that is not there. That is the exact bug recorded in the comment at that
handler, and it is why the fix is basename resolution rather than a new path.

Verified by fetching all four over HTTP from a second instance on `MNQ_PORT=7434`
— 200 with correct bytes — and confirming `server.js`, `rules.json` and a bogus
name still 404, so the fallback is not a wildcard. `node --check` and the unit
suite both pass this class of bug, so neither is evidence (TRUST-PROTOCOL
Rule 2).

### Gap 4 — The liveness contract is right, and applies to only three of ~15 surfaces
`positionReadLiveness()` + `guardMode()` solved this properly for the three
acting guards on 2026-09-30: **green requires recent evidence, not a config
flag.** But there are 11+ other independent status/health surfaces
(`htf-status`, `cadx-status`, `watchdog-status`, `watcher-liveness`,
`live-status`, `today-status`, `buildWatchersStatus`, `perfStatusPayload`,
`computeNewsStatus`, four protocols), each computing its own freshness its own
way. The same bug class was found in **three** separate places on 2026-09-30
(the oversize chip, `buildWatchersStatus`'s `running → healthy`, and the
renderer's `r.health || running` fallback) and fixed in those three. The pattern
is structural; the instances are not exhausted.

### Gap 5 — 30 timers, no scheduler, and `ALL_MONITORS` covers 7 of 24
Each monitor owns its own `setInterval`. Only the chart/broker locks coordinate
them. `ALL_MONITORS` — the watchdog's restart list and the only registry of
"what should be running" — holds 7 entries against 24 `start*` functions. A
monitor outside that list that dies is restarted by nothing and reported by
nothing.

### Gap 6 — Documentation drift is severe, and `CLAUDE.md` is read first
**RESOLVED 2026-10-01 (P1), and then it happened again — see below.**

What was wrong: `CLAUDE.md` stated `server.js` was "~4000 lines" against a real
20,142 (a 5× error) and "1729 tests" against 3,405. Both that file and this
file's previous revision pointed at `app/size-freeze-guard.js`, which was then
at `app/renderer/` and is now at `app/core/` (Gap 3). The previous revision
documented 27 of 155 modules. ~40 planning documents sat at the repo root with
no index marking which were current.

The fix was not an edit but an assertion. `app/test/docs-truth.test.js` now
checks the figures against the tree with a 10% tolerance and resolves every
backticked path the five root documents name, with an allowlist where a document
*deliberately* names something absent. `DOCS_INDEX.md` classifies all 42 root
documents CURRENT / HISTORICAL / REFERENCE.

**Then this very document drifted inside one day.** Its "Scale, measured" table
was written on 2026-10-01 and was wrong by the next morning: P2 deleted five
modules, P3 added five under `core/`, and three concurrent sessions grew
`server.js` by 238 lines. The P1 test guarded `CLAUDE.md`'s two figures and left
this table unasserted — the same defect this gap describes, reproduced in the
document reporting it, within 24 hours. That is the honest measure of how fast
prose rots here when more than one session is working.

As of 2026-10-02 the scale table is asserted too (`ARCH_FIGURES` in the same
test), counted the same way the table states it so the document and the test
cannot disagree about what is being counted. **A figure in these documents that
is not asserted should be assumed stale**, and the rule when one of these tests
fails is to update the document, never to widen the tolerance.

### Gap 7 — Four persistence mechanisms, inconsistently applied
12 `dataLoad`/`dataSave` keys, 17 `DATA/` subdirectories, `atomic-write.js` used
by 8 modules, and 11 non-test modules still calling `fs.writeFileSync`
directly. The repo has already lost a day's `day_trades` to a non-atomic write.

### Gap 8 — The master loop: capture closed, scoring still open
Built out through 2026-10-12 (LOOP_CLOSURE_PLAN.md T2/T3/T5). The coaches ARE
graded: `advice-store.js` / `advice-grader.js` record `loop` and `cycle-coach`
advice and grade it against the next measured day with real held/broken
outcomes. The post-session "one fix", the Scalper's coaching and every Judge
verdict (GO and NO-GO) are captured now as well; advice that carries no
parseable check is still appended, stamped `checkable:false`, so the gradeable
fraction has a real denominator and `app/scripts/advice-coverage.js` reports
it. Week commitments are wired but unexercised: the frozen weeks all carry
`commitment: null`, so that loop is waiting on an input, not on code.

Still open: the Judge scorer (verdicts are captured deferred — the join to the
trade or deliberate non-trade that followed is not built yet), the Advice panel
(hold rate per coach), and the reversal edge case in `tv-broker-feed.js` where
two round trips close inside one poll and one merged trade is booked (pinned by
`app/test/fold-reversal.test.js`, flagged todo until the `merged:true` fix).
The app measures and speaks; it now reads back — and the coverage gauge is what
will say when that read-back is strong.

---

## Where to look next

- **Per-agent detail** (personas, prompts, tools, triggers): `AGENTS.md`
- **Cold-start tour**: `HANDOVER.md`
- **TradingView MCP tool-by-tool guide**: `tradingview-mcp/CLAUDE.md`
- **Trading rulebook** (not code): `Prop Trading/CLAUDE.md`
- **Loop/feedback audit**: `IMPROVEMENT_LOOPS_AUDIT.md`, `LOOSE_ENDS.md`
  (both 2026-09-23/24; most of their findings are now closed — 11 of 15 dead
  broadcasts wired, `po3-filter.js` deleted, Telegram token-gated)

# PROJECT_BRIEF.md — what this is, how it is built, and what an evaluator asks

**Who this file is for.** Anyone who needs the whole picture before touching the
code: a new developer, a contractor taking over a subsystem, or an outside team
doing a technical assessment prior to a beta launch. It answers, once and in the
repo, the standard `Project access / Architecture & AI agents / Market data /
Broker & execution / Security / Cost / Deployment / Testing` checklist — the same
eight sections an evaluating firm asks for — so the answers are maintained with
the code instead of living in an email thread.

**Who it is *not* for.** Someone who just wants to run the app. That is
[`INSTALL.md`](INSTALL.md), which is shorter and is the document to hand a new
user.

**The honesty rule this file follows.** It follows this repo's own
[`TRUST-PROTOCOL.md`](TRUST-PROTOCOL.md): a claim is either *measured* (with the
date and the way it was measured) or *hedged*. Where the app does not yet know
something, this file says so rather than estimating. Every "Not measured" below
is a real open item, not modesty.

**Figures are dated.** Anything numeric carries the date it was measured. The
assertion of record is `app/test/docs-truth.test.js`, which fails the suite when
the docs and the tree disagree — so if you change the tree, expect this file to
be part of what you update.

---

## Read in this order, depending on who you are

| You are | Read |
|---|---|
| Installing it on a machine | [`INSTALL.md`](INSTALL.md) → [`README.md`](README.md) |
| New to the code | [`CLAUDE.md`](CLAUDE.md) (rules) → [`ARCHITECTURE.md`](ARCHITECTURE.md) (measured map) → [`AGENTS.md`](AGENTS.md) (the agent roster) → this file |
| Evaluating / auditing it | This file → [`ARCHITECTURE.md`](ARCHITECTURE.md) → [`TODOS.md`](TODOS.md) (live-verified vs not) → [`RISK_PROTOCOL.md`](RISK_PROTOCOL.md) |
| About to change a rule number or a prompt | [`CLAUDE.md`](CLAUDE.md) section "Prompt/LLM changes" — this drives a live-money account |

[`DOCS_INDEX.md`](DOCS_INDEX.md) classifies every root document as CURRENT,
HISTORICAL or REFERENCE. **Only plan from CURRENT.** `docs/archive/` is a record
of past reasoning, not a task list; several files there describe plans that were
abandoned on purpose.

---

## 0. In one page

A single-user, local-first trading co-pilot for **TradingView Desktop**. It
watches the chart the trader already has open, enforces hand-authored discipline
rules that live in a JSON file, and runs purpose-built LLM agents over that chart
and the trader's own history. On one deliberately narrow, double-gated path it
can place real orders on the connected broker account.

The design centre is **not prediction**. It is *preventing a known set of
self-inflicted losses* — oversizing, revenge trading, sizing up after a loss,
trading past a day stop. The dominant failure mode the code defends against is
**a protection that is silently not working**.

### What it is not

- **Not a product.** No installer, no accounts, no billing, no server-side
  component, no auto-update. Distribution work is section 7 below and is unbuilt.
- **Not a market-data or broker integration.** It has no vendor API keys because
  it has no vendor APIs — it drives the desktop app the user already pays for.
- **Not backtest-validated alpha.** It is a discipline and situational-awareness
  tool. Its own docs say so; treat any "edge" claim as unproven.
- **Not cross-platform.** Windows only, by construction (see 7.1).

### Process model

```
START PAYOUTPARTNER.bat                     (or "START PAYOUTPARTNER (LIVE ORDERS).bat")
  |  finds TradingView Desktop, kills any instance started without the debug flag,
  |  relaunches it with --remote-debugging-port=9222, waits for the port
  +-> node app/server.js               main process - http + ws on 127.0.0.1:7433
  |     +- spawns tradingview-mcp/src/server.js  (newline-delimited JSON-RPC over stdio)
  |           +- drives TradingView Desktop over the Chrome DevTools Protocol
  +-> opens a browser tab at http://localhost:7433  (plain page, not a packaged app)
```

Three runtime processes, plus an optional fourth (`app/watchdog.bat`, a
dependency-free supervisor that polls `:7433` every 45s and relaunches once).

### Data flow, in one paragraph

`app/server.js` polls the chart through the MCP child every 5-60s (positions,
account, bars, studies), folds the broker panel into trades by
balance-delta-at-flat, and pushes everything to the browser over one WebSocket.
The browser sends chat turns, rule edits and confirmations back. When an agent
speaks, the server assembles a context object from those same measured numbers,
calls one provider, and streams the reply back. Guards act on the same positions
read the monitors already made — there is no second, private source of truth.

### Measured size (2026-10-26, this machine)

| | |
|---|---|
| `app/` modules | **160** (155 at `app/` root + 5 in `app/core/`) |
| `app/server.js` | **21,023 lines** in a single file — the dominant architectural fact |
| `app/renderer/app.js` | **15,466 lines** (plain browser JS, no framework) |
| Tests | **3,512** across **224** files (`node --test`, no framework); 3,510 pass, 0 fail, 2 `todo` (documented defect, see 8.1) |
| Runtime | Node **v24.19.0** here; `INSTALL.md` requires Node **20+** |

---

## 1. Project access & documentation

### 1.1 Source code, and which version is "the working one"

- **Repo:** `https://github.com/anoophabib01-bit/Trading-Copilot.git`
- **Branch:** `live-feed-loop` (the working branch; `main` exists but the live
  line of development is here)
- **Last commit when this file was written:** `e143ac92` — 2026-10-12,
  *"LOOP_CLOSURE_PLAN: repair dangling sentence in the T6 shadow-gate note"*. The
  commit that added this document changes **no code** — it only adds this file and
  updates the index and README — so for code purposes `e143ac92` and any later
  docs-only commit describe the same state. No hash is quoted for it here, on
  purpose: amending the commit changes the hash, and a hash in prose goes stale the
  moment anyone does that. Confirm which state you are holding with:
>
> ```
> git log --oneline <sha> -- app tradingview-mcp
> ```

> **Take the commit, not the working tree.** The tree on the author's machine
> routinely holds uncommitted in-flight work (on 2026-10-26: five modified files
> across `app/` and `tradingview-mcp/`, plus untracked `designs/` and a new test).
> A clean snapshot of the recorded version is:
>
> ```
> git archive --format=zip -o co-pilot-<sha>.zip <sha>
> ```
>
> **Never** produce a snapshot with `git add -A`. Personal trading data, chat
> logs and a config file holding live API keys sit in the same folder; see 5 and 9.

Two Node projects live in the tree and **both** need `npm install`:
`app/` (the server) and `tradingview-mcp/` (spawned as a child process, not
imported — installing only `app/` leaves every chart feature dead).

### 1.2 Setup instructions for a machine that has never run it

[`INSTALL.md`](INSTALL.md) is the full path and is written to be followed by a
person *or* by an AI assistant. Summary of what it establishes:

| Requirement | Detail |
|---|---|
| OS | **Windows 10/11**, hard requirement (`.bat`/PowerShell launchers, `Get-AppxPackage` lookup, SAPI text-to-speech) |
| Runtime | **Node.js 20+** (`v24.19.0` on the author's machine), no build step, no TypeScript |
| External app | **TradingView Desktop** (the desktop build, not the website) |
| Credentials | A **DeepSeek** API key; optional Gemini key (flagged fallback only) |
| Dependencies | `npm install` in **both** `app/` and `tradingview-mcp/` |
| Config | `%USERPROFILE%\.trading-copilot-config.json` — **outside** the repo by design |
| First run | `SETUP.bat` writes `app/rules.json` + `app/profile.json` for *this* user; skipping it means trading against the previous owner's risk limits |

No Python, no Docker, no database, no build/bundler. The one thing that explains
most setup failures: TradingView must be started **with
`--remote-debugging-port=9222`**, which the launcher does for you — launching it
from the Start menu means the app can never attach.

### 1.3 Development chat logs

Partly available, and worth being precise about, because "our AI-built app"
invites the question of traceability.

**In the repo:** about 20 dated handoff / proposal / audit documents in
`docs/archive/` (`CLAUDE_HANDOFF_*.md`, `CLAUDE_PROPOSAL_2026-09-04.md`,
`bug-audit-report-2026-08-12.md`, `TRADINGVIEW_MCP_AUDIT.md`, the `DSH_*`
plans). These are the reasoning trail: decisions, superseded plans, and
post-mortems written at the time. `ARCHITECTURE.md`'s "Architecture gaps"
section is itself an audit with dates and measurements.

**Not in the repo, by deliberate choice:** the live Claude/DeepSeek conversation
transcripts. They contain the trader's real P&L, account numbers, positions and
personal journal entries, so `.gitignore` excludes `DATA/`, `sessions/`,
`Prop Trading/`, `.dsh-filess/` and `DSH build/`. The product's own chat log —
every message that ever appeared in the app's chat pane — is
`DATA/chat_archive/<trading-day>.jsonl`, append-only and never trimmed.

**Available on request, redacted:** an extract of the architecture and
TradingView-integration threads, with balances, account identifiers and trade
figures removed. Treat this as an NDA-stage item, not a repo item.

### 1.4 Architecture overview

[`ARCHITECTURE.md`](ARCHITECTURE.md) is the measured map: process model, ten
subsystems, the WebSocket protocol, guard liveness, and eight dated gaps. It is
deliberately sceptical — its own scale table is asserted by a test because the
previous revision was wrong within a day.

Short version of the data flow is in section 0 above. The three things a reader
must internalise:

1. **One process holds everything.** `app/server.js` is a 21k-line file: 31
   `handle*` entry points, 25 `start*` monitors, 30 timers, 125 WebSocket cases.
   There is no module boundary protecting you from shared mutable state.
2. **Rules are data.** `app/rules.json` is the single source of truth for every
   discipline number (size cap, trades/day, daily loss tiers, session windows as
   IST minutes). No prompt or module may hardcode a number that lives there.
3. **The broker panel is the only financial truth.** P&L, positions and fills
   are read from TradingView's broker panel DOM, not from an API. That panel is
   occasionally *empty while a position is open*, which is why liveness is a
   first-class concept here (`positionReadLiveness()`, the G28 arbiter).

### 1.5 Feature status — Working / Partly working / Planned

This is the honest triage. "Working" means exercised on live sessions; "partly"
means built and tested but unexercised, unverified, or known-defective in an
edge case.

**Working**

| Feature | Evidence |
|---|---|
| Live chart read: price, OHLCV, symbol/timeframe, studies, drawings, Pine lines/labels/tables | CDP bridge, used every session |
| Discipline engine from `rules.json`: size cap, trades/day, daily loss tiers, day stop, cooldown, IST session windows | Enforced on the order path and surfaced in the UI |
| Chart monitors: engulfing, FVG, SFP, Power-of-3 phase, multi-timeframe alignment | 5-60s cadences; PO3 can auto-fire the debate |
| Ten LLM agent surfaces (main chat, accountability coach, voice, scalper, post-session analyst, 3-lane debate panel, judge, refuter) | `AGENTS.md`; live transcripts in the chat archive |
| Broker-panel P&L fold, live guards (oversize reduce, per-trade stop, position protection) | Armed; **acting** only under the LIVE ORDERS launcher (see 4.2) |
| Append-only chat archive, pattern memory + "THE LOOP" repeat-coaching, failure-chain day diagnosis | Several thousand lines of module code, each with tests |
| Week review tab, live status projection (`sessions/Now.md`), Telegram bridge | Telegram is token-gated |
| Test suite + docs-truth assertions | 3,512 tests, 0 fail (8.1) |

**Partly working**

| Feature | The honest gap |
|---|---|
| Judge verdict scoring | Verdicts are captured (deferred) but the join to the trade that followed is not built — no "was the verdict right?" number exists |
| Week commitments | Wired end to end, but unexercised: no commitment has ever been entered, so the loop has zero records |
| AI entry gate | Runs in SHADOW only; as of 2026-10-12 it had written **zero** records. No scorer until a week of records exists |
| Autonomy ladder | Collapsed to a single mode (`ASSIST`) on 2026-10-01; unattended placement (`CONTROL`) was removed, not disabled |
| Bar recorder / replay, trade forensics (MAE/MFE) | Built; coverage depends on how long the app stayed up |
| Broker-panel reliability | Works, but "empty table that is really a paint failure" is the single most recurring defect class (2026-09-30: all three acting guards went blind together) |
| Closed-trade reconciliation lag | Reported at about 45s by the evaluating team; **not reproduced or measured internally** — see 1.6 item 2 |
| `tradovate.js` REST client | Still required at boot for a legacy account snapshot; the P&L/execution path goes through the TradingView panel instead |

**Planned / not built**

| Item | Note |
|---|---|
| Packaging and distribution (installer, Electron/Tauri app, auto-update) | `app/main.js` + `preload.js` are an Electron shell, but `electron` is **not** a dependency and the shell is not the launch path — treat it as a stub |
| Login, subscription, licence expiry, backend | None. No auth at all; the server binds `127.0.0.1` only |
| macOS / Linux | Blocked by three concrete things (7.1) |
| One shared `exit-policy.js` for enter *and* exit | The enter-AND-exit-profit problem is half-built; exits are currently the trader's job |
| Advice panel (hold rate per coach), latency instrumentation, instrument-agnostic presets | Listed in `ARCHITECTURE.md` Gap 8 and the `README.md` roadmap |

### 1.6 Known issues

Ordered by what can cost money or mislead a reader. Every row is also in
[`TODOS.md`](TODOS.md) (live-verified vs not) or `ARCHITECTURE.md`'s gap list, which
stay the authoritative versions; this is the digest an evaluator can scan.

| # | Issue | Status / evidence |
|---|---|---|
| 1 | **Broker-panel read can fail silently** — an empty-but-rendered positions table is indistinguishable from a flat account | Mitigated, not eliminated: `positions-read-quality.js` decides from evidence *outside* the panel; `positionReadLiveness()` makes "green" require a recent successful read. Origin incident 2026-09-30 |
| 2 | **About 45s before the app reflects a closed/reverted trade** (reported by the evaluating team) | **Not reproduced, not measured, no internal ticket.** A grep finds no such delay in the code; the plausible mechanisms are (a) the 5s position watch serialised behind one chart/broker lock whose measured depth has turned 5s into an effective 20-30s, (b) `tv-broker-feed.js` requiring a flat-confirmation before booking the round trip, (c) a panel repaint stall. Measurement to run: timestamp a close in the broker panel, then log the first poll that reads flat and the first fold that writes the trade — `tv-broker-feed.js` and `priority-lock.js` already carry the counters needed |
| 3 | **Lock contention inflates every cadence** — measured lock depth reached 7 | Documented in `priority-lock.js`: a 5s cadence became an effective 20-30s; a high-priority lane for the position read is bounded by an anti-starvation rule |
| 4 | **`server.js` monolith** — 21k lines, 111 module-level `let`s, 30 timers, no type or test boundary between sections | Sections are cleanly delineated, so extraction is mechanical; `P5_SLICE_PLAN.md` is the measured inventory |
| 5 | **30 timers, no scheduler; `ALL_MONITORS` (the watchdog's restart list) covers 7 of 24 monitors** | A monitor outside that list that dies is restarted by nothing and reported by nothing |
| 6 | **Liveness contract applied to 3 of about 15 status surfaces**; the rest each compute freshness their own way | Same bug class was found in three places on 2026-09-30 and fixed in those three |
| 7 | **Four persistence mechanisms**, `atomic-write.js` used by 8 modules, 11 non-test modules still writing with `fs.writeFileSync` | The repo has already lost a day of `day_trades` to a non-atomic write |
| 8 | **Two round trips closing inside one poll book one un-flagged trade** | Known defect, pinned by `app/test/fold-reversal.test.js` as a `todo` case (the 2 non-passing tests in 8.1). Fix = a `merged:true` flag; the split is not derivable because walk P&L is unknown |
| 9 | **Four broadcasts have no client handler** (`journal-saved`, `reviews-loaded`, `reply-audit-data`, `bar-record-data`) — they read as working features | Non-risk ones; the risk broadcasts were wired after the 2026-09-23 audit. `LOOSE_ENDS.md` lists the older, larger set |
| 10 | **API keys and broker credentials sit in plaintext JSON** in the user profile; no keychain, no encryption | See 5.1 — the top item for an outside review |
| 11 | **No CI.** The suite runs on the author's machine only | `npm test` is not gated by anything |
| 12 | **Book corpus is not redistributable** and not in the repo | See 2.4 |
| 13 | **Prompt behaviour has no eval suite.** Prompt changes are smoke-tested by hand | `CLAUDE.md` states this explicitly; it is a real weakness before a beta |

---

## 2. Architecture & AI agents

### 2.1 Languages, frameworks, libraries

| Layer | Stack | Notes |
|---|---|---|
| Server | **Node.js** (CommonJS), no TypeScript, no transpiler, no bundler | `app/server.js` is a raw `http` server + `ws` WebSocketServer. `express` is a listed dependency with **no Express routing anywhere** |
| UI | **Plain HTML/CSS/vanilla JS** in `app/renderer/` (23 script files, 15,466 lines in `app.js`) | No React/Vue/Svelte, no build step. Charts in the journal are hand-rolled canvas |
| Desktop shell | `app/main.js` + `preload.js` (Electron API) | **Stub**: `electron` is not in `app/package.json`, not on the launch path |
| TradingView bridge | **Node ESM**, `@modelcontextprotocol/sdk`, `chrome-remote-interface` | A real MCP server: exposes about 90 tools, also usable standalone via its `tv` CLI |
| Server deps | `ws`, `xlsx` (via `@e965/xlsx`), `pdf-parse`, `node-telegram-bot-api`, `dommatrix` | Deliberately small; no ORM, no DB driver, no scheduler library |
| Rules / config | JSON files read at runtime | `app/rules.json`, `app/profile.json`, `%USERPROFILE%\.trading-copilot-config.json` |
| Persistence | Flat files — JSON, JSONL, CSV, Markdown | No SQLite, no cloud. 17 subdirectories under `DATA/` plus `sessions/` |
| Speech | Browser speech recognition (in), Edge neural TTS with Windows SAPI fallback (out) | No speech vendor; DeepSeek has no audio API |

### 2.2 How the agents are implemented

**No agent framework** (no LangChain/AutoGen/CrewAI). An "agent" here is a tuple:
*a persona string* + *a pre-gathered deterministic context object* + *a tool
allowlist* -> **one** streaming call through `app/groq-agent.js`, a
provider-agnostic OpenAI-shaped SSE transport with the tool-execution loop.

The important design choice: **the debate panel is not agents talking to each
other.** `server.js` runs three lanes in parallel, each with a different persona
*and a different slice of reality*:

- **Technical/Analysis lane** — structure only. Deliberately **excluded** from
  P&L and account data.
- **ICT Power-of-3 lane** — AMD phase judgment, gated on the same mechanical 1H
  bias the monitor uses.
- **Discipline lane (Jessi)** — rule adherence; its per-trade data is *pre-seeded
  into context* because this lane has no tools and previously fabricated numbers
  when forced to guess (2026-08-10 incident).

Their three text answers are then handed **as strings** to the **Judge**, whose
prompt fixes a decision hierarchy — *discipline overrides technical overrides
P&L* — and who must emit a machine-readable `TRADE_TICKET: side=... size=...`
line on a GO. A **Refuter** is fired fire-and-forget after any GO and may only
reply `NO OBJECTION` or one specific objection.

Consequences worth stating to an evaluator:

- **Information isolation is deliberate** — the lanes cannot coordinate, so they
  cannot agree with each other by contamination. The disagreement is the product.
- **Grounding is checked after the fact.** `verdict-grounding.js` compares every
  figure the Judge cites against `judgeContext` and `rules.json`, and appends a
  hedge warning when one cannot be traced. This exists because the model once
  invented numbers.
- **Every agent shares one P&L number** (`agent-pnl.js`) so two surfaces cannot
  disagree about the day.
- Per-agent detail — trigger, backend, prompt location by file:line, tool list,
  output path — is in [`AGENTS.md`](AGENTS.md), which lists ten agents.

### 2.3 Is any Anthropic code still present? How does model switching work?

**No Anthropic code.** Removed 2026-09-02 by explicit decision ("five providers
with four key fields and non-obvious precedence is creating a lot of confusion"):
the `@anthropic-ai/sdk` dependency was dropped, `anthropic-native.js` deleted, and
Groq/OmniRoute/Ollama went with it. `app/claude-agent.js` **keeps its filename but
talks to no API** — it holds only the persona text (`EVAL_RULES`, `FUNDED_RULES`,
`SHARED_RULES`, `buildSystemPrompt()`) and the tool schemas, imported by two call
sites so there is exactly one copy.

**Routing** is `app/provider-chain.js`, evaluated per request, fail-open:

```
deepseek-v4-flash-vision-exp   (primary)
  -> deepseek-v4-flash         (same vendor, plainer model — step 1)
    -> gemini-3.5-flash        (break-glass, different vendor)
```

- A **kill switch** exists for the primary: `disableDeepSeek` in the config file
  drops DeepSeek and lets Gemini carry the app. That is a deliberate, manual act,
  not a toggle.
- **Any answer that is not from the primary model is alarmed in the UI** — an
  amber `FALLBACK` badge plus a one-per-target chat notice — because a different
  vendor answering as "Jessi" on the path that can emit a trade ticket must never
  be silent.
- **Two registration arrays must agree** (`KNOWN_PROVIDERS` in
  `provider-chain.js`, `VALID_PROVIDERS` in `groq-agent.js`). A provider in only
  one is skipped **silently**, so a paid key can serve zero requests while the app
  looks healthy. A test cross-checks the two arrays.
- **DeepSeek requests must send `thinking: {type:'disabled'}`** alongside a
  `max_tokens` floor of 8192. V4 streams reasoning out of the same token budget;
  at 4096 a heavy prompt returns **zero content on a 200 OK**, which the transport
  reads as a dead model and fails over. This happened live (the PO3 debate agent
  silently swapped vendors) and is pinned by a test.

### 2.4 The book knowledge base — 5 books, not 30-40

**Correction to the questionnaire:** the corpus is **five** books, not 30-40.
(`app/books-index.js` names them: *Stock Market Wizards*, *Trading in the Zone*,
*Intraday Trading Techniques*, *Prop Trading Secrets*, *TradeApp's Guide to
Proprietary Trading*.)

How it is stored, indexed and searched:

- **Stored:** plain `.txt`, extracted once from PDFs, in `app/data/books/`
  (about 1.3 MB total). **Not tracked in git** — the text is copyrighted material
  extracted from books the owner bought, so it stays local. A new install has no
  book search until those files are supplied.
- **Indexed:** on first search, each book is split into 220-word chunks with a
  40-word overlap (so a passage straddling a boundary is not lost), giving about
  1,300 chunks held in memory for the process lifetime. Word-stream chunking means
  page breaks in the PDF extraction cannot affect chunk boundaries.
- **Searched:** chunked **keyword scoring** — word overlap plus a phrase bonus,
  with a stopword list. Exposed to the agents as the `search_books` tool.
- **Deliberately no embeddings / vector DB / network call.** At this corpus size a
  vector index buys nothing and costs a dependency, offline capability and
  reproducibility. The same "zero new dependencies, fully offline" rule governs the
  journal's canvas charts.

---

## 3. TradingView & market data

### 3.1 How it connects to TradingView Desktop

**Not** a TradingView API, not a WebSocket feed, not OCR or screen-scraping of
pixels. It drives the **running Electron desktop app** over the **Chrome DevTools
Protocol** on `127.0.0.1:9222`, using `chrome-remote-interface`:

- Reads are `Runtime.evaluate` calls against the chart's **own JS runtime** (its
  widget/API objects) for series data, studies, drawings, Pine-drawn lines,
  labels, tables and boxes.
- UI state — the broker panel's positions/orders/account tables, the order
  ticket, the DOM (depth) panel — is read from the **DOM** the app itself
  rendered.
- Actions (switch symbol/timeframe, draw, set an alert, place an order) are
  synthesised clicks and inputs in that same UI, exactly like a human clicking.
- One CDP connection is a single resource, so all access is serialised by
  `withChartLock` / `withBrokerLock` (FIFO plus a bounded priority lane) —
  monitors cannot race each other over it.

This is why setup has one hard rule: **TradingView must be launched with
`--remote-debugging-port=9222`**. Started from the Start menu it exposes no debug
port and the bridge can never attach.

### 3.2 Sources for price, DOM (depth-of-market), and the news calendar

| Data | Source | Reality check |
|---|---|---|
| Price / OHLCV | The chart's own series — whatever symbol and timeframe the user has open (`data_get_ohlcv`, `chart_get_state`, `data_get_study_values`) | No market-data vendor, no subscription; resolution is whatever the user's TradingView plan allows |
| Volume | Same chart bars | — |
| Indicator values | The studies *on the chart*, read from the data window | The app does not recompute what the user's Pine already computed |
| Pine-drawn levels | `line.new` / `label.new` / `table.new` / `box.new` objects read out of the runtime | The app can consume the user's own Pine output as input |
| **DOM / depth of market** | `depth_get` reads TradingView's **DOM panel** in the app; it fails with an explicit hint if that panel is not open | Thin, panel-dependent, and **not** a primary input to any guard |
| **News / economic calendar** | **ForexFactory** weekly JSON export (`nfs.faireconomy.media/ff_calendar_thisweek.json`) — the unofficial feed most retail bots use | No official API. Provider rate-limits to roughly 2 requests / 5 min, so the feed is cached 30 min and fetched only at start and about 10 min before the NY session; a rate-limited HTML response falls back to the last good cache. Used for 15-minute no-trade blackouts before/after high-impact events |
| Positions / fills / account balance | The **broker panel inside TradingView** | Panel-dependent; see 1.6 items 1-3 |
| Intraday history beyond what TradingView serves | The app's own **bar recorder** (`bar-recorder.js` -> `DATA/bars/`) | Recorded only while the app runs |

There is **no** direct broker API, no exchange feed, no vendor key, and no data
purchase anywhere in the system.

### 3.3 What causes the latency, and has it been measured?

Partly measured, and honestly: **there is no end-to-end latency budget in the
code.** What is known:

- **Known and measured:** lock contention. Because every read serialises over one
  CDP connection, measured lock depth reached 7, turning a nominal 5s position
  watch into an effective **20-30s** (`priority-lock.js`). A high-priority lane
  now protects the position read, bounded by an anti-starvation rule.
- **Known by construction:** nominal cadences — 5s positions read, 5s guard-status
  heartbeat, 10s broker account poll, 60s panel watchdog / PO3 / HTF cache, 30s
  CDP heartbeat, 15m shadow resolver, 1h week freeze, 3 days health protocol.
- **Known by construction:** TradingView cold start (20-60s) dominates startup,
  which is why the launcher waits for the port rather than for a fixed sleep.
- **Not measured:** per-interaction round-trip time from click -> CDP -> DOM ->
  answer, and its distribution under load. This is the measurement any latency
  work (including item 2 in 1.6) should start with. Two counters already exist to
  build on: the lock wait/depth tracker and `tv-broker-feed.js`'s per-poll state.

### 3.4 What happens when the TradingView connection drops

There are **two** independent health signals, and conflating them caused real
false-green incidents:

- `ready` — the bridge's own child process is up and handshaken.
- `tvConnected` — a **30s heartbeat** (`tv_health_check`) proving the CDP socket
  actually answers. Separate from `ready` by design.

Recovery layers, in order:

| Layer | What it does |
|---|---|
| Bridge child auto-restart | If the MCP child dies, it is restarted with exponential backoff (capped 30s) |
| Panel repair watchdog | Every 60s: if the broker panel is shut, reopen it; force-render the tables; escalate past a ceiling; report `panel-repaired` |
| Feed integrity protocol (Protocol 2) | 7 checks over the live feed with auto-repair and an evidence report; runs 45s after boot and on a schedule |
| Position-read arbiter (G28) | Decides "genuinely flat" vs "table not painting" from evidence outside the panel (a working TP/SL order cannot exist without a position; the signed net of today's filled orders) |
| Guard liveness | `positionReadLiveness()` — green requires a **recent successful read**, never a config flag. Three acting guards share one liveness truth |
| Process watchdog (optional, separate process) | Polls `http://localhost:7433/` every 45s; on failure shows a Windows dialog (`msg.exe`), logs, and relaunches `launch.bat` once with a 5-minute cooldown. Started by `app/watchdog.bat`, deliberately not part of the main launch path |

**There is no single global "kill switch".** Be precise about this, because the
question invites an assumption:

| Lever | Kills | Mechanism |
|---|---|---|
| `TV_ALLOW_LIVE_ORDERS=1` absent | Order placement **entirely** | `tradingview-mcp` does not register the order tool at all (see 4.2) |
| Per-guard `enabled: false` in `rules.json` | That guard | Disarms oversize guard, drawdown guard, auto-protection, autonomy, individual playbooks |
| `disableDeepSeek` in the config | The primary AI vendor | Gemini carries, visibly flagged |
| `scripts\stop-payoutpartner-server.ps1` | The process | Frees the port, clean shutdown |
| Close TradingView | Everything chart-related | Guards degrade to "unknown", never to "green" (see 8.3) |

The absence of a one-button "flatten and halt" is a **gap**, not a design
assertion. Any beta should decide whether it needs one.

---

## 4. Broker integrations & trade execution

### 4.1 Which brokers, which APIs or SDKs

**No broker is integrated by API.** There is no broker key, no OAuth token, no
SDK, nothing to authorize. The app is broker-agnostic *because* it is broker-blind:
it reads and clicks **whatever broker panel is connected inside TradingView**.
The live account during development was Tradovate, which is why the DOM selectors
say `TRADOVATE.positions-table` — that string is a panel name, not an integration.

What exists and what it is:

| Path | Status |
|---|---|
| **TradingView broker panel** (DOM read) — positions, orders, account summary, fills | **The live path.** `tv-broker-feed.js` folds the panel into trades by balance-delta-at-flat |
| **TradingView order ticket** (DOM click) — market order, optional stop/target | **The live execution path**, gated (4.2) and fails closed |
| `tradovate.js` — Tradovate REST client | **Legacy.** Required at boot (`server.js:47`) for a separate account-snapshot feed; superseded as the source of P&L and not the execution path |
| Tradovate/other firm APIs for execution | Not built and not planned; driving the panel is the design choice |

### 4.2 How is order execution "disabled"? — code present, capability removed from the process

This is the question to answer with the most care, because the easy answer would
be misleading. **The execution code is present and functional.** It is not deleted
and it is not merely hidden in the UI. What makes it unreachable is a chain of
independent gates, the first of which removes the *capability* rather than the
*button*:

1. **Environment gate (the real one).** `tradingview-mcp` registers
   `trading_place_market_order` **only when `TV_ALLOW_LIVE_ORDERS=1`** is set, and
   the only thing that sets it is `START PAYOUTPARTNER (LIVE ORDERS).bat`. Under the
   plain `START PAYOUTPARTNER.bat`, the tool **does not exist in the MCP process at
   all** — a call to it fails as an unknown tool. Every guard therefore runs in
   *detect-and-alarm* mode and the app cannot place or close anything. The guard
   announces which mode it is in at boot, so this is never discovered mid-breach.
2. **One refusal primitive.** All order decisions route through
   `orderGateway.decideOrder()`; `checkTradeAllowed` rejections are **final and
   have no override path**.
3. **Two mechanisms, one decision.** Exactly two code paths can place an order —
   the gateway proper and `handleTradeConfirm`'s bracket path (which carries a
   stop/target the gateway's intent shape cannot model). Both take their *decision*
   from the same primitive, so they cannot drift into disagreeing about what is
   allowed.
4. **No unattended placement, by construction.** `CONTROL` (unattended execution)
   was removed on 2026-10-01 and is gone from `EXECUTING_MODES`, so **no
   configuration can let the app place an order without a human click.** The only
   autonomy rung is `ASSIST`.
5. **Double-submit guard.** Request-id dedup happens synchronously before any
   `await`, so two near-simultaneous confirmations cannot both pass. The order
   call itself is written to a durable log *before* the response is attempted, so
   a dropped socket after a real fill still leaves a record.
6. **The ticket path fails closed.** If a requested stop/target cannot be set on
   the ticket with confidence, the whole order is refused (nothing submitted)
   rather than placing a naked position. The submit button's own label is verified
   to reflect side/quantity/symbol before it is clicked.

**What an evaluator should take from this:** the safety design is layered and
auditable (`app/test/oversize-wiring.test.js` and `cycle-coach-wiring.test.js`
assert the gate structure statically), but the *distribution* question — "should a
beta build ship with the execution code at all?" — is a product decision that has
not been made. Shipping the plain launcher only, or compiling the order tool out
of a beta build, are both cheap; nobody has chosen yet.

---

## 5. Data security & privacy

### 5.1 Where keys and credentials live

| Secret | Where | Protection |
|---|---|---|
| DeepSeek / Gemini / OpenRouter / TypeSafe API keys | `%USERPROFILE%\.trading-copilot-config.json` — **plaintext JSON**, outside the repo | None beyond the OS user-profile ACL: **no keychain, no encryption at rest, no secret redaction in logs** |
| Telegram bot token | Same file | Same |
| TradingView account email/password/app-id/cid (for launching the desktop app) | Same file | Same — this is a real trading-platform credential |
| Broker credentials | **Not stored at all** — the broker session lives inside TradingView | Out of scope of the app |

A clone or `git archive` never contains this file, and `.gitignore` excludes
`DATA/`, `sessions/`, `Prop Trading/`, `.dsh-filess/`, `DSH build/` so a bare
`git add -A` cannot publish trading history. **That guard is load-bearing and has
already been needed:** on 2026-09-29 a restore-point folder created *after* the
privacy pass was found to contain a copy of the config file with four live API
keys and the TradingView password — it would have been published by `git add -A`
and is now explicitly ignored. A secret scan of the repo history is a reasonable
ask; it has not been run with a dedicated tool.

**This is the single weakest area of the system and the first thing a review
should address:** OS keychain (`wincred`/DPAPI), redaction in logs, and an `.env`
boundary. None of it is hard; none of it is done.

### 5.2 Do AI requests go direct from the user's machine or through a backend?

**Direct, from the user's machine. There is no backend.** The local Node process
POSTs straight to the provider's HTTPS endpoint (`api.deepseek.com`, or Gemini's
API as fallback) with the user's own key. No proxy, no gateway, no telemetry, no
analytics, no crash reporting, no update check.

### 5.3 What is stored, where, and is it encrypted?

All local flat files, **none encrypted**, no database:

| Data | Path | Format |
|---|---|---|
| Trade history, P&L ledgers, account DB, pattern memory, chat archive, protocols, signals, bars, journals | `DATA/` (17 subdirectories) | JSON, JSONL (append-only), CSV |
| Session notes, `Now.md` live projection, weekly reviews | `sessions/` | Markdown |
| Discipline rules, profile | `app/rules.json`, `app/profile.json` | JSON |
| Secrets, mode, account selection | `%USERPROFILE%\.trading-copilot-config.json` | JSON |
| Per-call token usage | `DATA/token-usage.jsonl` | JSONL |
| Console log mirrored to disk | `app/logs/` | text |

Growth is controlled per store rather than globally: append-only ledgers are kept
whole by design (a corrupt derived ledger is recoverable; a truncated record is
not), while rewritten projection files are regenerated instead of appended.

### 5.4 Does any user data leave the machine?

**Yes — and this is the most important privacy fact in this document.** Both
legitimate egress paths carry real financial data:

1. **AI provider (required for the app to be useful).** Each agent call sends a
   context object that can include: account balances, open positions, order and
   fill history, day P&L, the chart snapshot, journal notes and prior chat turns.
   In other words **the user's full trading record is sent to a third-party model
   vendor** as prompt text. There is no field-level redaction layer.
2. **Telegram (optional, token-gated).** Verdict text plus a chart screenshot is
   posted to a Telegram chat when configured.
3. **ForexFactory (fetch only).** A one-way GET of a public weekly calendar JSON;
   no user data is sent.

Nothing else leaves the machine. No cloud sync, no telemetry, no licence check
(there is no licence system).

---

## 6. Token management & cost control

**Measurement exists; enforcement does not.**

| Layer | What it does |
|---|---|
| `max_tokens` budgets | Per-request ceiling (4096 general; **8192 floor forced for DeepSeek**, because V4 streams reasoning from the same budget and returns empty content at 4096) |
| `call-logger.js` | Appends one line per **real** API call to `DATA/token-usage.jsonl` |
| `token-usage-report.js` | Reads that log and reports real calls per session and per day, grouped by 45-minute idle gaps |
| `token-audit.js` | Static audit of the cost of the system prompts and tool schemas (the fixed per-call overhead); uses the real tokenizer when a key is set, otherwise a labelled `chars/4` estimate |
| Context discipline | Renderer context is capped by turn count; heavy CSV context is capped by character count; several agents (debate lanes, judge, post-session analyst) **pre-fetch context instead of looping tools**, which is the biggest per-turn saving |
| Voice path | Tool list deliberately reduced to 3 read tools to fit a free-tier TPM budget (a real constraint that shaped the design) |
| `supercompress.js` | Compression helper for large data blobs |

**What does not exist:** per-user limits (there is one user), per-session budget
caps, spend alerts, or a hard stop when a budget is hit. Cost is bounded
*structurally* — by turn caps, tool allowlists, and pre-fetched context — not by an
enforced monetary ceiling. For a multi-user beta this would need to become real:
per-tenant metering, quotas, and a kill threshold.

---

## 7. Deployment, licensing & updates

### 7.1 Packaging and distribution

**Unbuilt.** Today's distribution is literally `git clone` + Node + `.bat`
launchers. Specifically:

- **Windows only, by construction.** Three concrete blockers, each small but real:
  the launchers are `.bat` + PowerShell; the TradingView locator uses
  `Get-AppxPackage`; offline text-to-speech falls back to Windows SAPI.
- **No installer, no code signing, no auto-update, no crash reporting.**
- **An Electron shell exists but is a stub.** `app/main.js` + `preload.js` use the
  Electron API and there is a legacy window-persistence feature in them, but
  `electron` is **not** a dependency and the shell is not on the launch path. It is
  a starting point for a packaged app, not a packaged app.
- **A beta needs:** packaging (Electron/Tauri or a Node-runtime bundler), an
  installer, a signed build, an update channel, and a decision on macOS — which
  means replacing all three Windows-only pieces above.

### 7.2 Login, subscription validation, access expiry, backend

**None of it exists.** No accounts, no auth, no licence keys, no entitlement
service, no server-side component. The server binds **`127.0.0.1`** — deliberately
not reachable from the network — which is also why there is no authentication
surface to attack: there is no remote surface at all.

Consequence for a beta: "login / subscription / expiry" is not a small addition on
top of this system, it is a new component plus a decision about what the local app
tells a server. The alternative — a locally licensed binary with offline expiry —
needs no backend at all and is probably the smaller move.

### 7.3 How updates would be delivered

Not built. Today: `git pull`, restart via the launcher. There is no version check,
no update prompt, and no migration code for on-disk data format changes (the data
stores are read defensively — bad rows are skipped rather than crashing — but a
schema change is a manual operation).

### 7.4 Licensing status

The repository has **no `LICENSE` file** today. Before any distribution — beta,
evaluation, or shared source — that has to be fixed explicitly: absent a licence
it is legally "all rights reserved", which is the wrong answer both for an
evaluator reading the code and for any future contributor.

---

## 8. Testing & stability

### 8.1 Automated tests, measured 2026-10-26

```
cd app && npm test        # node --test, no external framework
tests 3512 / pass 3510 / fail 0    (2 `todo` = documented defect, 1.6 item 8)
                       224 test files
```

```
cd tradingview-mcp
npm run test:unit         # Pine analyzer + CLI + panel tools; no live TradingView needed
npm run test:e2e          # requires a live TradingView Desktop with CDP on :9222
npm test                  # e2e + unit
```

Three properties of this suite are worth pointing out because they are unusual:

1. **`app/test/docs-truth.test.js` asserts the documentation against the tree.** It
   checks the figures in `CLAUDE.md` and `ARCHITECTURE.md` within a tolerance,
   resolves every backticked path those documents name, and fails if any root `.md`
   is unclassified in `DOCS_INDEX.md`. Docs cannot silently rot here; they break
   the build. (This file is not yet one of the asserted documents — see Appendix C.)
2. **Safety wiring is asserted statically**, not just behaviourally — tests fail if
   `trading_place_market_order` gains a call site outside the single allowed path,
   or if the confirm gate grows an override.
3. **Known defects stay visible** as `todo`-marked cases rather than being deleted
   or quietly skipped, so the count of "things we know are wrong" is a number.

### 8.2 Logs and debugging records

| Surface | Path | Notes |
|---|---|---|
| Console, mirrored to disk | `app/logs/server-YYYY-MM-DD.log` (`crash-logger.js`; IST-dated, pruned after 14 days) | Survives a crash; the order result is written here before the socket reply |
| Chat archive | `DATA/chat_archive/<day>.jsonl` | Every message, verdict, alert, guardrail alarm and trade ticket that appeared in the chat pane; append-only, never trimmed, revisions kept |
| Protocol evidence | `DATA/protocols/*.jsonl` | Each guard/protocol action with its evidence |
| Signal chain | `DATA/signals/` | signal -> outcome -> verdict -> drift edge (the strongest closed measurement loop in the app) |
| Token usage | `DATA/token-usage.jsonl` | One line per real AI call |
| Broker feed state | `DATA/tv_broker_feed_state.json` | Current fold state (diagnostic) |

Every protocol/health check reports a verdict that is `pass` / `fail` /
**`unknown`** — and `unknown` is never folded into `pass`. That convention is what
makes the logs usable as evidence.

### 8.3 What testing does **not** cover

- **No CI.** Nothing runs the suite but a human on this machine.
- **No end-to-end test against a live broker account.** The order path is asserted
  structurally and unit-tested; its real-world failure modes are recorded in
  `TODOS.md` as live-verified vs not.
- **No latency/load test.** See 3.3 — there is no latency budget to test against.
- **No prompt-regression eval suite.** Prompt changes are smoke-tested by hand
  (`CLAUDE.md` step 3). For a beta this is the most important missing test class:
  the agents are the product, and their behaviour is currently unpinned.
- **No macOS/Linux test path** because there is no macOS/Linux support.

### 8.4 Stability design

- `uncaughtException` / `unhandledRejection` handlers at the top of `server.js`
  log and **deliberately keep the process alive** — this process runs the
  monitors, the guards and the bridges for a live session, so a new code path must
  not be the one that finally kills it.
- Guards degrade to **`unknown`, never to green**: a lost connection produces
  "I cannot see", which is distinct from "you are fine". This is the single most
  important stability property, and it was learned by breaking it (2026-09-30).
- A 45s-reconnect bug report should be treated as **unverified** until measured
  (1.6 item 2).

---

## 9. What is deliberately not in the repo, and why

| Excluded | Reason |
|---|---|
| `DATA/`, `sessions/` | Real trade history, P&L, chat transcripts, account snapshots |
| `Prop Trading/` | The personal trading rulebook and life record — carries the trader's name, email, city, broker account IDs, a dashboard key and a full per-session P&L log. **Never on the remote** (verified: no such tree in `origin/main`) |
| `%USERPROFILE%\.trading-copilot-config.json` | Live API keys, Telegram token, TradingView credentials |
| `.dsh-filess/`, `DSH build/`, `.dsh-plugins/` | AI-agent tool session data (screenshots, plugin files), not project source |
| `app/data/books/*.txt` | Copyrighted book text extracted from PDFs the owner bought |
| `career/` and other personal documents | Not project source |

The rule that keeps this safe: **never snapshot with `git add -A`** — use
`git archive <commit>` (1.1). Two separate incidents in this repo's history
involved personal or secret files nearly being published by a bare `add -A`; the
ignore list is the fix and it is load-bearing.

---

## 10. Handover package for an evaluator — what to send

**Send as-is (no redaction needed):**

1. This file (`PROJECT_BRIEF.md`).
2. A clean tree at a named commit — `git archive --format=zip -o co-pilot-<sha>.zip <sha>` — or repo access, whichever the NDA/agreement prefers.
3. `INSTALL.md`, `ARCHITECTURE.md`, `AGENTS.md`, `TODOS.md`, `DOCS_INDEX.md`,
   `RISK_PROTOCOL.md`, `TRUST-PROTOCOL.md`.
4. A note that the reproduction commands are `cd app && npm test` and
   `cd tradingview-mcp && npm run test:unit`.
5. A recorded walkthrough of one live session (screen capture), including one
   deliberate TradingView disconnect so the degradation path is visible.

**Send under NDA only:**

6. Redacted extracts of the Claude/DeepSeek architecture and TradingView
   integration conversations (1.3).
7. A redacted trade-history extract, if the assessment needs real sequences.

**Never send:** the config file, `DATA/`, `sessions/`, `Prop Trading/`, the book
corpus, or a `git add -A` snapshot of the working machine.

---

## Appendix A — the incoming questionnaire (verbatim, received 2026-10-26)

> Hi Anoop,
>
> Greetings for the day!
>
> Thank you for taking the time to walk us through your trading application and discuss its architecture, current capabilities, and future plans. It was great understanding your vision for the product and the technical challenges involved.
>
> To help our team get started, please review the following checklist and share the available project materials and details.
>
> **1. Project Access & Documentation**
> 1. Source code: Repository access or a ZIP of the complete project, with the latest working version identified.
> 2. Setup instructions: Steps to run the application locally, including OS, Python/Node versions, dependencies, and configuration files.
> 3. Development chat logs: Claude and DeepSeek conversations, particularly those covering architecture, agents, and the TradingView integration.
> 4. Architecture overview: A rough diagram or written explanation of the components and how data flows between them.
> 5. Feature status: A list of features marked as Working, Partly Working, or Planned.
> 6. Known issues: Existing bugs and performance concerns, including the approximately 45-second delay when reverting closed trades.
>
> **2. Architecture & AI Agents**
> 1. Which languages, frameworks, and libraries are used for the backend, UI, and desktop application?
> 2. How are the three sub-agents and judge agent implemented? Are you using a framework or a custom approach, and how do the agents exchange information?
> 3. Is any Anthropic API code still present, or has everything moved to DeepSeek and Gemini? How does model switching work?
> 4. How is the knowledge base of 30-40 books stored, indexed, and searched?
>
> **3. TradingView & Market Data**
> 1. How does the application connect to TradingView Desktop (e.g., WebSocket, scraping, or DOM interaction)?
> 2. What are the sources for DOM data, prices, and the news calendar?
> 3. What causes the observed latency, and has it been measured or investigated?
> 4. What happens when the TradingView connection drops? How do the self-healing mechanisms and kill switch work?
>
> **4. Broker Integrations & Trade Execution**
> 1. Which brokers are integrated, and which APIs or SDKs are used?
> 2. How is order execution disabled? Has the functionality been removed from the code or only hidden in the UI?
>
> **5. Data Security & Privacy**
> 1. Where are API keys and broker credentials stored (e.g., environment files, OS keychain, or user input)?
> 2. Do AI requests go directly from the user's machine or through a backend server?
> 3. What data is stored, where is it stored (local files, SQLite, or cloud), and is it encrypted?
> 4. Does any user data leave the user's machine?
>
> **6. Token Management & Cost Control**
> 1. How is token usage managed? Are there limits per user or per session?
>
> **7. Deployment, Licensing & Updates**
> 1. How will the desktop application be packaged and distributed (e.g., Electron or PyInstaller), and will it support Windows and macOS?
> 2. How will login, subscription validation, and access expiry be handled? Is a backend server planned?
> 3. How will application updates be delivered to users?
>
> **8. Testing & Stability**
> 1. Are any automated tests, application logs, or debugging records available for review?
>
> As a next step, I will also share the NDA for your review and signature. Once the NDA is in place and we receive the required access and materials, our team can begin the assessment and subsequently align with you on the scope, timelines, and commercials, keeping your current stage as a solopreneur in mind.
>
> Thank you again for the discussion. We look forward to working with you on evaluating the application and identifying the most practical path toward a stable beta launch.

**Three premises in that list the code does not support** — worth correcting
before the assessment, so the team is not solving the wrong problem:

| Premise | Reality | Where |
|---|---|---|
| "the three sub-agents and judge" | **Ten** agent surfaces. The debate is 3 lanes + Judge + Refuter, and there are five other standalone agents (main chat, accountability coach, voice, scalper, post-session analyst) plus typed "Jev" batteries | [`AGENTS.md`](AGENTS.md) |
| "knowledge base of 30-40 books" | **Five** books, keyword-scored, no embeddings | 2.4 |
| "approximately 45-second delay when reverting closed trades" | A real reported symptom with **no internal measurement or ticket**; candidate mechanisms and the experiment that would settle it are in 1.6 item 2 | 1.6 |

---

## Appendix B — open questions this file cannot answer yet

These are the agenda items for the assessment, in the order they would change
decisions. Each is written so it can be closed by an experiment, not an opinion.

1. **What is the real close-to-reflected latency, and what is its distribution?**
   Instrument click -> poll -> fold; then decide whether the fold or the lock is
   responsible. (1.6 item 2, 3.3)
2. **Does the beta ship with execution capability at all?** Compile-out vs
   launcher gate vs full feature. Cheap now, expensive after a support burden
   exists. (4.2)
3. **Key storage: keychain/DPAPI plus log redaction.** The weakest area, and the
   one most likely to be raised by any customer or reviewer. (5.1)
4. **Packaging target.** Electron vs Tauri vs bundled Node; and whether macOS is in
   scope, which decides whether the TradingView locator and TTS layers must be
   rewritten. (7.1)
5. **Licensing model.** Offline licence file vs backend entitlement — and whether
   a backend is acceptable at all given the current local-first privacy posture.
   (7.2)
6. **A prompt-regression eval suite.** The agents are the product; their behaviour
   is currently unpinned. A fixed set of test conversations with
   expected-behaviour assertions is the smallest useful version. (8.3)
7. **A latency/stability budget with alarms**, plus filling the `ALL_MONITORS`
   gap so a dead monitor is reported rather than silent. (1.6 items 4-5)
8. **Does the app need a global "flatten and halt" control?** A risk decision, not
   an engineering one. (3.4)

---

## Appendix C — keeping this file true

- Measured figures carry a date. Re-measure with the commands in 1.1 and 8.1
  rather than editing the number to match a memory.
- When a feature's status changes, change its row in 1.5 — and if it moved from
  Planned to Working, say what evidence moved it.
- `DOCS_INDEX.md` classifies this file. If you move or rename it, update the index
  or `app/test/docs-truth.test.js` fails.
- **Not yet asserted:** adding `PROJECT_BRIEF.md` to `DOC_FILES` (and its figures
  to `ARCH_FIGURES`) in `app/test/docs-truth.test.js` would put this document under
  the same anti-rot assertion as `CLAUDE.md` and `ARCHITECTURE.md`. That is the
  right next step for this file; it was left out of the first pass so that
  creating the document did not also change the test surface in the same commit.

---

*Written 2026-10-26 against commit `e143ac92` on branch `live-feed-loop` (the commit that added this document changes no code). Answered
for the evaluation request reproduced in Appendix A; keep it current rather than
answering the same questions twice.*
# INSTALL.md — getting PayoutPartner running on a new machine

This is the complete setup path for someone who has never run this app before.
It is written to be followed **either by a person or by an AI assistant helping
that person** (Claude Code, Cursor, ChatGPT with file access). If you are an AI
assistant, read [For an AI assistant helping with setup](#for-an-ai-assistant-helping-with-setup)
at the bottom first — it says what to verify and what not to touch.

> **This is a personal trading tool, not a product.** It can place real orders on
> a live account. Nothing here is financial advice. Set your own limits in the
> setup wizard before you trade, and read `RISK_PROTOCOL.md` and `TODOS.md`
> (which lists what is live-verified vs. not) before trusting any automation
> with real size.

---

## The one thing that explains most setup failures

The app does **not** use a TradingView API, account link, or data subscription.
It drives the **TradingView Desktop app you already have installed**, over the
Chrome DevTools Protocol (CDP) on `127.0.0.1:9222`.

That only works if TradingView was started with a debug flag:

```
--remote-debugging-port=9222
```

**If you open TradingView from the Start menu, taskbar, or desktop icon, the
debug port is off and the app can never connect to your chart** — no matter how
long it waits or how many times you restart the server.

You do not need to pass that flag yourself. `START PAYOUTPARTNER.bat` does it for
you: it finds your TradingView install, closes it if it is running without the
flag, and relaunches it correctly. **Always start your trading day from that
launcher.** That is the whole rule.

---

## Requirements

| Requirement | Notes |
|---|---|
| **Windows 10 or 11** | Hard requirement. The launchers are `.bat` + PowerShell and the TradingView locator uses `Get-AppxPackage`. There is no macOS or Linux path. |
| **TradingView Desktop** | The desktop app specifically, not the website. Either the Microsoft Store build or a standalone install — the launcher finds both. |
| **Node.js 20 or newer** | `node --version` to check. Download from nodejs.org. |
| **Git** | To clone the repo. |
| **A DeepSeek API key** | From platform.deepseek.com. Without an AI key there is no coaching, verdicts, or chat — the chart monitors still run, but the app is largely inert. |
| **A broker connected inside TradingView** | Only if you want live P&L and order placement. The app reads your broker's own panel inside TradingView; it does not connect to your broker directly. |

---

## Step 1 — Clone the repo

Put it anywhere. The launcher resolves its own folder, so no particular drive or
path is required.

```bash
git clone <your-repo-url> Trading-CoPilot
cd Trading-CoPilot
```

**Verify:** `dir` (or `ls`) shows `app`, `tradingview-mcp`, and
`START PAYOUTPARTNER.bat`.

---

## Step 2 — Install dependencies (two places, not one)

There are **two** Node projects here and both need installing. Installing only
`app/` is a common mistake — the app starts fine, but every chart feature is
dead, because `app/mcp-bridge.js` spawns `tradingview-mcp` as a separate child
process rather than importing it as a dependency.

```bash
cd app
npm install
cd ../tradingview-mcp
npm install
cd ..
```

**Verify:** both `app/node_modules` and `tradingview-mcp/node_modules` exist.

---

## Step 3 — Add your API key

The app reads its config from your home directory, **outside the repo**, so keys
are never committed:

```
C:\Users\<you>\.trading-copilot-config.json
```

Copy the example and edit it:

```bash
copy app\.mnq-copilot-config.example.json %USERPROFILE%\.trading-copilot-config.json
```

Then open that file and replace `REPLACE_WITH_YOUR_DEEPSEEK_KEY` with your real
key. The minimum working config is:

```json
{
  "deepseekApiKey": "sk-your-real-key-here"
}
```

> Note the filename mismatch: the example file is named `.mnq-copilot-config.example.json`
> for historical reasons, but the file the app actually reads is
> `.trading-copilot-config.json`. Copy it to that name or the app will not see it.

You can also paste the key into the app's settings UI later instead of editing
the file by hand — the server writes it to the same place.

**Optional keys**, both documented in the example file:
- `geminiApiKey` — break-glass backup, used only if DeepSeek is missing or
  kill-switched. Replies that come from it are visibly flagged in the UI.
- `openRouterApiKey` — only for the TypeSafe shadow layer, off without it.

**Verify:** the file exists at `%USERPROFILE%\.trading-copilot-config.json` and
is valid JSON.

---

## Step 4 — Run the setup wizard (do not skip this)

```
SETUP.bat
```

Or `node setup/server.js`, then open `http://127.0.0.1:7434/`.

**This step matters more than it looks.** Until you run it, `app/rules.json`
still contains **the previous owner's trading limits** — their account size,
their daily loss cap, their position size cap. Those limits are what the app
enforces. Trading against someone else's risk settings is the single worst way
to start.

The wizard will:
1. Check your machine — Node version, app files, TradingView install, CDP port
2. Collect your profile — name, instruments, firm, account size, timezone
3. Collect your firm's limits — daily loss limit, drawdown threshold, profit target
4. Collect your risk rules — trade caps, cooldowns, size caps, max loss per trade
5. Collect your session windows — when you are allowed to trade at all
6. Write `app/rules.json` and `app/profile.json`, backing up whatever was there

It patches `rules.json` rather than replacing it, keeps a timestamped backup in
`setup/backups/`, and is safe to re-run whenever your limits change.

**Verify:** `app/profile.json` now exists, and the numbers in `app/rules.json`
are yours.

---

## Step 5 — Start it

```
START PAYOUTPARTNER.bat
```

What it does, in order:
1. Finds TradingView and relaunches it with `--remote-debugging-port=9222`
   (reusing it if the debug port is already answering, so a working chart is not
   killed)
2. Waits for the debug port to respond — a cold start genuinely takes 20–60s
3. Frees port 7433 and starts the server
4. Opens `http://localhost:7433`

**Verify:** the page loads, and the TradingView status indicator clears from red
within a minute or so. In the server console window, look for the line starting
`[oversize] guard ARMED` — it tells you whether the guard can actually act.

### The two launchers are not the same

| Launcher | What the oversize guard can do |
|---|---|
| `START PAYOUTPARTNER.bat` | **Warn only.** It alarms but cannot close a position. |
| `START PAYOUTPARTNER (LIVE ORDERS).bat` | **Act.** It can close contracts, and trade tickets can execute. |

Which icon you double-click is the only thing that decides this. Start with the
plain one until you trust the setup.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| TradingView indicator stays red | TradingView was opened without the debug flag | Close TradingView completely, then run `START PAYOUTPARTNER.bat` again. Never launch TradingView from the taskbar. |
| `TradingView.exe could not be found` | Not installed, or an unusual install location | Install TradingView Desktop. The launcher checks the Store package registration, `LOCALAPPDATA`, `Program Files`, and any running process. |
| Chart features dead, but the app loads | `npm install` was only run in `app/` | Run it in `tradingview-mcp/` too (Step 2). |
| Chat does nothing / no AI replies | No API key, or the config is at the wrong filename | Confirm `%USERPROFILE%\.trading-copilot-config.json` exists (not `.mnq-copilot-config.json`) and contains a valid `deepseekApiKey`. |
| Port 7433 already in use | A previous server is still running | The launcher frees it automatically; if not, run `scripts\stop-payoutpartner-server.ps1`. |
| Limits look wrong / not yours | Setup wizard never ran | Run `SETUP.bat` (Step 4). |
| Readiness probe hangs for minutes | Using `localhost` instead of `127.0.0.1` | Already fixed in the shipped scripts. `localhost` can resolve to IPv6 `::1` first, and TradingView's debug port is IPv4-only. If you write your own probe, use `127.0.0.1`. |

---

## What is not supported

- **macOS and Linux.** Windows only, by construction.
- **Running the server on one machine and TradingView on another.** The bridge
  targets `127.0.0.1:9222`. Nothing supports a remote CDP host; it would need a
  tunnel plus code changes.
- **Multiple users or multiple installs sharing data.** State is flat files
  under `DATA/` and `sessions/`, owned by one install.

---

## Where your data goes

Nothing is in the repo, and nothing is sent anywhere except to your AI provider.

| What | Where |
|---|---|
| Trading data, patterns, chat archive | `DATA/` in the project folder |
| Session notes | `sessions/` in the project folder |
| API keys, mode, account selection | `%USERPROFILE%\.trading-copilot-config.json` |
| Your rules and profile | `app/rules.json`, `app/profile.json` |

If `DATA/` cannot be created or written, the app silently falls back to
`app/data/` and logs the reason at startup. If your data seems to be missing,
check there.

---

## For an AI assistant helping with setup

If you are an AI agent walking a user through this, a few things will save you
from confidently giving wrong advice:

**Read these first, in this order:** `README.md` (orientation), this file, then
`CLAUDE.md` (project rules). `DOCS_INDEX.md` classifies every root document as
CURRENT or HISTORICAL — **only plan from CURRENT**. Everything in `docs/archive/`
is a record of past reasoning, not instructions; several files there describe
plans that were superseded or abandoned.

**Verify, do not assume:**
- Check `node --version` rather than trusting that Node is installed.
- Confirm **both** `node_modules` directories exist. This is the single most
  common broken install.
- Confirm the config file is at `.trading-copilot-config.json`, not
  `.mnq-copilot-config.json`. The example file's name does not match the name
  the code reads (`app/server.js` resolves `~/.trading-copilot-config.json`).
- Confirm `app/profile.json` exists before letting the user trade. If it does
  not, `app/rules.json` holds someone else's limits.

**Do not:**
- Do not hardcode a number that already exists in `app/rules.json`. That file is
  the single source of truth for every discipline rule, read at runtime. Past
  bugs came from exactly this.
- Do not launch TradingView yourself without `--remote-debugging-port=9222`, and
  do not advise the user to open it from the Start menu.
- Do not suggest reintroducing another AI provider. The app was deliberately
  consolidated onto DeepSeek on 2026-09-02, with Gemini as a flagged fallback. A
  provider added to only one of `provider-chain.js` / `groq-agent.js` is skipped
  **silently**, so a paid key can serve zero requests while everything looks
  healthy.
- Do not remove the `uncaughtException` / `unhandledRejection` guards at the top
  of `app/server.js`. They keep a live trading session alive on purpose.

**Useful checks:**
```bash
cd app && npm test        # full suite, node --test, no external framework
node --test test/docs-truth.test.js   # asserts the docs match the real tree
```

**If the user reports "TradingView is disconnected":** the bridge tracks two
separate states — `ready` (its own child process is up) and `tvConnected` (CDP
is actually answering). These have diverged before and produced a false green
indicator. Check both before concluding the chart connection is fine.

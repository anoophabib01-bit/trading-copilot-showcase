# Trading Co-Pilot (showcase)

An AI co-pilot for live markets: reads the chart, enforces trading rules in real time, and
logs every decision for evaluation.

## What's in this repo
Architecture documentation and sanitised modules showing how the system is built. Trade
data, account data, transcripts and credentials are NOT included.

## Architecture
1. **Chart bridge** — Chrome DevTools Protocol to TradingView Desktop. Bar cache, repair
   and stitching across sessions.
2. **MCP server** (`tradingview-mcp/`, 16 modules, 78 tools) — a standalone tool server
   exposing chart state and actions to any agent.
3. **Model router** — multi-provider routing with automatic fallback and token budgets.
4. **Agent + rule engine** — coaching agent over live data; rules held as data
   (size caps, loss tiers, session windows, cooldowns).
5. **Autonomy + log** — shadow/assist/control with evidence gates; append-only JSONL.

## What production taught me
- A guard can fail **silently** — so the health check asserts it is live, not that it exists.
- A stale feed produced **phantom positions** — so feed integrity is verified against the
  platform on every cycle.
- Corrupt rows are **quarantined**, never averaged into statistics.
- Losing trades that follow the rules are **disciplined**, not failures.

## Verified metrics
~47,000 lines Node.js · 1,590+ passing tests (public suite is a trimmed subset) ·
117/117 trades reconciled to the cent · 102 logged risk-guard events ·
169 feed-integrity checks · 145 bar repairs.

## Run it
```
npm install
npm test
```
The full application requires a TradingView Desktop instance on this machine; the
`tradingview-mcp/` package is standalone and runnable as an MCP server.

## Demo
2-minute demo recording: **[record per DEMO.md, upload unlisted to YouTube, paste the link here]**

## Stack
Node.js · JavaScript · Python · MCP · LLM orchestration · multi-agent systems · CDP ·
append-only JSONL pipelines · Pine Script · backtesting

## Contact
anoop.habib133@gmail.com · +91 95911 81444

*No keys, no trade data, no account data, no chat transcripts in this repo.*

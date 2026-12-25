import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clickPanelTabJS } from '../src/core/trading.js';

const CORE_SRC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', 'trading.js'), 'utf8');
const TOOLS_SRC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'tools', 'trading.js'), 'utf8');

// ── THE PANEL TOUR (2026-09-23) ─────────────────────────────────────────────
// Anoop: "why can't you shift between position, order, account summary and
// notification log". TradingView repaints each broker-panel table only while
// its tab is SHOWING; the tour walks all four on a schedule. These tests pin
// the mapping and the injected click behaviour in the same fake-DOM harness
// panel-mount.test.js uses, because a bad tab match only surfaces live.

function mkEl(text, { active = false, visible = true, className = null } = {}) {
  return {
    innerText: text,
    textContent: text,
    className: className != null ? className : (active ? 'tab active' : 'tab'),
    offsetParent: visible ? {} : null,
    clicks: 0,
    getAttribute(k) { return k === 'aria-selected' ? (active ? 'true' : 'false') : null; },
    click() { this.clicks++; },
    querySelectorAll: () => [],
  };
}

function mkPanel({ tabs = [] } = {}) {
  return {
    clientHeight: 657,
    querySelector: (sel) => (sel.includes('collapsed-') ? null : null),
    querySelectorAll: () => tabs,
  };
}

function runInFakeDom(js, { panel }) {
  const document = {
    querySelector: (sel) => (sel.includes('layout__area--bottom') ? (panel || null) : null),
    querySelectorAll: () => (panel ? panel.querySelectorAll() : []),
  };
  return new Function('document', 'return ' + js.trim())(document);
}

test('every tour tab has a TEXT mapping, including the notification log', () => {
  // The live sub-tab labels are "Positions", "Orders", "Account summary"
  // (lowercase s) and "Notifications log" — matched case-insensitively.
  for (const tab of ['positions', 'orders', 'summary', 'notifications']) {
    assert.ok(CORE_SRC.includes(tab + ': ['), tab + ' must have a TAB_TEXT entry');
  }
});

test('summary is force-refreshable — the stale -$69.70 table must be visitable', () => {
  assert.ok(/summary:\s*\{\s*dataName:\s*'TRADOVATE\.summary\.accountSummary-table'/.test(CORE_SRC),
    'REFRESHABLE must carry the summary table');
});

test('clickPanelTabJS clicks "Notifications log" and reports the previous tab', () => {
  const active = mkEl('Orders', { active: true });
  const notif = mkEl('Notifications log');
  const out = runInFakeDom(clickPanelTabJS(['notification']), {
    panel: mkPanel({ tabs: [mkEl('Positions'), active, mkEl('Account summary'), notif] }),
  });
  assert.equal(out.ok, true);
  assert.equal(out.clicked, 'notifications log');
  assert.equal(out.prevActive, 'orders');
  assert.equal(notif.clicks, 1);
  assert.equal(active.clicks, 0, 'the restore click is the caller\'s, not this one');
});

test('panelTour visits all four tabs in the default order', () => {
  const i = CORE_SRC.indexOf('export async function panelTour');
  assert.ok(i > 0, 'panelTour is missing');
  const block = CORE_SRC.slice(i, i + 1400);
  const order = block.indexOf("'positions', 'orders', 'summary', 'notifications'");
  assert.ok(order > 0, 'the default order must be positions → orders → summary → notifications');
});

test('panelTour ALWAYS restores the original tab — a parked tab freezes the others', () => {
  const i = CORE_SRC.indexOf('export async function panelTour');
  const block = CORE_SRC.slice(i, i + 2600);
  assert.ok(block.includes('finally'), 'the restore must survive a throw');
  assert.ok(block.includes('originalTab'), 'the original tab must be captured on the first click');
});

test('panelTour cannot reach the order ticket — same safety contract as refresh', () => {
  const i = CORE_SRC.indexOf('export async function panelTour');
  const j = CORE_SRC.indexOf('// G29', i);
  const block = CORE_SRC.slice(i, j > i ? j : i + 2600);
  for (const banned of ['side-control', 'buy-order-button', 'sell-order-button', 'place-and-modify', 'qtyEl']) {
    assert.ok(!block.includes(banned), 'the tour must never reference ' + banned);
  }
});

test('the trading_panel_tour tool is registered with a read-only contract', () => {
  assert.ok(TOOLS_SRC.includes("server.tool('trading_panel_tour'"), 'the tool is not registered');
  const i = TOOLS_SRC.indexOf("server.tool('trading_panel_tour'");
  const block = TOOLS_SRC.slice(i, i + 1200);
  assert.ok(block.includes('Never places or modifies orders'), 'the description must state the contract');
  assert.ok(block.includes("z.enum(['positions', 'orders', 'summary', 'notifications'])"), 'all four tabs must be visitable');
});

test('trading_refresh_panel_table now admits the summary table', () => {
  const i = TOOLS_SRC.indexOf("server.tool('trading_refresh_panel_table'");
  const block = TOOLS_SRC.slice(i, i + 700);
  assert.ok(block.includes("z.enum(['orders', 'positions', 'summary'])"), 'summary must be force-renderable');
});

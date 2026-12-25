'use strict';
// Writes the config used ONLY by "START SIM101 GUARD TEST.bat" (NT8_BRIDGE/OVERSIZE-GUARD-NT8-PLAN.md, phase 1).
// Copies the real ~/.trading-copilot-config.json, then:
//   - reads Sim101 instead of the real account (nt8Account and the active slot's brokerAccount)
//   - mode=funded, so the size cap is stageRules.funded (2), the cap the test table assumes
//   - drops Telegram and the app-report token, so a test server never messages you or reports to the admin site
//   - points dataDir at the test folder
// The real config is only read, never written.
const fs = require('fs');
const os = require('os');
const path = require('path');

const out = process.argv[2];
const dataDir = process.argv[3];
if (!out || !dataDir) { console.error('usage: node simtest-config.js <out.json> <dataDir>'); process.exit(2); }

const real = path.join(os.homedir(), '.trading-copilot-config.json');
const cfg = JSON.parse(fs.readFileSync(real, 'utf8'));

cfg.nt8Account = 'Sim101';
if (Array.isArray(cfg.acctSlots)) {
  const slot = cfg.acctSlots.find((s) => s && s.id === cfg.activeSlotId);
  if (slot) slot.brokerAccount = 'Sim101';
}
cfg.mode = 'funded';
for (const k of ['telegramBotToken', 'telegramChatId', 'appReportToken']) delete cfg[k];
cfg.telegramMuted = true;
cfg.dataDir = dataDir;
cfg.dataDirChosen = true;

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(cfg, null, 2));
console.log('Test config written: account Sim101, mode funded, Telegram off -> ' + out);

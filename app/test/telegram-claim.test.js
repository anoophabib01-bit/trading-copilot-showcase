// 2026-11-10 security audit (medium): the bot used to be claimed by WHICHEVER chat
// messaged it first, handing a stranger remote order/flatten authority and the
// owner's P&L. It must now never link itself: an unlinked bot only tells a private
// chat its own id, and the owner pastes that id into Settings (app access required).
const test = require('node:test');
const assert = require('node:assert');
const bridge = require('../telegram-bot');

function harness(cfg) {
  const saved = [];
  const sent = [];
  bridge.deps = {
    loadConfig: () => cfg,
    saveConfig: (c) => saved.push(JSON.parse(JSON.stringify(c))),
  };
  bridge._sendChunked = async (chatId, text) => { sent.push({ chatId, text }); };
  bridge.pending = null;
  return { saved, sent };
}

const priv = (id, text) => ({ chat: { id, type: 'private' }, from: { id }, text });

test('an unlinked bot never saves the first chat as its owner', async () => {
  const cfg = { telegramBotToken: 'x' };
  const { saved } = harness(cfg);
  await bridge._handleMessage(priv(555, '/start'));
  await bridge._handleMessage(priv(555, 'buy 2 mnq stop 300'));
  assert.strictEqual(saved.length, 0);
  assert.strictEqual(cfg.telegramChatId, undefined);
});

test('an unlinked bot tells a private chat its own id and how to link it', async () => {
  const { sent } = harness({ telegramBotToken: 'x' });
  await bridge._handleMessage(priv(555, '/start'));
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].chatId, 555);
  assert.match(sent[0].text, /555/);
  assert.match(sent[0].text, /Settings/);
});

test('an unlinked bot says nothing to groups, channels or service messages', async () => {
  const { sent, saved } = harness({ telegramBotToken: 'x' });
  await bridge._handleMessage({ chat: { id: -100123, type: 'group' }, from: { id: 9 }, text: '/start' });
  await bridge._handleMessage({ chat: { id: -100124, type: 'supergroup' }, from: { id: 9 } });
  assert.strictEqual(sent.length, 0);
  assert.strictEqual(saved.length, 0);
});

test('a linked bot still ignores every other chat silently', async () => {
  const { sent, saved } = harness({ telegramBotToken: 'x', telegramChatId: 111 });
  await bridge._handleMessage(priv(555, '/pnl'));
  assert.strictEqual(sent.length, 0);
  assert.strictEqual(saved.length, 0);
});

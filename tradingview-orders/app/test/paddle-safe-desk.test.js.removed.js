test('Jessi cannot offer an order ticket on a cloud desk', () => {
  assert.match(src, /const JESSI_CLOUD_TOOLS = JESSI_APP_TOOLS\.filter\(\(t\) => t\.function\.name !== 'panel_order'\);/);
  assert.match(src, /CLOUD_DESK \? JESSI_CLOUD_TOOLS : JESSI_TOOLS/);
  assert.match(src, /CLOUD_DESK \? JESSI_CLOUD_TOOLS : JESSI_VOICE_TOOLS/);
  assert.doesNotMatch(src, /CLOUD_DESK \? JESSI_APP_TOOLS :/, 'no cloud path hands over the full app tool list');
});

test('an order ticket is refused on a cloud desk even if a model calls the tool anyway', () => {
  assert.match(body('function handlePanelOrderRequest(msg) {', '\n}\n'), /^function handlePanelOrderRequest\(msg\) \{\n\s*if \(CLOUD_DESK\) return \{ ok: false,/);
});

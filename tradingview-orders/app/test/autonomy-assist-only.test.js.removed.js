test('the titlebar toggle has exactly two buttons', () => {
  const html = read('renderer', 'index.html');
  const ids = (html.match(/id="ctrl-[a-z]+-btn"/g) || []).sort();
  assert.deepEqual(ids, ['id="ctrl-assist-btn"', 'id="ctrl-off-btn"'],
    'a button for a mode that cannot be entered invites a click that silently fails');
  assert.ok(!/switchControl\('live'\)/.test(html), 'no CONTROL button may remain');
  assert.ok(!/switchControl\('shadow'\)/.test(html), 'no SHADOW button may remain');
});


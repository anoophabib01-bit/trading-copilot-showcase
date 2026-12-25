test('both header toggles go through window.api.send', () => {
  const app = fs.readFileSync(path.join(RENDERER, 'app.js'), 'utf8');
  for (const msg of ['trading-mode-set', 'autonomy-set', 'autonomy-get']) {
    const re = new RegExp(`window\\.api\\.send\\(\\{[^}]*${msg}`);
    assert.match(app, re, `${msg} must be sent via window.api.send`);
  }
});


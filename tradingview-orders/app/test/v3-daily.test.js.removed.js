test('closing a ticket leaves a visible pending pill', () => {
  const html = read('Workspace live.html');
  assert.match(html, /TRADE TICKET PENDING/);
  assert.match(html, /title="Trade ticket" onClose=\{\(\)=>setTicketHidden\(true\)\}/);
});

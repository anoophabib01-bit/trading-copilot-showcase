test('the trade-ticket form is wired: inputs, side toggle, offer → ticket card', () => {
  assert.ok(html.includes('id="po-side-buy"') && html.includes('id="po-side-sell"'), 'side toggle missing');
  assert.ok(html.includes('id="po-size"') && html.includes('id="po-stop"') && html.includes('id="po-target"'), 'size/stop/target inputs missing');
  assert.ok(ui.includes('function poOfferTicket('), 'poOfferTicket missing');
  assert.ok(ui.includes('window.api.panelOrderRequest'), 'the form must send panel-order-request');
  assert.ok(ws.includes('panelOrderRequest: (payload)'), 'the api sender is missing');
  assert.ok(srv.includes("case 'panel-order-request':"), 'the server WS case is missing');
});

test('offering a ticket broadcasts the SAME confirm-gated card — never a new order path', () => {
  assert.ok(srv.includes("type: 'trade-ticket-suggested'"), 'the ticket broadcast is missing');
  const i = srv.indexOf('function handlePanelOrderRequest(');
  const block = srv.slice(i, i + 2000);
  assert.ok(block.includes('trade-ticket-suggested'), 'it must surface the existing ticket card');
  assert.ok(!/placeMarketOrder|handleTradeConfirm\(/.test(block), 'a panel order must not call the order path directly');
  assert.ok(block.includes('size > Number(rules.sizeCap)'), 'the size cap must be checked at offer time');
});

test('the panel_order tool lets Jessi offer the same ticket', () => {
  assert.ok(srv.includes("name: 'panel_order'"), 'the panel_order tool schema is missing');
  assert.ok(srv.includes("if (name === 'panel_order')"), 'the panel_order executor is missing');
  assert.ok(srv.includes('Anoop must click Confirm'), 'the executor must make the confirm-gated contract explicit');
});

test('panel-order-result renders into the form', () => {
  assert.ok(ws.includes("case 'panel-order-result':"), 'the inbound case is missing');
  assert.ok(ws.includes('renderPanelOrderResult(msg)'), 'the result must render');
  assert.ok(ui.includes('function renderPanelOrderResult('), 'renderPanelOrderResult missing');
});

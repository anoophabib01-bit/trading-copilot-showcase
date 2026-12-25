test('order controls are hidden on the cloud desk', () => {
  assert.ok(read(R + 'v2-left.jsx').includes('{!window.PP_CLOUD&&<div data-tour="who"'), 'YOU / PARTNER switch');
  assert.ok(read(R + 'v2-tabs.jsx').includes('function PPTodayTicket(){if(window.PP_CLOUD)return null;'), 'manual trade ticket');
  assert.ok(read(R + 'v3-parity.jsx').includes('if(window.PP_CLOUD)return null;return <Fold title="Offer a ticket"'), 'offer ticket');
  const ws = read(R + 'Workspace live.html');
  assert.ok(ws.includes('{!window.PP_CLOUD&&ticket&&ticketHidden&&') && ws.includes('{!window.PP_CLOUD&&ticket&&!ticketHidden&&'), 'ticket sheet');
  assert.ok(read(R + 'live-ws.js').includes("case 'trade-ticket-suggested': if (window.PP_CLOUD) break;"), 'suggested ticket from a Judge GO');
  assert.ok(read(R + 'v3-desk-controls.jsx').includes("!(window.PP_CLOUD&&(t==='Trade ticket'||t==='Offer a ticket'))"), 'search list');
});


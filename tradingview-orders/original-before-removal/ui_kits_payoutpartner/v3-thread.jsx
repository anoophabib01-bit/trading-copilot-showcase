// ── Session Thread (2026-11-03) ──────────────────────────────────────────────
// Notifications as chat messages. A trade is one message that grows: opened,
// warnings, closed, then its receipt. Patterns arrive as a short message with
// the decision as buttons. Technical notes go to "Behind the scenes". Styled
// with the design system: surface card, display title, v2.k labels, mono for
// times and numbers only, v2.chip buttons.
const thTime=ms=>ms?new Date(ms).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Kolkata'}):'';
const thCard={alignSelf:'stretch',background:'var(--surface)',border:'1px solid var(--border)',borderRadius:'var(--radius-card)',padding:'12px 16px'};
const thTitle=s=>String(s||'').replace(/^TRADE · /,'').replace(/^✗ /,'');

function PPFixCard({m,notify}){
  const f=m.fix;const solved=!!f.resolvedAt;const [busy,setBusy]=React.useState(false),[said,setSaid]=React.useState(null),[open,setOpen]=React.useState(!solved);
  React.useEffect(()=>{if(solved)setOpen(false);},[solved]);
  const check=()=>{setBusy(true);setSaid(null);window.PPLiveAct.fixCheck().then(r=>setSaid(r.solved?null:'Still not solved: '+(r.problem||'unknown'))).catch(e=>setSaid(e.message)).then(()=>setBusy(false));};
  return <div style={{...thCard,borderLeft:'3px solid '+(solved?'var(--green)':'var(--amber)')}}>
    <div style={{display:'flex',alignItems:'baseline',gap:8}}>
      <VDot c={solved?'var(--green)':'var(--amber)'}/>
      <span style={{fontSize:'var(--fs-lead)',lineHeight:'var(--lh-snug)',flex:1}}>{solved?'✓ Solved: ':''}{f.title}</span>
      <span style={{...v2.k,...v2.mono}}>{thTime(solved?f.resolvedAt:m.at)}</span>
    </div>
    {solved&&!open&&<button onClick={()=>setOpen(true)} style={{...v2.link,background:'none',border:'none',padding:0,marginLeft:16,cursor:'pointer',fontSize:12}}>Show the steps</button>}
    {open&&<div style={{paddingLeft:16,marginTop:4}}>
      <ol style={{margin:0,paddingLeft:16,fontSize:13,lineHeight:1.55}}>{f.steps.map((s,i)=><li key={i}>{s}</li>)}</ol>
      {f.note&&<div style={{...v2.k,marginTop:4,lineHeight:1.4}}>{f.note}</div>}
      {!solved&&f.canCheck&&<div style={{display:'flex',gap:8,alignItems:'center',marginTop:8}}><button disabled={busy} onClick={check} style={v2.chip}>{busy?'Checking…':'Check again'}</button>{said&&<span style={{...v2.k,color:'var(--amber)'}}>{said}</span>}</div>}
    </div>}
  </div>;
}
// 2026-11-04 Trade Card: the open trade's rules, one row each, kept up to date.
// Amber, then red after a minute; green when fixed or good news. Warn-only.
const tcTone={red:'var(--red)',amber:'var(--amber)',green:'var(--green)',done:'var(--green)'};
function PPTradeCardRows({m}){
  const p=window.PP_PROTECTION&&(window.PP_PROTECTION.positions||[])[0];
  const live=m.status==='open'?{size:p?p.size:null,cap:m.rules.size?m.rules.size.data.cap:(window.PP_RULES||{}).sizeCap,hasStop:p?p.hasStop:null}:{};
  const rows=window.PPTradeRules.rows(m.rules,live,Date.now());if(!rows.length)return null;
  const mm=s=>{s=Math.max(0,Math.round(s||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
  return <div aria-label="Trade rules" style={{marginTop:8,display:'grid',gap:4}}>
    {m.status!=='open'&&m.rulesSummary&&<div style={{fontSize:'var(--fs-small)',fontWeight:600,color:'var(--red)'}}>✗ {m.rulesSummary}</div>}
    {rows.map(r=>{const c=tcTone[r.tone];return <div key={r.rule} style={{display:'flex',gap:8,alignItems:'baseline',flexWrap:'wrap',padding:'4px 8px',borderRadius:8,borderLeft:'4px solid '+c,background:'color-mix(in srgb,'+c+' '+(r.done?6:10)+'%,transparent)',fontSize:'var(--fs-small)'}}>
      <span style={{color:c,fontWeight:700,minWidth:12}}>{r.done?'✓':r.tone==='green'?'✓':'✗'}</span>
      <span style={{fontWeight:600,color:'var(--text)'}}>{r.title}</span>
      {r.act&&m.status==='open'&&<span style={{color:c}}>→ {r.act}</span>}
      <span style={{flex:1}}/>
      <span style={{...v2.mono,color:'var(--text-dim)',fontSize:11}}>{thTime(r.since)}{r.done&&r.lasted!=null?' · lasted '+mm(r.lasted):m.status==='open'&&!r.done&&r.tone!=='green'?' · '+mm(r.age):''}{r.count>1?' · ×'+r.count:''}</span>
      {r.escalated&&m.status==='open'&&<span style={{flexBasis:'100%',paddingLeft:20,color:'var(--red)',fontWeight:700}}>Still not fixed after 3 minutes.</span>}
    </div>;})}
  </div>;
}
function PPThreadMsg({m,notify}){
  const [done,setDone]=React.useState(null);
  const press=b=>{
    if(b.act==='stopping'){window.PPLiveAct.recordDecision('stopping',m.title).then(()=>{setDone('Recorded: you stopped for the day.');notify&&notify('Recorded. Good decision.');}).catch(e=>notify&&notify(e.message));}
    else if(b.act==='talk'&&window.PPLiveChatSend){window.PPLiveChatSend(b.prompt||m.title);}
    // 2026-11-20 rulebook-carry.js: the daily keep-or-change card, and the copy offer on an empty account card.
    else if(b.act==='rulebook-keep'){setDone(b.doneText||'Kept for today.');}
    else if(b.act==='rulebook-open'){if(b.decline)window.PPLiveAct.declineRulebookCopy();if(window.PPOpenRulebook)window.PPOpenRulebook();setDone(b.decline?'Opened your Rulebook to set this account\'s own rules.':'Opened your Rulebook.');}
    else if(b.act==='rulebook-copy'){window.PPLiveAct.copyRulebook(b.from).then(()=>setDone('Copied. Change any of them in the Rulebook.')).catch(e=>notify&&notify('Not copied: '+e.message,'warn'));}
    else if(b.cb){b.cb();setDone(b.doneText||'Done.');}
  };
  const isTrade=!!m.lines||!!m.receipt;const live=m.status==='open';
  const r=m.receipt;const missed=r?r.checks.filter(c=>c.ok===false).length:0;
  const dot=live?'var(--amber)':r?(missed?'var(--red)':'var(--green)'):m.tone==='warn'?'var(--red)':'var(--text-dim)';
  const primary={...v2.chip,background:'var(--accent)',borderColor:'var(--accent)',color:'var(--accent-active-text, #fff)',fontWeight:600};

  // 2026-11-03 fix card: the steps for a known problem, Check again, green when solved.
  if(m.fix) return <PPFixCard m={m} notify={notify}/>;
  if(!isTrade) return <div style={thCard}>
    <div style={{display:'flex',alignItems:'baseline',gap:8}}>
      <VDot c={dot}/>
      <span style={{fontSize:'var(--fs-lead)',lineHeight:'var(--lh-snug)',flex:1}}>{thTitle(m.title)}</span>
      <span style={{...v2.k,...v2.mono}}>{thTime(m.at)}</span>
    </div>
    {m.buttons&&!done&&<div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:8,paddingLeft:16}}>{m.buttons.map(b=><button key={b.label} onClick={()=>press(b)} style={b.act==='stopping'?primary:v2.chip}>{b.label}</button>)}</div>}
    {done&&<div style={{...v2.k,marginTop:8,paddingLeft:16,color:'var(--green)'}}>✓ {done}</div>}
  </div>;

  // 2026-11-04 Scorecard: in the chat a closed trade is one line (grade, trade, P&L, rules missed).
  // The full Scorecard lives on the Overview and Today tabs, so the chat stays a conversation.
  if(r&&!live)return <div style={{...thCard,padding:'8px 16px'}}>
    <div style={{display:'flex',alignItems:'baseline',gap:8,flexWrap:'wrap',fontSize:'var(--fs-small)'}}>
      <span aria-label={'Grade '+(r.grade||'not graded')} style={{fontFamily:'var(--font-display)',fontWeight:800,fontSize:18,lineHeight:1,color:scGradeTone(r.grade),minWidth:18}}>{r.grade||'—'}</span>
      <span style={{fontWeight:600}}>{(r.side||'').charAt(0)+(r.side||'').slice(1).toLowerCase()} {r.size} {window.SizeWords.symbol(r.symbol||window.SizeWords.defaultSymbol())}</span>
      <span style={{...v2.mono,fontWeight:600,color:r.pnl==null?'var(--text-dim)':r.pnl<0?'var(--red)':'var(--green)'}}>{scMoney(r.pnl)}</span>
      <span style={v2.k}>{scDur(r.holdSec)}{missed?' · '+missed+' rule'+(missed===1?'':'s')+' missed':' · every rule kept'}{m.rulesSummary?' · '+m.rulesSummary.replace(/^\d+ rules? broken: /,''):''}</span>
      <span style={{flex:1}}/>
      <button onClick={()=>{window.PPGoTab&&window.PPGoTab('overview');setTimeout(()=>{const el=document.getElementById('sc-'+r.id);if(el)el.scrollIntoView({block:'center'});},300);}} style={{...v2.link,background:'none',border:'none',padding:0,cursor:'pointer',fontSize:'var(--fs-small)'}}>Scorecard →</button>
      <span style={{...v2.k,...v2.mono}}>{thTime(r.closedAt)}</span>
    </div>
  </div>;
  return <div style={thCard}>
    <div style={{display:'flex',alignItems:'baseline',gap:8,flexWrap:'wrap'}}>
      <VDot c={dot} pulse={live}/>
      <span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:16}}>{r?((r.side||'').charAt(0)+(r.side||'').slice(1).toLowerCase()+' '+r.size+' '+window.SizeWords.symbol(r.symbol||window.SizeWords.defaultSymbol())):thTitle(m.title).replace(/^(LONG|SHORT)/,s=>s.charAt(0)+s.slice(1).toLowerCase())}</span>
      {r&&<span style={{...v2.mono,fontSize:16,fontWeight:600,color:r.pnl==null?'var(--text-dim)':r.pnl<0?'var(--red)':'var(--green)'}}>{r.pnl==null?'P&L not read yet':(r.pnl<0?'−$':'+$')+Math.abs(r.pnl).toFixed(2)}</span>}
      <span style={{flex:1}}></span>
      <span style={v2.k}>{live?'In the trade · ':''}{r?(Math.floor(r.holdSec/60)?Math.floor(r.holdSec/60)+'m '+String(r.holdSec%60).padStart(2,'0')+'s':r.holdSec+'s')+' · '+(r.style==='scalper'?'Scalper':'Standard')+' rules':''}</span>
    </div>
    {m.rules&&window.PPTradeRules&&<PPTradeCardRows m={m}/>}
    {m.lines&&m.lines.length>0&&<div style={{marginTop:8,paddingLeft:16,display:'grid',gap:4}}>
      {m.lines.map((l,i)=><div key={i} style={{display:'flex',gap:8,fontSize:'var(--fs-small)',color:l.tone==='warn'?'var(--red)':'var(--text-mid)'}}><span style={{...v2.mono,color:'var(--text-dim)',minWidth:36}}>{thTime(l.at)}</span><span>{String(l.text).replace(/^⚠ /,'')}</span></div>)}
    </div>}
    {r&&window.PPReceiptCard&&<div style={{marginTop:12,paddingTop:12,borderTop:v2.line}}><PPReceiptCard r={r} notify={notify} bare={true}/></div>}
    {r&&window.PPLiveChatSend&&<div style={{marginTop:8}}><button onClick={()=>window.PPLiveChatSend('About my trade that just closed ('+r.headline+'): what should I learn from it?')} style={v2.chip}>Ask Jessi about this trade</button></div>}
  </div>;
}

function PPBackstage(){
  const [open,setOpen]=React.useState(false);const list=(window.PP_BACKSTAGE||[]).slice().reverse();
  if(!list.length)return null;
  return <div style={{padding:'4px 0'}}>
    <button onClick={()=>setOpen(x=>!x)} style={v2.link}>Behind the scenes ({list.length}) {open?'▾':'›'}</button>
    {open&&<div style={{marginTop:8,maxHeight:220,overflow:'auto',display:'grid',gap:4,borderTop:v2.line,paddingTop:8}}>
      {list.map((x,i)=><div key={i} style={{display:'flex',gap:8,fontSize:'var(--fs-small)',color:'var(--text-mid)'}}><span style={{...v2.mono,color:'var(--text-dim)',minWidth:36}}>{thTime(x.at)}</span><span>{x.text}</span></div>)}
    </div>}
  </div>;
}
Object.assign(window,{PPThreadMsg,PPBackstage});

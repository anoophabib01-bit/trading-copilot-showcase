// ── The Strip (2026-11-03) ───────────────────────────────────────────────────
// A small always-on-top window that floats over TradingView while the session
// is live, so the warning is where the trade happens. Chrome and Edge's
// document picture-in-picture window; one click opens it. Renders from the
// main page's own state (the same Rulebook, protection and receipt data), so
// it costs no extra reads and no AI tokens. Warn-only.
const stMoney=n=>n==null?'—':(n<0?'−$':'$')+Math.abs(Math.round(n)).toLocaleString('en-US');
const stDur=s=>{s=Math.max(0,Math.round(s||0));const m=Math.floor(s/60);return m+':'+String(s%60).padStart(2,'0');};
const stHHMM=min=>{const h=Math.floor(min/60)%24,m=min%60,ap=h>=12?'PM':'AM';return ((h%12)||12)+':'+String(m).padStart(2,'0')+' '+ap;};

function PPStrip(){
  const [,tick]=React.useState(0);const [receipt,setReceipt]=React.useState(null);const [addWarn,setAddWarn]=React.useState(null);
  React.useEffect(()=>{const t=setInterval(()=>tick(x=>x+1),1000);
    // Counts and room come from the Rulebook; refresh it even if the Rules tab is never opened.
    const pull=()=>window.PPLiveAct&&window.PPLiveAct.getRulebook().catch(()=>{});pull();const t3=setInterval(pull,15000);
    const onR=e=>{setReceipt(e.detail);setTimeout(()=>setReceipt(r=>r&&r.id===e.detail.id?null:r),20000);};
    const onP=e=>{const d=e.detail||{};if(d.event&&d.event.type==='adds-to-position'){setAddWarn({msg:d.message,at:Date.now()});}};
    window.addEventListener('pp-receipt',onR);window.addEventListener('pp-protection',onP);
    return()=>{clearInterval(t);clearInterval(t3);window.removeEventListener('pp-receipt',onR);window.removeEventListener('pp-protection',onP);};},[]);
  const rb=window.PP_RULEBOOK_LIVE;const prot=window.PP_PROTECTION||{positions:[]};const pos=prot.positions&&prot.positions[0];
  const style=rb?rb.activeStyle:'standard';const st=rb&&rb.styles[style];
  const f=k=>st?(st.fields.find(x=>x.field===k)||{}).value:null;
  const open=!!(rb&&rb.session);const dd=rb&&rb.firm.find(x=>x.key==='drawdown');
  const dayLeft=st&&f('dayStopUsd')!=null?f('dayStopUsd')+Math.min(0,st.today.pnl):null;
  const brk=typeof ppBreakLeft==='function'?ppBreakLeft():0;
  const upnl=window.PP_LAST_POS&&Number.isFinite(window.PP_LAST_POS.upnl)?window.PP_LAST_POS.upnl:null;
  const noStop=pos&&pos.hasStop===false&&pos.holdSec>=20;
  const unknownStop=pos&&pos.hasStop==null;
  const showAdd=addWarn&&Date.now()-addWarn.at<60000&&pos;
  const bg=open?'var(--surface)':'var(--bg)';const fg=open?'var(--text)':'var(--text-dim)';
  const row={display:'flex',gap:12,alignItems:'baseline',flexWrap:'wrap',fontFamily:'var(--font-mono)',fontSize:13};
  return <div style={{background:bg,color:fg,minHeight:'100vh',padding:'8px 12px',boxSizing:'border-box'}}>
    <div style={row}>
      <span style={{fontWeight:700,color:open?'var(--green)':'var(--text-dim)'}}>{open?'● LIVE':'○ WINDOW CLOSED'}</span>
      {open&&<span>{rb.session.name} {stHHMM(rb.session.startMin)}–{stHHMM(rb.session.endMin)}</span>}
      <span>{style==='scalper'?'SCALPER':'STANDARD'}</span>
      {st&&<span>{st.today.sessionTrades} of {f('tradesPerSession')??'not set'} session · {st.today.trades} of {f('tradesPerDay')??'not set'} today</span>}
      {dayLeft!=null&&<span>day stop room {stMoney(dayLeft)}</span>}
      {dd&&dd.live!=null&&<span>drawdown room {stMoney(dd.live)}</span>}
    </div>
    {pos&&window.PPTradeCockpit?<PPCockpitView pos={pos} st={st} f={f} dayLeft={dayLeft}/>:<div style={{...row,marginTop:4}}>
      {pos?<>
        <span style={{fontWeight:700}}>{pos.side.toUpperCase()} {pos.size}</span>
        {upnl!=null&&<span style={{color:upnl<0?'var(--red)':'var(--green)'}}>open {stMoney(upnl)}</span>}
        <span>{stDur(pos.holdSec)}</span>
        <span style={{color:pos.hasStop?'var(--green)':noStop?'var(--red)':'var(--text-dim)'}}>{pos.hasStop?'stop ✓'+(pos.stopPrice?' '+pos.stopPrice:''):unknownStop?'stop ?':'no stop'}</span>
      </>:<>
        <span>FLAT</span>
        {brk>0?<span style={{color:'var(--amber, #b7791f)'}}>break {brk} min left</span>:<span>break clear</span>}
        {!open&&<span>Outside your window. Nothing is blocked; this is a reminder.</span>}
      </>}
    </div>}
    {window.PP_NT8_PROBLEM&&<div style={{marginTop:4,padding:'4px 8px',borderRadius:6,background:'var(--red)',color:'#fff',fontSize:12.5,fontWeight:600}}>⚠ {window.PP_NT8_PROBLEM}</div>}
    {noStop&&!window.PPTradeCockpit&&<div style={{marginTop:4,padding:'4px 8px',borderRadius:6,background:'var(--red)',color:'#fff',fontFamily:'var(--font-mono)',fontSize:13,fontWeight:700}}>✗ No stop on the account for {pos.size} {pos.side} · {stDur(pos.holdSec)}</div>}
    {showAdd&&<div style={{marginTop:4,padding:'4px 8px',borderRadius:6,background:'var(--red)',color:'#fff',fontSize:12.5}}>✗ {addWarn.msg}</div>}
    {receipt&&window.PPReceiptCard&&<div style={{marginTop:8}}><PPReceiptCard r={receipt} compact={true}/></div>}
  </div>;
}

// ── Trade Cockpit (2026-11-04) ──────────────────────────────────────────────
// While a position is open the Strip is the trade: P&L, entry to live price, a
// stop-to-target ruler, dollars at risk, the Pattern 5 ring, size against the
// cap and the room left if the stop is hit. The frame takes the trade's colour
// so it is read from the corner of the eye. Warn-only; numbers from PPTradeCockpit (cockpit.js).
const ckTone={red:'var(--red)',amber:'var(--amber)',calm:'var(--green)'};
function PPCockpitView({pos,st,f,dayLeft}){
  const T=window.PP_IN_TRADE||{};const TO=(window.PP_RADAR&&window.PP_RADAR.tradingOn)||null;
  const rules=window.PP_RULES||{};
  const v=window.PPTradeCockpit.cockpitView({side:pos.side,size:pos.size,symbol:pos.symbol||T.symbol,entry:T.entry||(window.PP_LAST_POS&&window.PP_LAST_POS.avg),
    price:T.price,stop:pos.stopPrice!=null?pos.stopPrice:T.stop,target:T.target,openPnl:T.openPnl!=null?T.openPnl:(window.PP_LAST_POS&&window.PP_LAST_POS.upnl),
    hasStop:pos.hasStop,holdSec:pos.holdSec,dayStopRoom:dayLeft,sizeCap:rules.sizeCap,perTradeStop:st?f('perTradeStopUsd'):null});
  const c=ckTone[v.tone];const pnlC=v.pnl==null?'var(--text-dim)':v.pnl<0?'var(--red)':'var(--green)';
  const R=v.ruler;const mono={fontFamily:'var(--font-mono)'};const k={fontSize:11,color:'var(--text-dim)'};
  const dot=(x,col,label,above)=>x==null?null:<div style={{position:'absolute',left:'calc('+(x*100)+'% - 5px)',top:above?-3:1,width:10,height:10,borderRadius:'50%',background:col,border:'2px solid var(--surface)'}} title={label}/>;
  const ringPct=Math.min(1,v.ring.sec/v.ring.of),ringC=v.ring.stage==='late'?'var(--amber)':v.ring.stage==='working'?'var(--green)':'var(--accent)';
  const acct=TO?(TO.card||'')+' · '+TO.masked:null;
  return <div style={{marginTop:4,border:'3px solid '+c,borderRadius:10,padding:'8px 12px',display:'flex',flexDirection:'column',gap:8,background:'color-mix(in srgb,'+c+' 6%,var(--surface))'}}>
    <div style={{display:'flex',alignItems:'baseline',gap:8,flexWrap:'wrap'}}>
      <span style={{...mono,fontWeight:700,fontSize:15}}>{String(pos.side).toUpperCase()} {pos.size} {window.PPTradeCockpit.rootOf(pos.symbol||T.symbol)}</span>
      {acct&&<span style={{...k,color:TO.mismatch?'var(--amber)':'var(--text-mid)'}}>on {acct}{TO.mismatch?' ⚠ not the account the app reads':''}</span>}
      <span style={{flex:1}}/>
      <span style={{...mono,fontWeight:700,fontSize:26,color:pnlC,lineHeight:1}}>{v.pnl==null?'P&L —':stMoney(v.pnl)}</span>
    </div>
    <div style={{...mono,fontSize:13,display:'flex',gap:12,flexWrap:'wrap'}}>
      <span>{T.entry||'entry ?'} → {T.price!=null?T.price:'price ?'}</span>
      {v.pts!=null&&<span style={{color:pnlC}}>{v.pts>0?'+':''}{v.pts} pts</span>}
    </div>
    {R.stop!=null&&<div>
      <div style={{position:'relative',height:8,margin:'4px 4px 0',borderRadius:4,background:'linear-gradient(90deg,color-mix(in srgb,var(--red) 35%,transparent),var(--border) 45%,color-mix(in srgb,var(--green) 35%,transparent))'}}>
        {dot(0,'var(--red)',R.stopKind==='stop'?'stop':'day stop')}{dot(R.at.entry,'var(--text-mid)','entry')}{dot(R.at.price,'var(--text)','now',true)}{R.target!=null&&dot(1,'var(--green)',R.targetKind)}
      </div>
      <div style={{...k,...mono,display:'flex',justifyContent:'space-between',marginTop:4}}>
        <span style={{color:'var(--red)'}}>{R.stopKind==='stop'?'stop '+R.stop:'day stop hit at '+R.stop}</span>
        <span>{R.target!=null?(R.targetKind==='2R'?'2R ':'target ')+R.target:''}</span>
      </div>
    </div>}
    {v.noStop?<div style={{padding:'4px 8px',borderRadius:6,background:'var(--red)',color:'#fff',...mono,fontSize:13,fontWeight:700}}>✗ NO STOP · risk unlimited{dayLeft!=null?' · day stop room '+stMoney(dayLeft):''}</div>
      :<div style={{...mono,fontSize:13,color:v.overRisk?'var(--amber)':'var(--text)'}}>risk {stMoney(v.riskUsd)} at the stop{st&&f('perTradeStopUsd')?' · your per-trade stop '+stMoney(f('perTradeStopUsd')):''}{v.overRisk?' ⚠ over it':''}</div>}
    <div style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap',...mono,fontSize:12.5}}>
      <span style={{display:'inline-flex',alignItems:'center',gap:4}}>
        <span style={{width:18,height:18,borderRadius:'50%',background:'conic-gradient('+ringC+' '+(ringPct*360)+'deg,var(--border) 0)'}}/>
        {stDur(v.ring.sec)} of 5:00
        {v.ring.stage==='late'&&<b style={{color:'var(--amber)'}}> Pattern 5: not working in 5 minutes. Exit?</b>}
        {v.ring.stage==='working'&&<span style={{color:'var(--green)'}}> working</span>}
      </span>
      <span style={{color:v.overCap?'var(--red)':'var(--text-mid)'}}>{pos.size}{PPLimitText(rules,'sizeCap',c=>c?' of cap '+c:'','')}{v.overCap?' ✗ oversize':''}</span>
      {v.roomIfStopped!=null&&<span style={{color:'var(--text-mid)'}}>if stopped: day room {stMoney(v.roomIfStopped)}</span>}
    </div>
  </div>;
}

let ppStripWin=null;
async function ppOpenStrip(){
  if(ppStripWin&&!ppStripWin.closed){ppStripWin.focus();return;}
  let w=null,onTop=true;
  // Chrome and Edge: a real always-on-top window. Anything else, or if the
  // browser refuses: an ordinary small popup, which the trader can place over
  // the chart.
  if('documentPictureInPicture' in window){try{w=await window.documentPictureInPicture.requestWindow({width:640,height:250});}catch(e){w=null;}}
  if(!w){onTop=false;w=window.open('','pp-strip','width=640,height=280,menubar=no,toolbar=no,location=no,status=no');}
  if(!w){window.alert('The Strip could not open. Allow pop-ups for PayoutPartner, or use Chrome or Edge for the always-on-top version.');return;}
  ppStripWin=w;w.document.body.innerHTML='';
  if(!onTop&&window.PPLiveNotify)window.PPLiveNotify('This browser opened the Strip as a normal window. Chrome and Edge keep it on top of '+window.ppFeedName()+'.');
  // Same look as the app: copy its stylesheets and theme into the small window.
  // 2026-11-04: linked sheets by full address. Copying their rules lost the relative @imports, so
  // the window had no colours or fonts and the red no-stop bar was white on nothing.
  [...document.styleSheets].forEach(sh=>{if(sh.href){const l=w.document.createElement('link');l.rel='stylesheet';l.href=sh.href;w.document.head.appendChild(l);return;}
    try{const css=[...sh.cssRules].map(r=>r.cssText).join('\n');const el=w.document.createElement('style');el.textContent=css;w.document.head.appendChild(el);}catch(e){}});
  [...document.documentElement.attributes].forEach(a=>{if(a.name!=='style')w.document.documentElement.setAttribute(a.name,a.value);});
  w.document.documentElement.setAttribute('style',document.documentElement.getAttribute('style')||'');
  w.document.title='PayoutPartner Strip';w.document.body.style.margin='0';
  const host=w.document.createElement('div');w.document.body.appendChild(host);
  const root=ReactDOM.createRoot(host);root.render(<PPStrip/>);
  w.addEventListener('pagehide',()=>{try{root.unmount();}catch(e){}ppStripWin=null;});
  w.addEventListener('beforeunload',()=>{try{root.unmount();}catch(e){}ppStripWin=null;});
}

function PPStripButton(){
  // 2026-11-03: the button now lives in the chat header, where it's seen.
  return null;
  return <button onClick={ppOpenStrip} title="A small always-on-top panel for while you trade" style={{position:'fixed',right:56,bottom:16,zIndex:50,padding:'8px 12px',borderRadius:999,border:'1px solid var(--border)',background:'var(--surface)',color:'var(--text)',fontSize:12.5,cursor:'pointer',boxShadow:'0 2px 8px rgba(0,0,0,.12)'}}>▣ Open strip</button>;
}
Object.assign(window,{PPStrip,PPStripButton,ppOpenStrip});

// ── Status Rail (2026-11-03) ─────────────────────────────────────────────────
// One line under the top bar in place of the level line, the trade strip and the
// checklist banner: a coloured state (IN TRADE, DONE, BREAK, CHECK, AT LEVEL,
// READY), the next right action, and the nearest levels as two small chips.
// The red safety alarms (feed lost, guard not protecting) stay separate.
const railTone={red:'var(--red)',amber:'var(--amber)',blue:'var(--accent)',green:'var(--green)'};
function PPStatusRail({t,today,onTab}){
  const [,setTick]=React.useState(0);const [open,setOpen]=React.useState(false);
  React.useEffect(()=>{const i=setInterval(()=>setTick(x=>x+1),1000);const on=()=>setTick(x=>x+1);window.addEventListener('pp-levels',on);return()=>{clearInterval(i);window.removeEventListener('pp-levels',on);};},[]);
  React.useEffect(()=>{if(!t)setOpen(false);},[t]);
  const TO=(window.PP_RADAR&&window.PP_RADAR.tradingOn)||null;
  const P=window.PP||{},L=window.PP_LEVELS||null,ex=window.PP_SNAP&&window.PP_SNAP.lastExit,G=window.PP_GO;
  const cool=((window.PP_RULES||{}).cooldownMinutes??15)*60;
  const breakLeftSec=ex&&ex.at?cool-(Date.now()-Number(ex.at))/1000:0;
  const pos=window.PP_PROTECTION&&(window.PP_PROTECTION.positions||[])[0];
  const iso=new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10),lossesToday=(P.journalTrades||[]).filter(x=>x.iso===iso&&x.pnl<0).length;
  const r=window.PPRailState.railState({
    inTrade:t||null,hasStop:pos?pos.hasStop:null,stopUnknownText:window.SizeWords&&window.SizeWords.market()==='forex'?'stop unknown (no stop information from MetaTrader yet)':null,tradesToday:(today&&today.n)||0,maxTrades:PPLimitText({...(P.dayPlan||{}),notSet:(window.PP_RULES||{}).notSet},'maxTrades',v=>Number(v)||0,0),
    breakLeftSec,lastPnl:ex?ex.pnl:0,lossesToday,checklistNeeded:!window.PP_CK_DONE&&!!(G&&(G.reasons||[]).some(x=>/checklist/i.test(x))),
    atLevel:L&&L.at?L.at:null,dayPnl:(today&&today.pnl)||0});
  // Tell the desk which part of the day this is, so Today can highlight it.
  if(window.PP_RAIL_STATE!==r.state){window.PP_RAIL_STATE=r.state;setTimeout(()=>{try{window.dispatchEvent(new Event('pp-rail'));}catch(e){}},0);}
  const c=railTone[r.tone]||'var(--text-mid)';
  const act=r.action==='checklist'?['Open the checklist',()=>onTab('checklist')]:r.action==='levels'?['See levels',()=>onTab('overview')]:r.action==='journal'?['Review the day',()=>onTab('journal')]:r.action==='trade'?[open?'Hide details':'Details',()=>setOpen(x=>!x)]:null;
  const chip=(l,dir)=>l&&<span title={l.status} style={{whiteSpace:'nowrap',color:'var(--text-mid)'}}><span style={{color:dir==='up'?'var(--green)':'var(--red)'}}>{dir==='up'?'▲':'▼'}</span> {l.label} <span style={v2.mono}>{l.price}</span></span>;
  // 2026-11-18: a replay desk (soak, forex-check) says so across the strip; null on every live desk (replay-banner.js).
  const rp=window.PPReplayNotice?window.PPReplayNotice(window.PP_SNAP):null;
  return <>
    {rp&&<div role="status" data-replay="1" style={{flex:'none',display:'flex',alignItems:'center',gap:10,flexWrap:'wrap',padding:'7px 16px',background:'var(--amber)',color:'#111',fontSize:13.5,fontWeight:600,borderBottom:'2px solid #111'}}><span style={{fontWeight:800,letterSpacing:'.08em',fontSize:11,padding:'2px 8px',borderRadius:999,background:'#111',color:'#fff'}}>REPLAY</span><b style={{fontWeight:800}}>{rp.head}</b><span>· {rp.body}</span></div>}
    <div aria-label="Status Rail" data-state={r.state} style={{flex:'none',display:'flex',alignItems:'center',gap:12,padding:'4px 16px',borderBottom:v2.line,background:'color-mix(in srgb,'+c+' 7%,var(--panel))',fontSize:12.5,flexWrap:'wrap'}}>
      <button onClick={act?act[1]:undefined} style={{all:'unset',cursor:act?'pointer':'default',background:c,color:'#fff',fontWeight:700,fontSize:10.5,letterSpacing:'.08em',padding:'3px 8px',borderRadius:999,flex:'none'}}>{r.label}</button>
      <span style={{color:'var(--text)',flex:'1 1 260px',minWidth:0}}>{r.text}</span>
      {act&&<button onClick={act[1]} style={{...v2.link,background:'none',border:'none',padding:0,cursor:'pointer',fontSize:12,flex:'none'}}>{act[0]}</button>}
      {/* 2026-11-04 Follow the money: the account of your last fill; amber when the app is on a different one. */}
      {TO&&<span title={TO.mismatch?'Your last fill was on this account, not the one the app is reading':'Your last fill was on this account'} style={{flex:'none',fontSize:12,padding:'2px 8px',borderRadius:999,border:'1px solid '+(TO.mismatch?'var(--amber)':'var(--border)'),color:TO.mismatch?'var(--amber)':'var(--text-mid)',fontWeight:TO.mismatch?600:400}}>Trading on: {TO.card||TO.masked}{TO.mismatch?' ⚠':''}</span>}
      {L&&<span style={{display:'flex',gap:12,alignItems:'baseline',flex:'none',fontSize:12}}><span style={v2.k}>{L.root}</span>{chip(L.above,'up')}{chip(L.below,'down')}</span>}
    </div>
    {t&&open&&<V2InTradeOpen t={t} hide={()=>setOpen(false)}/>}
  </>;
}
window.PPStatusRail=PPStatusRail;

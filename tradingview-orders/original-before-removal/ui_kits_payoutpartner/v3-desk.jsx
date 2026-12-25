// ── The desk (2026-11-03) ────────────────────────────────────────────────────
// Today, Review, Rules and Overview are the trader's own desk: every section can
// be hidden from Customize (saved on the server, so it survives reloads), hidden
// ones wait behind one line at the bottom, and sections sit in column groups so
// a wide screen is used. The left panel, Status Rail and safety alarms are not
// part of the desk and can't be hidden.
// 2026-11-04 5 tabs: a tab lists the scopes its blocks came from (overview, today, review...), so a
// section keeps the hide key it had before the move. open makes its sections open as cards.
function PPDesk({tab,scopes,open,customizing,setCustomizing,children}){
  const [hidden,setH]=React.useState(()=>new Set(window.PP_DESK_HIDDEN||[]));
  React.useEffect(()=>{if(!window.PP_LIVE||!window.PPLiveAct||!window.PPLiveAct.getDesk)return;
    window.PPLiveAct.getDesk().then(r=>{window.PP_DESK_HIDDEN=r.hidden||[];setH(new Set(window.PP_DESK_HIDDEN));}).catch(()=>{});},[]);
  const setHidden=(key,h)=>{setH(prev=>{const n=new Set(prev);if(h)n.add(key);else n.delete(key);window.PP_DESK_HIDDEN=[...n];return n;});
    if(window.PP_LIVE&&window.PPLiveAct&&window.PPLiveAct.setDesk)window.PPLiveAct.setDesk(key,h).catch(()=>{});};
  const sc=scopes||[tab];const mine=[...hidden].filter(k=>sc.some(p=>k.indexOf(p+':')===0)).length;
  return <PPDeskCtx.Provider value={{tab,hidden,customizing,setHidden,open}}>
    {customizing&&<div role="status" style={{margin:'8px 0 4px',padding:'8px 12px',borderRadius:8,background:'var(--surface2)',fontSize:12.5}}>Switch off what you don't use on this tab. Nothing is deleted: hidden sections wait at the bottom, and you can switch them back on any time.</div>}
    {children}
    {!customizing&&mine>0&&<div style={{padding:'12px 0 0',borderTop:v2.line,marginTop:8}}><button onClick={()=>setCustomizing(true)} style={{...v2.link,background:'none',border:'none',padding:0,cursor:'pointer',fontSize:12.5}}>{mine} section{mine===1?'':'s'} hidden · Show</button></div>}
  </PPDeskCtx.Provider>;
}
// Blocks moved from another tab keep that tab's hide keys.
function PPDeskScope({tab,children}){const d=React.useContext(PPDeskCtx);return d?<PPDeskCtx.Provider value={{...d,tab}}>{children}</PPDeskCtx.Provider>:children;}
// Column groups: as many columns as fit (minimum width `min`), one under another on a narrow screen.
function PPDeskGrid({min=340,children}){return <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min('+min+'px,100%),1fr))',gap:'0 32px',alignItems:'start'}}>{children}</div>;}
function PPDeskGroup({id,title,hint,now,full,children}){
  React.useContext(PPDeskCtx); // re-render with the desk, so an all-hidden group folds away
  const ref=React.useRef(null);const [empty,setEmpty]=React.useState(false);
  React.useLayoutEffect(()=>{const e=!!ref.current&&ref.current.childElementCount===0;if(e!==empty)setEmpty(e);});
  return <section data-group={id} aria-label={title} style={{gridColumn:full?'1/-1':undefined,minWidth:0,display:empty?'none':'block'}}>
    <div style={{display:'flex',alignItems:'baseline',gap:8,padding:'16px 0 4px',borderBottom:'2px solid '+(now?'var(--accent)':'var(--border)')}}>
      <span style={{fontSize:11,fontWeight:700,letterSpacing:'.08em',textTransform:'uppercase',color:now?'var(--accent)':'var(--text-mid)'}}>{title}</span>
      {now&&<span style={{fontSize:10,fontWeight:700,letterSpacing:'.06em',color:'var(--accent-active-text, #fff)',background:'var(--accent)',borderRadius:999,padding:'1px 8px'}}>NOW</span>}
      {hint&&<span style={{...v2.k,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',minWidth:0}}>{hint}</span>}</div>
    <div ref={ref}>{children}</div></section>;
}
// Which part of the day the Status Rail says the trader is in. Highlights a group, never moves one.
function usePPPhase(){
  const [s,setS]=React.useState(window.PP_RAIL_STATE||null);
  React.useEffect(()=>{const on=()=>setS(window.PP_RAIL_STATE||null);window.addEventListener('pp-rail',on);return()=>window.removeEventListener('pp-rail',on);},[]);
  return s==='IN_TRADE'?'during':(s==='BREAK'||s==='DONE')?'after':'before';
}
// Rules: today against your rules, one card per limit with what's used.
function PPRuleSheet({today}){
  const [,tick]=React.useState(0);React.useEffect(()=>{const i=setInterval(()=>tick(x=>x+1),1000);return()=>clearInterval(i);},[]);
  const P=(window.PP&&window.PP.dayPlan)||{},R=window.PP_RULES||{},ex=window.PP_SNAP&&window.PP_SNAP.lastExit;
  // The numbers come from the Rulebook's active style (Standard or Scalper), so the
  // sheet can never disagree with it; the day plan is the fallback before it loads.
  const rb=window.PP_RULEBOOK_LIVE,st=rb&&rb.styles&&rb.styles[rb.activeStyle];
  const fv=k=>{const x=st&&(st.fields||[]).find(f=>f.field===k);return x?x.value:undefined;};
  const dayStop=R.cloudRulebook?P.dayStop:(fv('dayStopUsd')??P.dayStop),maxTrades=fv('tradesPerDay')??P.maxTrades,perTrade=fv('perTradeStopUsd')??P.perTradeMaxLoss;
  const breakMin=fv('breakMinutes')??R.cooldownMinutes??15,lossOnly=!!fv('breakAfterLossOnly');
  const pnl=(today&&today.pnl)||0,n=(today&&today.n)||P.trades||0,used=Math.max(0,-pnl);
  const usd=v=>'$'+Math.round(Number(v)||0).toLocaleString('en-US');
  const onBreak=ex&&ex.at&&(!lossOnly||Number(ex.pnl)<0),left=onBreak?breakMin*60-(Date.now()-Number(ex.at))/1000:0;
  // A rule the trader has not set reads "not set", never its off value (PPLimitText, defaults.js).
  const lt=(k,v,fmt)=>PPLimitText({notSet:R.notSet,[k]:v},k,fmt),tradesNS=lt('maxTrades',maxTrades)==='not set',dayNS=lt('dayStop',dayStop)==='not set',perNS=lt('perTradeMaxLoss',perTrade)==='not set';
  const stopsLeft=dayStop>0&&!dayNS&&perTrade>0&&!perNS?Math.max(0,Math.floor((dayStop-used)/perTrade)):null;
  const mmss=x=>Math.floor(x/60)+':'+String(Math.floor(x%60)).padStart(2,'0');
  const root=(window.PP_LEVELS&&window.PP_LEVELS.root)||window.PP_CHART_ROOT||window.SizeWords.defaultSymbol();
  const cards=[
    dayStop>0&&dayNS&&['Day stop','not set','used '+usd(used),'grey'],
    dayStop>0&&!dayNS&&['Day stop',usd(dayStop),'used '+usd(used),used>=dayStop?'red':used>=dayStop*0.75?'amber':'green'],
    maxTrades&&tradesNS&&['Trades',String(n),'limit not set','grey'],
    maxTrades&&!tradesNS&&['Trades',n+' of '+maxTrades,n>maxTrades?'past the limit':n===maxTrades?'day complete':(maxTrades-n)+' left',n>=maxTrades?'red':maxTrades-n===1?'amber':'green'],
    P.sizeCap&&['Size cap',PPLimitText(P,'sizeCap'),PPLimitText(P,'sizeCap',()=>window.SizeWords.plural()+' per entry',''),'grey'],
    perTrade>0&&perNS&&['Per-trade loss','not set','per trade','grey'],
    perTrade>0&&!perNS&&['Per-trade loss',usd(perTrade),stopsLeft!=null?stopsLeft+' full stop'+(stopsLeft===1?'':'s')+' left today':'per trade',stopsLeft===0?'red':stopsLeft===1?'amber':'grey'],
    ['Break',lt('cooldownMinutes',breakMin,v=>v+' min'),left>0?'on break · '+mmss(left)+' left':lt('cooldownMinutes',breakMin,()=>lossOnly?'after a loss':'after every trade',''),left>0?'amber':'grey'],
    R.oneInstrumentPerDay&&['One instrument',root,'today only','grey'],
  ].filter(Boolean);
  const style=rb&&rb.activeStyle?(rb.activeStyle==='scalper'?'Scalper':'Standard')+' rules':null;
  return <section aria-label="Today against your rules" style={{margin:'4px 0 12px'}}>
    <div style={{display:'flex',gap:8,alignItems:'baseline',margin:'4px 0 8px'}}><span style={{fontSize:11,fontWeight:700,letterSpacing:'.08em',textTransform:'uppercase',color:'var(--text-mid)'}}>Today against your rules</span>{style&&<span style={v2.k}>{style}, from your Rulebook</span>}</div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(150px,1fr))',gap:8}}>
      {cards.map(([k,v,u,t])=><div key={k} style={{background:'var(--surface)',border:'1px solid var(--border)',borderTop:'3px solid '+(ppDotC[t]||'var(--border)'),borderRadius:'var(--radius-tile, 8px)',padding:'8px 12px'}}>
        <div style={v2.k}>{k}</div><div style={{...v2.mono,fontSize:18,fontWeight:600,margin:'2px 0'}}>{v}</div><div style={{fontSize:12,color:t==='red'?'var(--red)':t==='amber'?'var(--amber)':'var(--text-mid)'}}>{u}</div></div>)}
    </div></section>;
}
Object.assign(window,{PPDesk,PPDeskScope,PPDeskGrid,PPDeskGroup,usePPPhase,PPRuleSheet});

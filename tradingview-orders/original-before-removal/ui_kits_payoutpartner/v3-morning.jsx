// ── Morning recap (2026-11-03) ───────────────────────────────────────────────
// The classic "yesterday" pop-up, in V3: once per trading day per account, on
// first open. Last traded day's numbers, the one fix for today, a starting size,
// the last two exits, a plain read on today, and the quote of the day. A new
// trader with no past day gets a short welcome instead. "Start my day" puts the
// one fix in the Session Thread so it stays in view.
const mrMoney=v=>(v<0?'−$':'+$')+Math.abs(Math.round(v)).toLocaleString('en-US');
const mrTime=ms=>ms?new Date(ms).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Kolkata'}):'—';
const mrPx=v=>typeof v==='number'&&v>0?v.toFixed(2):'—';
const mrStat=(r,k)=>{const s=(r.stats||[]).find(x=>x.k===k);return s?s.v:null;};
const mrMove=on=>(on.root||window.SizeWords.defaultSymbol())+' '+(on.move>0?'up '+Math.round(on.move)+' pts':on.move<0?'down '+Math.round(-on.move)+' pts':'flat')+', '+Math.round(on.range)+'-pt range';
const mrKey=(slot,today)=>'pp.morning.'+(slot||'none')+'.'+today;

function PPMorningRecap(){
  const [d,setD]=React.useState(null);
  React.useEffect(()=>{let tries=0;const ask=()=>{
    // Wait for the live server, and never stack on top of the first-run data folder question.
    const blocked=document.querySelector('[aria-label="Choose where to keep your data"]');
    if(blocked||!window.PP_LIVE||!window.PPLiveAct||!window.PPLiveAct.getMorningRecap){if(tries++<40)setTimeout(ask,1500);return;}
    window.PPLiveAct.getMorningRecap().then(r=>{const rc=r&&r.recap;if(!rc)return;
      let seen=false;try{seen=localStorage.getItem(mrKey(r.slot,rc.today))==='1';}catch(e){}
      if(!seen)setD({slot:r.slot,r:rc});}).catch(()=>{if(tries++<40)setTimeout(ask,1500);});};
    setTimeout(ask,2500);},[]);
  const [more,setMore]=React.useState(false);const [root,setRoot]=React.useState(null);const [rootMsg,setRootMsg]=React.useState(null);
  if(!d)return null;
  const r=d.r;
  // 2026-11-03: which instrument today. Orders come from TradingView, so the trader says it here.
  const curRoot=root||r.root||window.SizeWords.defaultSymbol();
  const pickRoot=x=>{setRootMsg(null);window.PPLiveAct.setTradingRoot(x).then(v=>{setRoot(v.root);return window.PPLiveAct.getMorningRecap();}).then(n=>{if(n&&n.recap)setD(p=>Object.assign({},p,{r:n.recap}));}).catch(e=>setRootMsg(e.message));};
  const rootPick=r.root&&<div style={{display:'flex',alignItems:'center',gap:4,flexWrap:'wrap'}}><span>Trading</span>{window.SizeWords.defaultSymbols().map(x=><button key={x} onClick={()=>pickRoot(x)} style={{...v2.chip,padding:'2px 8px',fontWeight:x===curRoot?600:400,borderColor:x===curRoot?'var(--accent)':undefined}}>{x}</button>)}<span style={{...v2.k}}>one instrument today</span>{rootMsg&&<span style={{...v2.k,color:'var(--amber)'}}>{rootMsg}</span>}</div>;
  const close=start=>{try{localStorage.setItem(mrKey(d.slot,r.today),'1');}catch(e){}
    if(start&&r.kind==='recap'&&r.focus&&window.PPThread)window.PPThread({id:'morning-'+r.today,title:"Today's one fix: "+r.focus.text,tone:'info'});
    setD(null);};
  const sec=t=><div style={{...v2.k,marginTop:12,marginBottom:4}}>{t}</div>;
  const vc=r.verdict==='Clean process'?'var(--green)':r.verdict==='Process broke'?'var(--red)':'var(--amber)';
  const quote=<div style={{marginTop:12,paddingTop:12,borderTop:v2.line}}><div style={{fontSize:13.5,fontStyle:'italic',lineHeight:1.5}}>“{r.quote.text}”</div><div style={{...v2.k,marginTop:3}}>— {r.quote.src}</div>{r.quote.follow&&<div style={{fontSize:12.5,marginTop:4,lineHeight:1.45}}><b>How to follow it today:</b> {r.quote.follow}</div>}</div>;
  // 2026-11-03: overnight, what price did while you were away.
  const on=r.overnight;
  const overnight=on&&<>{sec('Overnight, while you were away')}
    {on.available?<>
      <div style={{fontSize:13,lineHeight:1.5}}>{on.summary}</div>
      {on.sessions.length>0&&<div style={{display:'flex',gap:16,flexWrap:'wrap',marginTop:4}}>{on.sessions.map(s=><span key={s.name} style={{fontSize:12.5}}><b>{s.name}</b> <span style={v2.mono}>{s.low}–{s.high}</span> <span style={{...v2.mono,color:s.move<0?'var(--red)':'var(--green)'}}>{s.move>0?'+':''}{Math.round(s.move)} pts</span></span>)}</div>}
      <div style={{...v2.k,marginTop:4,lineHeight:1.45}}>{on.setups.length?'Setups that formed: '+on.setups.map(s=>s.name+' '+s.direction.toLowerCase()+' at '+s.at).join(', ')+'. Check whether they still hold before you trade.':'No Playbook D or A setup formed overnight.'}</div>
    </>:<div style={{...v2.k,lineHeight:1.45}}>{on.reason}</div>}</>;
  const primary={...v2.chip,background:'var(--accent)',borderColor:'var(--accent)',color:'var(--accent-active-text, #fff)',fontWeight:600};
  return <div style={{position:'fixed',inset:0,zIndex:110,background:'color-mix(in srgb,var(--bg) 70%,transparent)',display:'grid',placeItems:'center'}}>
    <div role="dialog" aria-label="Morning recap" style={{width:'min(520px,94vw)',boxSizing:'border-box',maxHeight:'90vh',overflow:'auto',background:'var(--surface)',border:'1px solid var(--border2)',borderRadius:'var(--radius-card)',boxShadow:'var(--shadow-3)',padding:'16px 20px'}}>
      {r.kind==='welcome'?<>
        <div style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:18}}>Good morning, and welcome</div>
        <div style={{fontSize:13.5,lineHeight:1.5,marginTop:8}}>Today: follow your rules, take a break after every trade, and stop at your day stop.</div>
        {rootPick&&<div style={{fontSize:13.5,marginTop:8}}>{rootPick}</div>}
        {on&&on.available&&<div style={{fontSize:13.5,marginTop:4}}>Overnight: {mrMove(on)}.</div>}
        {quote}
        <div style={{display:'flex',justifyContent:'flex-end',marginTop:12}}><button onClick={()=>close(false)} style={primary}>Start my day</button></div>
      </>:<>
        {/* 2026-11-03 (Anoop: "keep the morning recap short and simple"): the essentials first, the rest behind Show details. */}
        <div style={{display:'flex',alignItems:'baseline',gap:8,flexWrap:'wrap'}}>
          <div style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:18,flex:1}}>Good morning</div>
          <span style={{fontSize:12,fontWeight:600,color:vc,border:'1px solid '+vc,borderRadius:999,padding:'2px 8px'}}>{r.verdict}</span>
        </div>
        <div style={{...v2.k,marginTop:4}}>{r.dow?r.dow+' ':''}{r.date}: <span style={{...v2.mono,color:mrStat(r,'P&L')<0?'var(--red)':'var(--green)'}}>{mrMoney(mrStat(r,'P&L')||0)}</span> · {mrStat(r,'Trades')} trade{mrStat(r,'Trades')===1?'':'s'} · discipline {mrStat(r,'Discipline')}</div>
        <div style={{marginTop:12,padding:'8px 12px',borderLeft:'3px solid var(--amber)',background:'var(--amber-tint, color-mix(in srgb,var(--amber) 10%,transparent))',borderRadius:6}}>
          <div style={{...v2.k,color:'var(--amber)'}}>Today's one fix</div>
          <div style={{fontSize:14,lineHeight:1.45,marginTop:3}}>{r.focus.text}</div>
        </div>
        <div style={{display:'grid',gap:4,marginTop:12,fontSize:13.5}}>
          {rootPick}
          <div><b>Start at {r.size.size==null?'2':r.size.size} {window.SizeWords.plural()}.</b></div>
          {on&&on.available&&<div>Overnight: {mrMove(on)}{on.setups.length?' · '+on.setups.length+' setup'+(on.setups.length===1?'':'s')+' formed':''}.</div>}
        </div>
        <div style={{marginTop:12,paddingTop:8,borderTop:v2.line}}><span style={{fontSize:13.5,fontStyle:'italic'}}>“{r.quote.text}”</span> <span style={v2.k}>— {r.quote.src}</span>{r.quote.follow&&<div style={{fontSize:12.5,marginTop:4,color:'var(--text-mid)'}}>{r.quote.follow}</div>}</div>
        <button onClick={()=>setMore(x=>!x)} style={{...v2.link,background:'none',border:'none',padding:0,marginTop:8,cursor:'pointer',fontSize:12}}>{more?'Hide details':'Show details'}</button>
        {more&&<div style={{marginTop:4}}>
        <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:8,marginTop:12}}>{r.stats.map(s=><div key={s.k}><div style={v2.k}>{s.k}</div><div style={{...v2.mono,fontSize:14,color:s.money?(s.v<0?'var(--red)':'var(--green)'):undefined}}>{s.money?mrMoney(s.v):s.v}</div></div>)}</div>
        {sec("Today's starting size")}
        <div style={{display:'flex',gap:12,alignItems:'center'}}><div style={{...v2.mono,fontSize:26,fontWeight:600}}>{r.size.size==null?'—':r.size.size}</div><div style={{fontSize:13,lineHeight:1.45,color:'var(--text-mid)'}}>{r.size.text}</div></div>
        {overnight}
        {r.last.length>0&&<>{sec('Last 2 trades, to compare with today’s price')}
          {r.last.map((t,i)=><div key={i} style={{display:'flex',gap:8,fontSize:13,padding:'3px 0',flexWrap:'wrap'}}>
            <b style={{minWidth:44,color:t.side==='LONG'?'var(--green)':'var(--red)'}}>{t.side||'?'}</b>
            <span style={v2.mono}>{mrPx(t.ep)} → <b>{mrPx(t.xp)}</b>{t.mp!=null?' ('+(t.mp>0?'+':'')+t.mp+' pts)':''}</span>
            <span style={{...v2.k,flex:1}}>exit {mrTime(t.x)} IST{t.size?' · '+t.size+' lots':''}</span>
            <span style={{...v2.mono,color:t.pnl<0?'var(--red)':'var(--green)'}}>{mrMoney(t.pnl)}</span></div>)}</>}
        {sec("Today's read")}
        <div style={{fontSize:13,lineHeight:1.55}}>{r.read}</div>
        {r.wrong.length>0&&<>{sec('What went wrong')}<ul style={{margin:0,paddingLeft:16,fontSize:12.5,lineHeight:1.5,color:'var(--text-mid)'}}>{r.wrong.map((t,i)=><li key={i}>{t}</li>)}</ul></>}
        {r.right.length>0&&<>{sec('What went right, keep doing this')}<ul style={{margin:0,paddingLeft:16,fontSize:12.5,lineHeight:1.5,color:'var(--green)'}}>{r.right.map((t,i)=><li key={i}>{t}</li>)}</ul></>}
        </div>}
        <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:12}}>
          <button onClick={()=>close(false)} style={v2.chip}>Skip</button>
          <button onClick={()=>close(true)} style={primary}>Start my day</button>
        </div>
      </>}
    </div>
  </div>;
}
(function mount(){const el=document.createElement('div');el.id='pp-morning-recap';document.body.appendChild(el);ReactDOM.createRoot(el).render(<PPMorningRecap/>);})();

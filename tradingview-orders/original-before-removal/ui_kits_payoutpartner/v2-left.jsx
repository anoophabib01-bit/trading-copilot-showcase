// v2 left panel (same 290px): cushion · since last exit · Today / Account / No-trade rows · Maru · actions
function VRow({label,value,valueColor,sub,tone,open,onToggle,children}){
  return <div style={{borderTop:v2.line}}>
    <button onClick={onToggle} aria-expanded={open} style={{display:'grid',gridTemplateColumns:'1fr auto 12px',alignItems:'center',gap:8,width:'100%',padding:'12px 0',background:'none',border:'none',color:'var(--text)',fontFamily:'inherit',cursor:'pointer',textAlign:'left'}}>
      <span style={{fontSize:13,fontWeight:600,display:'flex',alignItems:'center',gap:8}}>{label}</span><span style={{...v2.mono,fontSize:13,fontWeight:600,color:valueColor||'var(--text)'}}>{value}</span><span style={{color:'var(--text-dim)',transform:open?'rotate(90deg)':'none',transition:'transform .15s'}}>›</span>
      {sub&&!open&&<span style={{gridColumn:'1/-1',fontSize:11.5,color:tone==='alert'?'var(--red)':'var(--text-dim)',marginTop:-4}}>{sub}</span>}</button>
    {open&&<div style={{padding:'0 0 12px'}}>{children}</div>}</div>;}
function VKV({k,v,c,ctl}){return <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,padding:'4px 0',fontSize:12.5}}><span style={{color:'var(--text-mid)'}}>{k}</span>{ctl||<span style={{...v2.mono,color:c||'var(--text)'}}>{v}</span>}</div>;}
function VStep({v,dec,inc,label}){const b={width:22,height:22,borderRadius:'var(--radius-tile)',border:v2.line,background:'var(--surface)',color:'var(--text-mid)',cursor:'pointer',fontFamily:'inherit',padding:0};return <span style={{display:'inline-flex',alignItems:'center',gap:4}}><button aria-label={'Lower '+label} onClick={dec} style={b}>−</button><span style={{...v2.mono,minWidth:42,textAlign:'center',fontSize:12.5}}>{v}</span><button aria-label={'Raise '+label} onClick={inc} style={b}>+</button></span>;}
// Minutes left in the break after the last exit, from the rules. 0 when clear.
function ppBreakLeft(){const ex=window.PP_SNAP&&window.PP_SNAP.lastExit;const at=ex&&Number(ex.at);if(!at)return 0;
  const left=((window.PP_RULES||{}).cooldownMinutes??15)*60000-(Date.now()-at);return left>0?Math.ceil(left/60000):0;}
// Warn only: the share of total profit that came from the best day, on the active firm rules.
function ppConsistencyLine(){const c=PP.insights&&PP.insights.consistency;if(!c)return null;if(c.noGreenDay)return 'Consistency — no green day yet';return 'Consistency '+(c.pct==null?'—':c.pct+'%')+' of '+c.limit+'% · best day $'+c.best.toLocaleString('en-US');}
// 2026-11-20: the bottom status line was removed: it repeated Today and printed the size cap against a fixed 6.
const PP_LEFT_DEFAULT=['mode','cushion','exit','today','payout','account','news'];
const PP_LEFT_NAMES={mode:'You / Partner',cushion:'Cushion to floor',exit:'Since your last exit',today:'Today',payout:'Payout',account:'Account',news:'No-trade windows'};
// 2026-11-20 Anoop: the panel keeps this one order; the Arrange option was removed, and an order saved by it is ignored.
function ppLeftOrder(){return PP_LEFT_DEFAULT.slice();}
function V2Left({acct,stage,state,today,onEndSession,onEndDay,onMarkExit,onAccountAction,onNewsChart,hidden,who='YOU',setWho,feed,guards,server}){
  // PP.terms is only filled for accounts with a saved target, so a new install has none.
  const terms=PP.terms[acct.size]||PP.terms['50K']||{start:0,target:0,dayCap:0};const P=PP.dayPlan;
  // Warn only: the firm's consistency rule counts this day's profit, nothing here stops a trade.
  const capped=stage!=='FUNDED'&&terms.dayCap!=null,overCap=capped&&today&&today.pnl>terms.dayCap;
  const L=!!window.PP_LIVE;
  const breached=L?(acct&&acct.stage==='BREACHED'):(state==='breached');
  const empty=!L&&state==='empty';
  const bal=L?(acct&&acct.balance!=null?acct.balance:terms.start):(empty?terms.start:state==='near'?48730:breached?47960:acct.balance);
  const floor=L?(acct&&acct.floor!=null?acct.floor:(terms.start-2000)):(empty?terms.start-2000:48420);
  const cushion=bal-floor;const belowFloor=L&&!breached&&cushion<0;
  const [open,setOpen]=React.useState(null);const tg=k=>setOpen(open===k?null:k);
  const order=ppLeftOrder();
  const csvRef=React.useRef(null);
  // 2026-11-20: upload a broker CSV from the panel (the same import as the Journal's); futures desks only.
  const csvOk=L&&!(window.__ppMarket&&window.__ppMarket.features&&window.__ppMarket.features.csvImport===false);
  const csvPick=e=>{const f=e.target.files&&e.target.files[0];e.target.value='';if(!f)return;const say=window.PPNotify||(()=>{});
    if(f.size>8*1024*1024){say('⚠ That file is over 8 MB; a broker CSV is much smaller.','warn');return;}
    f.text().then(t=>window.PPLiveAct.csvImport(t)).then(r=>{if(r&&r.ok){const days=r.perDay||[];const n=days.reduce((a,d)=>a+(d.n||0),0);const net=days.reduce((a,d)=>a+(d.net||0),0);say('CSV imported: '+days.length+' day'+(days.length===1?'':'s')+', '+n+' trade'+(n===1?'':'s')+', net '+(net<0?'−$':'$')+Math.abs(Math.round(net))+(r.duplicatesDropped?' ('+r.duplicatesDropped+' already filed, skipped)':''));}else say('⚠ Import failed: '+(r&&r.error||'unknown'),'warn');}).catch(err=>say('⚠ Import failed: '+err.message,'warn'));};
  const X=PP.lastExit;
  const SEC={
    mode:<>
    {!window.PP_CLOUD&&<div data-tour="who" title={who==='PARTNER'?'PARTNER: the app proposes tickets; nothing is sent without your click.':'YOU: you place every trade.'} style={{display:'flex',alignItems:'center',gap:8,flexShrink:0,marginBottom:12}}><VSeg options={['YOU','PARTNER']} value={who} onChange={setWho||(()=>{})} size={11}/><span style={{...v2.k,fontSize:10.5,lineHeight:1.2}}>{who==='PARTNER'?'tickets need your click':'you place trades'}</span></div>}
    {L&&<PPControlLine/>}
    {L&&ppBreakLeft()>0&&<div role="status" style={{...v2.k,color:'var(--amber)',fontWeight:600,marginBottom:8}}>Break: {ppBreakLeft()} min left before the next entry</div>}
    </>,
    cushion:<>
    <div style={v2.k}>Cushion to floor</div>
    <div style={{...v2.mono,fontSize:32,fontWeight:600,lineHeight:1.1,marginTop:2,color:breached||belowFloor?'var(--red)':cushion<500?'var(--amber)':'var(--text)'}}>{state==='loading'?'—':fmt(belowFloor?Math.round(cushion):Math.max(cushion,0))}</div>
    <div style={{height:4,background:'var(--surface3)',borderRadius:4,marginTop:8,overflow:'hidden',flexShrink:0}}><div style={{width:Math.max(0,Math.min(100,cushion/20))+'%',height:'100%',background:breached?'var(--red)':cushion<500?'var(--amber)':'var(--green)'}}></div></div>
    <div style={{...v2.k,marginTop:4}}>{breached?'Breached · read-only':belowFloor?'Below the floor · check your broker':cushion<500?'Close to floor · smallest size':(L&&P.buffer?'of '+fmt(P.buffer)+' EOD drawdown':'of $2,000 EOD drawdown')}</div>
    {state==='corrected'&&<div style={{...v2.k,marginTop:8,color:'var(--text-mid)'}}>✎ Balance corrected from the ledger ($50,460 → $50,420).</div>}
    </>,
    exit:<>
    <div data-tour="last-exit" style={{marginTop:16,padding:'8px 0 8px 12px',borderLeft:'2px solid var(--accent)',flexShrink:0}}>
      <div style={{fontSize:10.5,fontWeight:700,letterSpacing:'.08em',textTransform:'uppercase',color:'var(--text-dim)'}}>Since your last exit</div>
      {empty?<div style={{fontSize:12.5,color:'var(--text-dim)',marginTop:4}}>No reading yet — nothing has closed.</div>:X.root?<>
      {/* 2026-11-20 Anoop: short and clean. Instrument, side and price; when and the P&L; the live read only on the exit day (the full read is in Market > Since your last exit). */}
      <div style={{display:'flex',alignItems:'baseline',gap:8,marginTop:4}}><span style={{fontSize:13.5,fontWeight:700}}>{X.root} {X.side==='SHORT'?'short':'long'}</span><span style={{...v2.mono,fontSize:13}}>{window.SizeWords?window.SizeWords.price(X.price):X.price}</span></div>
      <div style={{display:'flex',gap:8,marginTop:2,fontSize:12,...v2.mono}}><span style={{color:'var(--text-dim)'}}>{X.when}</span>{X.pnl!=null&&<span style={{fontWeight:600,color:X.pnl<0?'var(--red)':'var(--green)'}}>{(X.pnl<0?'−$':'+$')+Math.abs(X.pnl)}</span>}</div>
      {X.sameDay&&X.money&&<div style={{fontSize:12,color:'var(--text-mid)',marginTop:4,lineHeight:1.4,display:'-webkit-box',WebkitLineClamp:2,WebkitBoxOrient:'vertical',overflow:'hidden'}}>{X.money}</div>}
      </>:<>
      <div style={{fontSize:13.5,fontWeight:700,lineHeight:1.35,marginTop:4}}>{X.verdict} <span style={{fontWeight:400,color:'var(--text-mid)'}}>{X.score}</span></div>
      <div style={{fontSize:12,color:'var(--text-mid)',marginTop:3,...v2.mono}}>{X.detail}</div>
      {X.money&&<div style={{fontSize:12,fontWeight:600,marginTop:3,...v2.mono}}>{X.money}</div>}
      </>}
      {!empty&&<>
      {(window.PP_EXIT_SERVER||window.ppFeedName()!=='TradingView')
        ? X.price==null?null:<button onClick={()=>{try{navigator.clipboard.writeText(String(X.price));}catch(e){}window.PPNotify&&window.PPNotify('Exit price '+X.price+' copied.');}} title="It is also on your Levels as Last exit" style={{...v2.link,marginTop:4,fontSize:12}}>Copy exit price</button>
        : <button onClick={onMarkExit} style={{...v2.link,marginTop:4,fontSize:12}}>📍 Mark exit on chart</button>}</>}
    </div>
    </>,
    today:<>
    <div style={{display:'flex',alignItems:'center',gap:12,padding:'12px 0',borderTop:v2.line,flexShrink:0}}>
      <span className={empty?'':'maru-live'} style={{display:'inline-block'}}><Maru pnl={empty?0:today.pnl} peak={empty?0:today.peak} trough={empty?0:today.trough} height={58} elder={empty} live={!empty}/></span>
      <div><div style={v2.k}>Today</div><div style={{...v2.mono,fontSize:19,fontWeight:600,color:empty?'var(--text-dim)':pc(today.pnl)}}>{empty?'$0':fmtS(today.pnl)}</div><div style={v2.k}>{empty?'No trades yet':PPLimitText(P,'maxTrades',v=>today.n+' of '+v+' trades',today.n+' trades')}</div></div></div>
    </>,
    payout:<>
    {L&&PP.clock&&<div style={{padding:'8px 0',borderTop:v2.line,flexShrink:0}}><div style={v2.k}>Payout</div><div style={{fontSize:13}}><b>{PP.clock.you.days==null?'No date as you trade':PP.clock.you.days===0?'Reached':'~'+PP.clock.you.days+' days'}</b>{PP.clock.rules.days!=null&&PP.clock.rules.days>0?<span style={v2.k}> · Rules-you ~{PP.clock.rules.days}</span>:null}</div></div>}
    </>,
    account:<>
    <VRow label="Account" value={fmt(bal)} sub={<>{overCap?'Over the day cap: this day can fail consistency':'Floor '+fmt(floor)+' · target '+fmt(terms.target)}{ppConsistencyLine()&&<span style={{display:'block'}}>{ppConsistencyLine()}</span>}</>} open={open==='acct'} onToggle={()=>tg('acct')}>
      <VKV k="Balance" v={fmt(bal)}/><VKV k={stage==='FUNDED'?'Hard floor':'DD floor'} v={fmt(floor)}/><VKV k="Target" v={fmt(terms.target)} c="var(--green)"/><VKV k="Day cap" v={capped?(overCap?'Over by '+fmt(today.pnl-terms.dayCap):fmt(terms.dayCap-Math.max(0,today.pnl))+' left of '+fmt(terms.dayCap)):'—'} c={overCap?'var(--red)':undefined}/><VKV k="Day stop" v={L?(P.dayStop!=null?"−$"+P.dayStop:"—"):"−$300"} c="var(--red)"/>
      {stage==='FUNDED'&&<><VKV k="Buffer" v={fmt(Math.max(0,bal-terms.start))}/><VKV k="Next payout" v={fmt(terms.start+2000)}/></>}
      <div style={{...v2.k,margin:'8px 0 4px'}}>Acts on {acct.name} (slot {acct.slot})</div>
      <div style={{display:'flex',gap:4,flexWrap:'wrap'}}>{((acct&&acct.stage)==='PRACTICE'?[]:stage==='FUNDED'?[['First payout','ok'],['Funded breached','bad']]:[['Cleared → Funded','ok'],['Eval breached','bad']]).map(([l,t])=><button key={l} onClick={()=>onAccountAction(l)} style={{...v2.chip,height:28,fontSize:11.5,color:t==='bad'?'var(--red)':'var(--text)',borderColor:t==='bad'?'color-mix(in srgb,var(--red) 50%,transparent)':'var(--border)'}}>{l}</button>)}</div>
    </VRow>
    </>,
    news:<>
    <VRow label="No-trade windows" value={window.PP_LIVE?(PP.nextNews?PP.nextNews.time:"—"):"19:30"} valueColor="var(--red)" sub={window.PP_LIVE?(window.PP_NEWS_CAL&&window.PP_NEWS_CAL.known===false?window.PP_NEWS_CAL.reason+' · check ForexFactory':PP.nextNews?(PP.nextNews.title+(PP.nextNews.today?" today":" · "+PP.nextNews.date)+" · in "+PP.nextNews.inMin+" min"):"No red-folder news left this week"):"CB Consumer Confidence today · 6 more this week"} open={open==='news'} onToggle={()=>tg('news')}>
      <div style={{display:'flex',gap:12,marginBottom:8}}><button onClick={()=>{if(window.PP_LIVE&&window.PPLiveAct){window.PPLiveAct.refreshNews();window.PPNotify&&window.PPNotify('Refreshing the economic calendar…');}}} style={{...v2.link,fontSize:12}}>↻ Refresh</button>{window.ppFeedName()==='TradingView'&&<button onClick={onNewsChart} style={{...v2.link,fontSize:12}}>📍 Mark on chart</button>}</div>
      {PP.news.map(d=><div key={d.day} style={{marginBottom:8,opacity:d.past?.45:1}}><div style={{fontSize:10.5,fontWeight:700,letterSpacing:'.08em',textTransform:'uppercase',color:d.today?'var(--text)':'var(--text-dim)'}}>{d.day}{d.today?' · today':''}</div>
        {d.items.length?d.items.map(([n,t])=><div key={n} style={{display:'flex',justifyContent:'space-between',fontSize:12,padding:'3px 0',color:d.today?'var(--red)':'var(--text-mid)'}}><span>{n}</span><span style={v2.mono}>{t}</span></div>):<div style={{fontSize:12,color:'var(--text-dim)',padding:'3px 0'}}>Clear — not permission to trade</div>}</div>)}
    </VRow>
    </>,
  };
  if(hidden) return null;
  return <aside data-tour="left" style={{width:290,flex:'none',background:'var(--panel)',borderRight:v2.line,display:'flex',flexDirection:'column',padding:'16px 16px 0',overflow:'auto',minHeight:0}}>
    {order.map(k=>SEC[k]==null?null:<React.Fragment key={k}>{SEC[k]}</React.Fragment>)}
    <span style={{flex:1,minHeight:12}}></span>
    <button data-tour="end" disabled={breached} onClick={onEndSession} style={{height:40,flexShrink:0,borderRadius:'var(--radius-btn)',border:'none',background:'var(--accent)',color:'var(--accent-active-text)',fontFamily:'inherit',fontWeight:600,fontSize:13,cursor:'pointer',opacity:breached?.4:1}}>■ End session</button>
    <button disabled={breached} onClick={onEndDay} style={{...v2.link,flexShrink:0,marginTop:8,alignSelf:'center',opacity:breached?.4:1}}>📁 End day &amp; save snapshot</button>
    {csvOk&&<><input ref={csvRef} type="file" accept=".csv,text/csv" onChange={csvPick} style={{display:'none'}}/><button onClick={()=>csvRef.current&&csvRef.current.click()} title="Your broker's trade export (CSV). Trades already filed are skipped." style={{...v2.link,flexShrink:0,marginTop:"var(--sp-4)",alignSelf:"center",fontSize:12}}>⬆ Upload trades (CSV)</button></>}
  {L&&<div style={{position:'sticky',bottom:0,flex:'none',display:'flex',alignItems:'center',height:30,margin:'8px -18px 0',padding:'0 16px',background:'var(--panel)',borderTop:v2.line}}><PPSessionClock/></div>}</aside>;}
Object.assign(window,{V2Left,VRow,VKV,VStep,ppLeftOrder,PP_LEFT_DEFAULT});
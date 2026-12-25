// Clean workspace — 3 tabs (Today · Review · Accounts). Reuses data + chart helpers from the original kit.
const cl={
  sec:{padding:'20px 0',borderBottom:'1px solid var(--border)'},
  h:{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:17,margin:0,color:'var(--text)'},
  sub:{fontSize:12.5,color:'var(--text-dim)',marginTop:3},
  k:{fontSize:11.5,color:'var(--text-dim)'},
  num:{fontFamily:'var(--font-mono)',fontVariantNumeric:'tabular-nums',fontWeight:600},
  quiet:{background:'none',border:'none',padding:0,color:'var(--text-mid)',fontFamily:'inherit',fontSize:12.5,cursor:'pointer',textDecoration:'underline',textDecorationColor:'var(--border2)',textUnderlineOffset:3}
};
const pc=v=>v>0?'var(--green)':v<0?'var(--red)':'var(--text-dim)';
function Sec({title,sub,aside,children,last}){return <section style={{...cl.sec,...(last?{borderBottom:'none'}:{})}}>
  {(title||aside)&&<div style={{display:'flex',alignItems:'flex-end',justifyContent:'space-between',gap:12,marginBottom:12}}><div>{title&&<h3 style={cl.h}>{title}</h3>}{sub&&<div style={cl.sub}>{sub}</div>}</div>{aside}</div>}
  {children}</section>;}
function Figure({label,value,color,size=20}){return <div style={{minWidth:0}}><div style={cl.k}>{label}</div><div style={{...cl.num,fontSize:size,color:color||'var(--text)',marginTop:2,whiteSpace:'nowrap'}}>{value}</div></div>;}

/* ── Left panel ─────────────────────────────────────────────── */
function CleanLeft({acct,state,today,onEndSession,onEndDay}){
  const terms=PP.terms[acct.size]||PP.terms['50K'];
  const breached=state==='breached',empty=state==='empty';
  const bal=empty?terms.start:state==='near'?48730:breached?47960:acct.balance;
  const floor=empty?terms.start-2000:48420, cushion=bal-floor;
  const tone=breached?'var(--red)':cushion<500?'var(--amber)':'var(--text)';
  const used=Math.max(0,Math.min(100,(1-cushion/2000)*100));
  return <aside style={{width:290,flex:'none',background:'var(--panel)',borderRight:'1px solid var(--border)',display:'flex',flexDirection:'column',padding:'20px 20px 16px',overflow:'auto',minHeight:0}}>
    <div style={cl.k}>Cushion to floor</div>
    <div style={{...cl.num,fontSize:34,lineHeight:1.1,color:tone,marginTop:2}}>{state==='loading'?'—':fmt(Math.max(cushion,0))}</div>
    <div style={{height:4,background:'var(--surface3)',borderRadius:4,marginTop:12,overflow:'hidden'}}><div style={{width:(100-used)+'%',height:'100%',background:breached?'var(--red)':cushion<500?'var(--amber)':'var(--green)'}}></div></div>
    <div style={{...cl.k,marginTop:4}}>{breached?'Breached · read-only':cushion<500?'Close to floor · smallest size':'of $2,000 EOD drawdown'}</div>
    <dl style={{margin:'20px 0 0',display:'grid',gridTemplateColumns:'1fr auto',rowGap:8,fontSize:13}}>
      {[['Balance',fmt(bal)],['Floor',fmt(floor)],['Target',fmt(terms.target)],['Day cap',fmt(terms.dayCap)]].map(([k,v])=><React.Fragment key={k}><dt style={{color:'var(--text-mid)'}}>{k}</dt><dd style={{margin:0,...cl.num,fontWeight:500}}>{v}</dd></React.Fragment>)}
    </dl>
    {state==='corrected'&&<div style={{marginTop:12,fontSize:11.5,color:'var(--text-mid)',lineHeight:1.45}}>✎ Balance corrected from the ledger ($50,460 → $50,420).</div>}
    <div style={{borderTop:'1px solid var(--border)',margin:'20px 0 0',paddingTop:16,display:'flex',alignItems:'center',gap:12,flexShrink:0}}>
      <Maru pnl={empty?0:today.pnl} peak={empty?0:today.peak} trough={empty?0:today.trough} height={72} elder={empty} live={!empty}/>
      <div><div style={cl.k}>Today</div><div style={{...cl.num,fontSize:20,color:empty?'var(--text-dim)':pc(today.pnl)}}>{empty?'$0':fmtS(today.pnl)}</div><div style={cl.k}>{empty?'No trades yet':today.n+' trades · '+(maruForm({...today,giveback:today.peak-today.pnl,over:0,revenge:0,disc:88})==='wick'?'Wick':'Body')+' so far'}</div></div>
    </div>
    <span style={{flex:1}}></span>
    <button disabled={breached} onClick={onEndSession} style={{height:40,flexShrink:0,marginTop:16,borderRadius:'var(--radius-btn)',border:'none',background:'var(--accent)',color:'var(--accent-active-text)',fontFamily:'inherit',fontWeight:600,fontSize:13,cursor:'pointer',opacity:breached?.4:1}}>End session</button>
    <button disabled={breached} onClick={onEndDay} style={{...cl.quiet,flexShrink:0,marginTop:12,alignSelf:'center',opacity:breached?.4:1}}>📁 End day &amp; save snapshot</button>
  </aside>;
}

/* ── Today ──────────────────────────────────────────────────── */
function TodayTab({state}){
  const [chk,setChk]=React.useState({zones:true,max:true,review:false});
  const [open,setOpen]=React.useState(null);
  const done=Object.values(chk).filter(Boolean).length;
  if(state==='empty') return <EmptyState title="Your first session starts here" body="Mark your zones, set a max-trade number, then trade. Maru draws himself from what happens."/>;
  return <div>
    <Sec title="Friday 24/10/2026" sub="NY session open · 19:00–21:00 IST" aside={<span style={{fontSize:12,color:'var(--text-mid)'}}>Stage 1 · day 23 of 30</span>}>
      <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:16}}><Figure label="Daily bias" value="Conflicted — wait" size={15}/><Figure label="PDH / PDL" value="21,450 / 21,210" size={15}/><Figure label="Max trades" value="3" size={15}/></div>
    </Sec>
    <Sec title="Before you trade" aside={<span style={{fontSize:12,color:done===3?'var(--green)':'var(--text-dim)'}}>{done} of 3</span>}>
      {[['zones','Pre-marked zones on 1H and 15M'],['max','Max trades set'],['review','End-day review written']].map(([k,l])=><label key={k} style={{display:'flex',alignItems:'center',gap:12,padding:'8px 0',fontSize:13.5,cursor:'pointer',color:chk[k]?'var(--text-dim)':'var(--text)'}}><input type="checkbox" checked={chk[k]} onChange={()=>setChk({...chk,[k]:!chk[k]})} style={{accentColor:'var(--accent)',width:16,height:16,margin:0}}/><span style={{textDecoration:chk[k]?'line-through':'none',textDecorationColor:'var(--border2)'}}>{l}</span></label>)}
    </Sec>
    <Sec title="Trades" sub="Tap a trade to see what holding longer would have done" last>
      <div style={{display:'grid'}}>{PP.trades.map((t,i)=><div key={i} style={{borderTop:i?'1px solid var(--border)':'none'}}>
        <button onClick={()=>setOpen(open===i?null:i)} style={{display:'grid',gridTemplateColumns:'64px 1fr auto 16px',alignItems:'center',gap:12,width:'100%',padding:'12px 0',background:'none',border:'none',color:'var(--text)',fontFamily:'inherit',fontSize:13.5,cursor:'pointer',textAlign:'left'}}>
          <span style={{...cl.num,fontWeight:400,color:'var(--text-dim)'}}>{t.t}</span><span>{t.side} {t.qty} {t.sym}</span><span style={{...cl.num,color:pc(t.pnl)}}>{fmtS(t.pnl)}</span><span style={{color:'var(--text-dim)',transform:open===i?'rotate(90deg)':'none',transition:'transform .15s'}}>›</span></button>
        {open===i&&<div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:12,padding:'2px 0 12px 76px'}}>{[['+5 min','h5'],['+2 h','h2'],['To EOD','eod']].map(([l,k])=><Figure key={k} label={'If held '+l} value={fmtS(t[k])} color={pc(t[k])} size={15}/>)}<div style={{gridColumn:'1/-1',...cl.k}}>{t.h5>t.pnl?'Exited early on a winner.':'Exit was right.'}{t.h2<0?' Holding 2 h risked the trailing drawdown.':''}</div></div>}
      </div>)}</div>
      <button style={{...cl.quiet,marginTop:8}}>＋ Import broker CSV</button>
    </Sec>
  </div>;
}

/* ── Review ─────────────────────────────────────────────────── */
function ReviewTab({state}){
  const [view,setView]=React.useState('calendar');const [open,setOpen]=React.useState(0);const [forms,setForms]=React.useState(false);
  if(state==='empty') return <EmptyState title="Nothing to review yet" body="Your calendar, Marus and patterns appear after the first logged session."/>;
  const days=PP.days,wins=days.filter(d=>d.pnl>0),loss=days.filter(d=>d.pnl<0);
  const net=days.reduce((a,d)=>a+d.pnl,0),gw=wins.reduce((a,d)=>a+d.pnl,0),gl=-loss.reduce((a,d)=>a+d.pnl,0);
  const seg=v=>({fontFamily:'inherit',fontSize:12,padding:'4px 12px',border:'none',borderRadius:'var(--radius-btn)',background:view===v?'var(--surface)':'transparent',color:view===v?'var(--text)':'var(--text-dim)',boxShadow:view===v?'0 0 0 1px var(--border)':'none',cursor:'pointer'});
  return <div>
    <Sec title="October 2026" sub={days.length+' sessions'}>
      <div style={{display:'grid',gridTemplateColumns:'repeat(4,minmax(0,1fr))',gap:16}}><Figure label="Net P&L" value={fmtS(net)} color={pc(net)} size={22}/><Figure label="Win rate" value={Math.round(wins.length/days.length*100)+'%'} size={22}/><Figure label="Profit factor" value={(gw/gl).toFixed(2)} size={22}/><Figure label="Green days" value={wins.length+' / '+days.length} size={22}/></div>
    </Sec>
    <Sec title="Month" aside={<div style={{display:'inline-flex',padding:2,background:'var(--surface2)',borderRadius:'var(--radius-btn)'}}><button style={seg('calendar')} onClick={()=>setView('calendar')}>Calendar</button><button style={seg('maru')} onClick={()=>setView('maru')}>Marus</button><button style={seg('equity')} onClick={()=>setView('equity')}>Equity</button></div>}>
      {view==='calendar'&&<Calendar days={days}/>}
      {view==='maru'&&<div style={{display:'flex',alignItems:'flex-end',gap:8,overflowX:'auto'}}>{days.map((d,i)=><div key={i} style={{textAlign:'center'}}><Maru pnl={d.pnl} peak={d.peak} trough={d.trough} height={80} eyes={false}/><div style={{fontSize:9.5,color:'var(--text-dim)',marginTop:3}}>{d.d.split('/')[0]}</div></div>)}</div>}
      {view==='equity'&&<Equity days={days}/>}
      <div style={{marginTop:12,fontSize:13,lineHeight:1.55,color:'var(--text-mid)'}}>Pattern: <b style={{color:'var(--text)',fontWeight:600}}>3 Wick days in 18</b>, all after a second loss. Body days follow a 2-trade max. <button onClick={()=>setForms(!forms)} style={cl.quiet}>{forms?'Hide':'What do the forms mean?'}</button></div>
      {forms&&<div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:16,marginTop:16}}>{MARU_FORMS.map(f=><div key={f.id} style={{display:'flex',gap:12,alignItems:'center'}}><Maru {...f.day} height={60}/><div><div style={{fontWeight:600,fontSize:13}}>{f.name}</div><div style={{fontSize:11.5,color:'var(--text-dim)',lineHeight:1.45}}>{f.meaning}</div></div></div>)}</div>}
    </Sec>
    <Sec title="Journal" sub="Newest first" last>{[...days].reverse().slice(0,5).map((d,i)=><JournalEntry key={d.d} d={d} open={open===i} onToggle={()=>setOpen(open===i?-1:i)}/>)}<button style={{...cl.quiet,marginTop:12}}>Show all 18 days</button></Sec>
  </div>;
}

/* ── Accounts ───────────────────────────────────────────────── */
function AccountsTab({state}){
  const f=PP.family,rep=repaidIds(),r=recovery(),g=PP.gate;
  const [sel,setSel]=React.useState(null);const [ledger,setLedger]=React.useState(false);const [costRaw,setCostRaw]=React.useState(null);
  const refreshCost=()=>{if(!window.PPLiveAct)return;window.PPLiveAct._cost().then(d=>setCostRaw(d)).catch(()=>{});};
  React.useEffect(()=>{refreshCost();},[]);
  const all=[...f.elders.map(e=>({...e,role:'Elder'})),{...f.maru,role:'Maru'},...f.children.map(c=>({...c,role:'Child'}))];
  const cur=all.find(a=>a.id===sel);
  const node=(a,h)=><button key={a.id} onClick={()=>setSel(sel===a.id?null:a.id)} style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4,background:'none',border:'none',padding:'4px 8px',cursor:'pointer',fontFamily:'inherit',color:'var(--text)',outline:sel===a.id?'1px solid var(--border2)':'none',borderRadius:'var(--radius-tile)'}}>
    <Maru pnl={a.best.pnl} peak={a.best.peak} trough={a.best.trough} height={h} elder={a.role==='Elder'} fill={rep.has(a.id)?'solid':'hollow'} eyes={a.role!=='Elder'}/>
    <span style={{fontSize:12,fontWeight:a.role==='Maru'?600:400,color:a.role==='Elder'?'var(--text-dim)':'var(--text)'}}>{a.name}</span></button>;
  const gateOpen=r.pct>=100||g.bodyStreak>=g.need;
  return <div>
    <Sec title="Recovery" sub="Payouts received ÷ fees spent, all accounts">
      <div style={{display:'flex',alignItems:'baseline',gap:12}}><span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:48,lineHeight:1}}>{r.pct}%</span><span style={{fontSize:13,color:'var(--text-mid)'}}>{fmt(r.pay)} of {fmt(r.fees)} · {fmt(r.fees-r.pay)} until the next account is free</span></div>
      <div style={{height:6,background:'var(--surface3)',borderRadius:6,marginTop:12,overflow:'hidden'}}><div style={{width:r.pct+'%',height:'100%',background:'var(--accent)'}}></div></div>
    </Sec>
    <Sec title="The family" sub="Elders at their best day · Maru live · children paid by payouts">
      <div style={{display:'flex',alignItems:'flex-end',justifyContent:'center',gap:4,flexWrap:'wrap'}}>{f.elders.map(e=>node({...e,role:'Elder'},58))}<span style={{width:18}}></span>{node({...f.maru,role:'Maru'},104)}<span style={{width:1,height:60,background:'var(--border)',margin:'0 12px'}}></span>{f.children.map(c=>node({...c,role:'Child'},70))}
        <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4,padding:'4px 8px'}}><Maru pnl={120} peak={140} trough={-10} height={70} fill="dashed"/><span style={{fontSize:12,color:'var(--text-dim)'}}>Next</span></div></div>
      <div style={{display:'flex',justifyContent:'center',gap:16,marginTop:12,...cl.k}}><span>solid · fee repaid</span><span>hollow · not yet</span><span>dashed · not born</span></div>
      {cur&&<div style={{marginTop:16,padding:'12px 16px',background:'var(--surface2)',borderRadius:'var(--radius-card)',fontSize:13,lineHeight:1.55}}><b style={{fontWeight:600}}>{cur.name}</b> <span style={{color:'var(--text-dim)'}}>· {cur.role}{cur.breached?' · breached '+cur.breached:''}{cur.since?' · funded since '+cur.since:''}</span><div style={{color:'var(--text-mid)'}}>Best day {fmtS(cur.best.pnl)}. {cur.lesson?<>Lesson: <span style={{color:'var(--text)'}}>{cur.lesson}</span></>:cur.paidBy?'Born from '+cur.paidBy+'. Starts with every Elder lesson.':'Today he is the candle in your left panel.'}</div></div>}
    </Sec>
    <Sec title="Next account" sub={gateOpen?'Earned':'Not earned yet. Either gate opens it.'}>
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:24}}>
        <div><div style={cl.k}>Recovery reaches 100%</div><div style={{...cl.num,fontSize:15,marginTop:4}}>{r.pct}%</div></div>
        <div><div style={cl.k}>10 sessions at Body or better</div><div style={{display:'flex',gap:3,marginTop:8}}>{Array.from({length:g.need}).map((_,i)=><span key={i} style={{flex:1,height:6,borderRadius:3,background:i<g.bodyStreak?'var(--green)':'var(--surface3)'}}></span>)}</div><div style={{...cl.k,marginTop:4}}>{g.bodyStreak} of {g.need}</div></div></div>
    </Sec>
    <Sec title="Costs and payouts" aside={<button onClick={()=>setLedger(!ledger)} style={cl.quiet}>{ledger?'Hide ledger':'Show ledger ('+(costRaw?costRaw.fees.length:PP.cost.length)+')'}</button>}>
      <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:16}}><Figure label="Spent on evals" value={fmt(r.fees)}/><Figure label="Payouts" value={fmt(r.pay)} color="var(--green)"/><Figure label="Payout split" value={PP.split.recover+' / '+PP.split.next+' / '+PP.split.you} size={15}/></div>
      <div style={{...cl.k,marginTop:4}}>Split = Recover / Next / You. A child is only born from the Next pot.</div>
      {ledger&&<div style={{marginTop:12,fontSize:12.5}}>
        <div style={{fontWeight:600,margin:'4px 0'}}>Accounts bought</div>
        <table style={{width:'100%',borderCollapse:'collapse',fontVariantNumeric:'tabular-nums'}}><tbody>{(costRaw?costRaw.fees:[]).map((f,i)=><tr key={f.id||i} style={{borderTop:'1px solid var(--border)'}}><td style={{padding:'8px 0',color:'var(--text-dim)'}}>{String(f.date||'').slice(0,10)}</td><td>{f.firm}</td><td>{f.size}</td><td style={cl.num}>{fmt(Number(f.cost)||0)}</td><td style={{color:f.status==='blown'?'var(--text-dim)':'var(--text)'}}><button onClick={()=>{if(window.PPLiveAct)window.PPLiveAct.costCycleStatus(f.id).then(()=>refreshCost());}} style={{...cl.quiet,textDecoration:'none'}} title="Click to change status">{f.status||'—'}</button></td><td style={{color:'var(--text-dim)',cursor:'pointer'}} onClick={()=>{if(window.PPLiveAct)window.PPLiveAct.costRemoveFee(f.id).then(()=>refreshCost());}} title="Remove">✕</td></tr>)}</tbody></table>
        <div style={{display:'flex',gap:4,flexWrap:'wrap',marginTop:8,alignItems:'center'}}><input id="cf-firm" placeholder="Firm" style={{background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:6,color:'var(--text)',padding:'4px 8px',fontSize:12,width:90}}/><input id="cf-size" placeholder="Size (150K)" style={{background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:6,color:'var(--text)',padding:'4px 8px',fontSize:12,width:90}}/><input id="cf-cost" type="number" placeholder="Cost $" style={{background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:6,color:'var(--text)',padding:'4px 8px',fontSize:12,width:90}}/><button onClick={()=>{const g2=id=>(document.getElementById(id)||{}).value||'';if(window.PPLiveAct)window.PPLiveAct.costAddFee({firm:g2('cf-firm'),size:g2('cf-size'),cost:g2('cf-cost')}).then(()=>{refreshCost();['cf-firm','cf-size','cf-cost'].forEach(id=>{const e=document.getElementById(id);if(e)e.value='';});});}} style={cl.quiet}>＋ Add account</button></div>
        <div style={{fontWeight:600,margin:'12px 0 4px'}}>Payouts received</div>
        <table style={{width:'100%',borderCollapse:'collapse',fontVariantNumeric:'tabular-nums'}}><tbody>{(costRaw?costRaw.payouts:[]).map((p,i)=><tr key={i} style={{borderTop:'1px solid var(--border)'}}><td style={{padding:'8px 0',color:'var(--text-dim)'}}>{String(p.date||'').slice(0,10)}</td><td>{p.account||''}</td><td style={{...cl.num,color:'var(--green)'}}>{fmt(Number(p.amount)||0)}</td><td style={{color:'var(--text-dim)',cursor:'pointer'}} onClick={()=>{if(window.PPLiveAct)window.PPLiveAct.costRemovePayout(i).then(()=>refreshCost());}} title="Remove">✕</td></tr>)}</tbody></table>
        <div style={{display:'flex',gap:4,flexWrap:'wrap',marginTop:8,alignItems:'center'}}><input id="cp-acct" placeholder="Account" style={{background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:6,color:'var(--text)',padding:'4px 8px',fontSize:12,width:120}}/><input id="cp-amt" type="number" placeholder="Amount $" style={{background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:6,color:'var(--text)',padding:'4px 8px',fontSize:12,width:100}}/><button onClick={()=>{const g2=id=>(document.getElementById(id)||{}).value||'';if(window.PPLiveAct)window.PPLiveAct.costAddPayout({account:g2('cp-acct'),amount:g2('cp-amt')}).then(()=>{refreshCost();['cp-acct','cp-amt'].forEach(id=>{const e=document.getElementById(id);if(e)e.value='';});}).catch(e=>window.PPNotify&&window.PPNotify('⚠ '+(e&&e.message||e),'warn'));}} style={cl.quiet}>＋ Add payout</button></div>
      </div>}
    </Sec>
    {state!=='breached'&&<section style={{paddingTop:20}}><PartnersShelf/></section>}
  </div>;
}

/* ── Jessi (two placements) ─────────────────────────────────── */
const JT={coach:'var(--accent)',warn:'var(--red)',fix:'var(--text-dim)'};
function JessiMsg({m,onSend}){
  if(m.role==='user') return <div style={{flexShrink:0,alignSelf:'flex-end',background:'var(--surface2)',borderRadius:'var(--radius-bubble)',padding:'8px 12px',fontSize:13,maxWidth:'85%'}}>{m.text}</div>;
  return <div style={{flexShrink:0,display:'grid',gridTemplateColumns:'6px 1fr',gap:8,maxWidth:'100%'}}><span style={{width:6,height:6,borderRadius:'50%',background:JT[m.type||'coach'],marginTop:8}}></span>
    <div><div style={{fontSize:13,lineHeight:1.55,color:m.type==='fix'?'var(--text-dim)':'var(--text)'}}>{m.type==='warn'&&<b style={{color:'var(--red)',fontWeight:600}}>Rule break · </b>}{m.text}</div>
    {m.replies&&<div style={{display:'flex',gap:4,flexWrap:'wrap',marginTop:8}}>{m.replies.map(r=><button key={r} onClick={()=>onSend(r)} style={{whiteSpace:'nowrap',fontFamily:'inherit',fontSize:12,padding:'4px 12px',borderRadius:'var(--radius-chip)',border:'1px solid var(--border2)',background:'transparent',color:'var(--text)',cursor:'pointer'}}>{r}</button>)}</div>}</div></div>;
}
function JessiInput({onSend}){const [v,setV]=React.useState('');const s=()=>{if(v.trim()){onSend(v.trim());setV('');}};
  return <div style={{display:'flex',alignItems:'center',gap:4,background:'var(--surface2)',borderRadius:'var(--radius-bubble)',padding:'4px 4px 4px 12px'}}><input value={v} onChange={e=>setV(e.target.value)} onKeyDown={e=>e.key==='Enter'&&s()} placeholder="Ask Jessi…" style={{flex:1,minWidth:0,background:'transparent',border:'none',outline:'none',color:'var(--text)',fontFamily:'inherit',fontSize:13,height:30}}/><button onClick={s} aria-label="Send" style={{width:30,height:30,borderRadius:'var(--radius-btn)',border:'none',background:'var(--accent)',color:'var(--accent-active-text)',cursor:'pointer'}}>↑</button></div>;}
function JessiColumn({msgs,onSend}){const ref=React.useRef(null);React.useEffect(()=>{if(ref.current)ref.current.scrollTop=1e6;},[msgs]);
  return <aside style={{width:320,flex:'none',borderLeft:'1px solid var(--border)',background:'var(--panel)',display:'flex',flexDirection:'column',minHeight:0}}>
    <div style={{padding:'16px 16px 8px',display:'flex',alignItems:'baseline',gap:8}}><h3 style={cl.h}>Jessi</h3><span style={cl.k}>your coach</span></div>
    <div ref={ref} style={{flex:1,overflow:'auto',padding:'4px 16px 12px',display:'flex',flexDirection:'column',gap:12}}>{msgs.map((m,i)=><JessiMsg key={i} m={m} onSend={onSend}/>)}</div>
    <div style={{padding:'8px 12px 12px'}}><JessiInput onSend={onSend}/></div></aside>;}
function JessiDock({msgs,onSend}){const [open,setOpen]=React.useState(false);const last=[...msgs].reverse().find(m=>m.role!=='user');const ref=React.useRef(null);React.useEffect(()=>{if(ref.current)ref.current.scrollTop=1e6;},[msgs,open]);
  return <div style={{flex:'none',borderTop:'1px solid var(--border)',background:'var(--panel)'}}>
    {open&&<div ref={ref} style={{maxHeight:'min(260px,30vh)',overflow:'auto',padding:'16px 24px 4px',display:'flex',flexDirection:'column',gap:12,maxWidth:760,margin:'0 auto'}}>{msgs.map((m,i)=><JessiMsg key={i} m={m} onSend={onSend}/>)}</div>}
    <div style={{display:'flex',alignItems:'center',gap:12,padding:'8px 24px',maxWidth:760+48,margin:'0 auto'}}>
      <button onClick={()=>setOpen(!open)} style={{background:'none',border:'none',padding:0,cursor:'pointer',display:'flex',alignItems:'center',gap:8,color:'var(--text)',fontFamily:'inherit',minWidth:0,flex:'0 1 46%'}}><span style={{width:8,height:8,borderRadius:'50%',background:JT[last.type||'coach'],flex:'none'}}></span><b style={{fontWeight:600,fontSize:13}}>Jessi</b>{!open&&<span style={{fontSize:12.5,color:'var(--text-mid)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{last.text}</span>}<span style={{color:'var(--text-dim)',fontSize:11}}>{open?'▾':'▸'}</span></button>
      <div style={{flex:1,minWidth:180}}><JessiInput onSend={t=>{onSend(t);setOpen(true);}}/></div></div></div>;}

Object.assign(window,{CleanLeft,TodayTab,ReviewTab,AccountsTab,JessiColumn,JessiDock,Sec,Figure,cl,pc,JessiMsg,JessiInput,JT});

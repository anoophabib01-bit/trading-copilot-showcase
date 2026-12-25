// ── Trade receipts (2026-11-03) ──────────────────────────────────────────────
// One card per closed trade: the result, which rules you kept and missed, one
// if-then plan to commit to, and whether the last plan held. Built by the
// server in code; the AI only runs when "Why" is pressed. Styled with the
// design system: surface card, display title, v2.k labels, mono for numbers
// only, v2.chip buttons.
const RC_KIND={window:'out-of-window',break:'revenge',size:'oversize',tradesDay:'overtrading'};
const rcMoney=n=>n==null?'—':(n<0?'−$':'+$')+Math.abs(n).toFixed(2);
const rcDur=s=>{s=Math.round(s||0);const m=Math.floor(s/60);return m?m+'m '+String(s%60).padStart(2,'0')+'s':s+'s';};

function PPReceiptCard({r,notify,compact,bare}){
  const [plan,setPlan]=React.useState(r.suggestedPlan?r.suggestedPlan.text:'');const [edit,setEdit]=React.useState(false);const [done,setDone]=React.useState(false);
  const missed=r.checks.filter(c=>c.ok===false),kept=r.checks.filter(c=>c.ok===true),unknown=r.checks.filter(c=>c.ok===null&&!c.notSet);// a rule the trader has not set shows nothing
  const commit=()=>window.PPLiveAct.commitPlan(r.suggestedPlan&&r.suggestedPlan.checkId,plan,r.id).then(()=>{setDone(true);notify&&notify('Plan saved. Your next trade will show whether it held.');}).catch(e=>notify&&notify('Not saved: '+e.message));
  const why=()=>window.PPLiveAct.askWhy(r.suggestedPlan&&RC_KIND[r.suggestedPlan.checkId]).then(()=>notify&&notify('Looking at why this keeps happening…')).catch(e=>notify&&notify(e.message));
  const primary={...v2.chip,background:'var(--accent)',borderColor:'var(--accent)',color:'var(--accent-active-text, #fff)',fontWeight:600};
  const field={width:'100%',fontFamily:'inherit',fontSize:'var(--fs-body)',padding:'8px 8px',border:'1px solid var(--border)',borderRadius:'var(--radius-btn)',background:'var(--surface)',color:'var(--text)',boxSizing:'border-box'};
  const body=<>
    {!bare&&<div style={{display:'flex',alignItems:'baseline',gap:8,flexWrap:'wrap'}}>
      <VDot c={missed.length?'var(--red)':'var(--green)'}/>
      <span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:16}}>{(r.side||'').charAt(0)+(r.side||'').slice(1).toLowerCase()} {r.size} {String(r.symbol||window.SizeWords.defaultSymbol()).replace(/[A-Z]\d{1,2}$/,'')}</span>
      <span style={{...v2.mono,fontSize:16,fontWeight:600,color:r.pnl==null?'var(--text-dim)':r.pnl<0?'var(--red)':'var(--green)'}}>{r.pnl==null?'P&L not read yet':rcMoney(r.pnl)}</span>
      <span style={{flex:1}}></span>
      <span style={v2.k}>{rcDur(r.holdSec)} · {r.style==='scalper'?'Scalper':'Standard'} rules</span>
    </div>}
    <div style={{marginTop:bare?0:12}}>
      <div style={v2.k}>{missed.length?missed.length+' rule'+(missed.length===1?'':'s')+' missed':'Every rule kept'}</div>
      {missed.map(c=><div key={c.id} style={{display:'flex',gap:8,alignItems:'baseline',fontSize:'var(--fs-body)',marginTop:4,padding:'8px 8px',borderRadius:'var(--radius-btn)',background:'var(--red-tint, transparent)'}}><span style={{color:'var(--red)',fontWeight:700}}>✗</span><span>{c.label}{c.detail?<span style={{color:'var(--text-mid)'}}> · {c.detail}</span>:null}</span></div>)}
      {unknown.map(c=><div key={c.id} style={{...v2.k,marginTop:4}}>? {c.label} (couldn't be checked)</div>)}
      {kept.length>0&&<div style={{display:'flex',gap:4,flexWrap:'wrap',marginTop:8}}>{kept.map(c=><span key={c.id} style={{display:'inline-flex',alignItems:'center',gap:4,height:24,padding:'0 8px',borderRadius:'var(--radius-chip)',border:'1px solid var(--border)',fontSize:'var(--fs-caption)',color:'var(--text-mid)'}}><span style={{color:'var(--green)'}}>✓</span>{c.label}</span>)}</div>}
    </div>
    {r.suggestedPlan&&!done&&<div style={{marginTop:12,paddingTop:12,borderTop:v2.line}}>
      <div style={{...v2.k,marginBottom:4}}>Your plan for next time</div>
      {edit?<textarea value={plan} onChange={e=>setPlan(e.target.value)} rows={2} style={{...field,resize:'vertical'}}/>
        :<select value={plan} onChange={e=>setPlan(e.target.value)} style={field}>{r.planOptions.map(o=><option key={o} value={o}>{o}</option>)}</select>}
      <div style={{display:'flex',gap:8,marginTop:8,flexWrap:'wrap'}}>
        <button onClick={commit} style={primary}>Commit</button>
        <button onClick={()=>setEdit(x=>!x)} style={v2.chip}>{edit?'Pick from list':'Edit'}</button>
        {!compact&&<button onClick={why} style={{...v2.link,alignSelf:'center'}}>Why this keeps happening</button>}
      </div>
    </div>}
    {done&&<div style={{marginTop:12,fontSize:'var(--fs-body)'}}><span style={{color:'var(--green)'}}>✓ Committed:</span> {plan}</div>}
    {r.lastPlan&&<div style={{...v2.k,marginTop:8}}>Last plan {r.lastPlan.held===true?<b style={{color:'var(--green)'}}>held</b>:r.lastPlan.held===false?<b style={{color:'var(--red)'}}>broken</b>:'not tested by this trade'} · "{r.lastPlan.text}"</div>}
  </>;
  if(bare)return <div>{body}</div>;
  return <section aria-label="Trade receipt" style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:'var(--radius-card)',padding:compact?'12px 14px':'16px 18px',marginBottom:12}}>{body}</section>;
}

function PPReceipts({notify}){
  const [,bump]=React.useState(0);
  React.useEffect(()=>{window.PPLiveAct.getReceipts().then(()=>bump(x=>x+1)).catch(()=>{});const f=()=>bump(x=>x+1);window.addEventListener('pp-receipt',f);return()=>window.removeEventListener('pp-receipt',f);},[]);
  const list=(window.PP_RECEIPTS||[]).slice(0,10);const kept=window.PP_KEPT;
  if(!list.length)return null;
  return <div data-tour="receipts" style={{marginBottom:2}}>
    <div style={{display:'flex',alignItems:'baseline',gap:8,margin:'0 0 8px'}}>
      <span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:16}}>Today's trades</span>
      {kept&&kept.of>0&&<span style={v2.k}>Kept {kept.kept} of your last {kept.of} plans</span>}
    </div>
    {list.map(r=><PPReceiptCard key={r.id} r={r} notify={notify}/>)}
  </div>;
}
Object.assign(window,{PPReceipts,PPReceiptCard});

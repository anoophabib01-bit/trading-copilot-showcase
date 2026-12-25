// ── Trade Scorecard (2026-11-04) ─────────────────────────────────────────────
// One fixed-height card per closed trade, led by the grade the day rollup gave
// it (A to D): P&L and times, one grid of rule facts ("Size 5 / 4"), and a
// one-tap plan for next time. It lives on the tabs (Overview, Today); the chat
// keeps one line per closed trade, since that is where the trader is working.
// Design-system tokens only. Reads only; nothing here touches an order.
const scGradeTone=g=>g==='A'?'var(--green)':g==='B'?'var(--green)':g==='C'?'var(--amber)':g==='D'?'var(--red)':'var(--text-dim)';
const scMoney=n=>n==null?'P&L —':(n<0?'−$':'+$')+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const scDur=s=>{s=Math.max(0,Math.round(s||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
const scTime=ms=>ms?new Date(ms).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Kolkata'}):'';
// Receipts for today, loaded once and kept current by the pp-receipt event.
function usePPReceipts(){
  const [,bump]=React.useState(0);
  // The tab can open before the server connection is up, so ask again a few times.
  React.useEffect(()=>{let n=0,t=null;const ask=()=>{if((window.PP_RECEIPTS||[]).length||!window.PPLiveAct)return;window.PPLiveAct.getReceipts().then(()=>bump(x=>x+1)).catch(()=>{if(++n<8)t=setTimeout(ask,1500);});};ask();
    const f=()=>bump(x=>x+1);window.addEventListener('pp-receipt',f);return()=>{clearTimeout(t);window.removeEventListener('pp-receipt',f);};},[]);
  return (window.PP_RECEIPTS||[]).slice(0,10);
}
function PPTradeScorecard({r,notify:nf,id}){
  const notify=nf||(t=>window.PPNotify&&window.PPNotify(t));
  const F=window.PPScorecardFacts,rules=window.PP_RULES||{};
  const [plan,setPlan]=React.useState(r.suggestedPlan?r.suggestedPlan.text:'');const [edit,setEdit]=React.useState(false);const [done,setDone]=React.useState(false);
  const commit=()=>window.PPLiveAct.commitPlan(r.suggestedPlan&&r.suggestedPlan.checkId,plan,r.id).then(()=>{setDone(true);notify&&notify('Plan saved. Your next trade will show whether it held.');}).catch(e=>notify&&notify(e.message));
  const g=r.grade||null,gc=scGradeTone(g);
  const cells=(r.checks||[]).filter(c=>!c.notSet).map(c=>({...c,fact:F?F.factOf(c,r,rules):c.label}));
  const cell=c=>{const col=c.ok===false?'var(--red)':c.ok===true?'var(--green)':'var(--text-dim)';
    return <span key={c.id} title={c.label} style={{display:'inline-flex',alignItems:'center',gap:4,height:26,padding:'0 var(--sp-5)',borderRadius:'var(--radius-chip)',border:'1px solid '+(c.ok===false?col:'var(--border)'),background:c.ok===false?'color-mix(in srgb,var(--red) 10%,transparent)':'var(--surface2)',color:c.ok===false?col:'var(--text)',fontSize:'var(--fs-small)',fontWeight:c.ok===false?600:400,whiteSpace:'nowrap'}}><span style={{color:col,fontWeight:700}}>{c.ok===false?'✗':c.ok===true?'✓':'?'}</span>{c.fact}</span>;};
  const opts=(r.planOptions||[]).slice(0,2);
  const primary={...v2.chip,background:'var(--accent)',borderColor:'var(--accent)',color:'var(--accent-active-text, #fff)',fontWeight:600};
  const pick={...v2.chip,maxWidth:260,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'};
  return <section id={id} aria-label="Trade scorecard" style={{display:'grid',gridTemplateColumns:'56px 1fr',gap:'var(--sp-6)',background:'var(--surface)',border:'1px solid var(--border)',borderLeft:'4px solid '+gc,borderRadius:'var(--radius-card)',padding:'var(--pad-card)',marginBottom:'var(--sp-5)'}}>
    <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:2}}>
      <span aria-label={'Grade '+(g||'not graded')} style={{fontFamily:'var(--font-display)',fontWeight:800,fontSize:40,lineHeight:1,color:gc}}>{g||'—'}</span>
      <span style={{...v2.k,fontSize:'var(--fs-micro)',letterSpacing:'.08em'}}>GRADE</span>
    </div>
    <div style={{display:'flex',flexDirection:'column',gap:'var(--sp-4)',minWidth:0}}>
      <div style={{display:'flex',alignItems:'baseline',gap:'var(--sp-5)',flexWrap:'wrap'}}>
        <span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:'var(--fs-kpi)'}}>{(r.side||'').charAt(0)+(r.side||'').slice(1).toLowerCase()} {r.size} {String(r.symbol||window.SizeWords.defaultSymbol()).replace(/[A-Z]\d{1,2}$/,'')}</span>
        <span style={{...v2.mono,fontSize:'var(--fs-kpi)',fontWeight:600,color:r.pnl==null?'var(--text-dim)':r.pnl<0?'var(--red)':'var(--green)'}}>{scMoney(r.pnl)}</span>
        <span style={{flex:1}}/>
        <span style={{...v2.k,...v2.mono}}>{scDur(r.holdSec)}{r.closedAt?' · '+scTime(r.closedAt-r.holdSec*1000)+' → '+scTime(r.closedAt):''}</span>
      </div>
      <div style={{display:'flex',gap:'var(--sp-3)',flexWrap:'wrap'}}>{cells.map(cell)}</div>
      {r.suggestedPlan&&!done&&<div style={{display:'flex',alignItems:'center',gap:'var(--sp-4)',flexWrap:'wrap'}}>
        <span style={v2.k}>Next time</span>
        {edit?<input value={plan} onChange={e=>setPlan(e.target.value)} style={{flex:'1 1 220px',fontFamily:'inherit',fontSize:'var(--fs-small)',padding:'4px 8px',border:'1px solid var(--border)',borderRadius:'var(--radius-btn)',background:'var(--surface)',color:'var(--text)'}}/>
          :opts.map(o=><button key={o} onClick={()=>setPlan(o)} title={o} style={{...pick,borderColor:plan===o?'var(--accent)':'var(--border)',color:plan===o?'var(--accent)':'var(--text)'}}>{o.replace(/^IF .*?, THEN /i,'')}</button>)}
        <button onClick={()=>setEdit(x=>!x)} title={edit?'Pick from the list':'Write your own'} style={v2.chip}>{edit?'List':'✎'}</button>
        <button onClick={commit} disabled={!plan} style={primary}>Commit</button>
      </div>}
      {done&&<div style={{fontSize:'var(--fs-small)'}}><span style={{color:'var(--green)'}}>✓ Committed:</span> {plan}</div>}
      {r.lastPlan&&<div style={v2.k}>Last plan {r.lastPlan.held===true?<b style={{color:'var(--green)'}}>held</b>:r.lastPlan.held===false?<b style={{color:'var(--red)'}}>broken</b>:'not tested by this trade'} · "{r.lastPlan.text}"</div>}
    </div>
  </section>;
}
// The Overview list: every closed trade today as a Scorecard. Hideable in Customize.
function PPScorecards({notify}){
  const list=usePPReceipts();const kept=window.PP_KEPT;
  if(!list.length)return null;
  return <div data-tour="receipts">
    <div style={{display:'flex',alignItems:'baseline',gap:'var(--sp-5)',margin:'0 0 var(--sp-5)'}}>
      <span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:16}}>Today's trades</span>
      {window.PPScorecardFacts&&<span style={{...v2.mono,fontSize:'var(--fs-small)',letterSpacing:'.12em'}}>{window.PPScorecardFacts.dayGrades(list)}</span>}
      {kept&&kept.of>0&&<span style={v2.k}>Kept {kept.kept} of your last {kept.of} plans</span>}
    </div>
    {/* Two to a row on a wide screen, so a busy day needs less scrolling. */}
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(460px,100%),1fr))',gap:'0 var(--sp-6)',alignItems:'start'}}>{list.map(r=><PPTradeScorecard key={r.id} id={'sc-'+r.id} r={r} notify={notify}/>)}</div>
  </div>;
}
Object.assign(window,{PPTradeScorecard,PPScorecards,usePPReceipts});

// ── Last session (2026-11-06, bold round: the day closes itself) ────────────
// The server now closes each trading day on its own once you are flat after the
// cut (day-close.js, closeOneDay in server.js). This card is what that close
// left: the day's numbers, the analyst's plan grade, the one fix for the next
// session, and which earlier advice held. The full report stays folded until
// asked for. Read-only; design-system tokens only.
const ppLsMoney=n=>n==null?'—':(n<0?'−$':'+$')+Math.abs(Math.round(n*100)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const ppLsDay=d=>{try{return new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});}catch(e){return d;}};
const ppLsTime=iso=>{try{return new Date(iso).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Kolkata'});}catch(e){return '';}};
function PPLsKpi({k,v,c,sub}){return <div style={{minWidth:0}}>
  <div style={{fontSize:'var(--fs-micro)',fontWeight:700,letterSpacing:'.06em',textTransform:'uppercase',color:'var(--text-dim)'}}>{k}</div>
  <div style={{...v2.mono,fontSize:'var(--fs-kpi)',fontWeight:600,color:c||'var(--text)',whiteSpace:'nowrap'}}>{v}</div>
  {sub&&<div style={v2.k}>{sub}</div>}</div>;}
function PPLastSession(){
  const [d,setD]=React.useState(null);const [open,setOpen]=React.useState(false);
  React.useEffect(()=>{let live=true;const get=()=>fetch('/api/pp-day-close',{cache:'no-store'}).then(x=>x.json()).then(x=>{if(live)setD(x);}).catch(()=>{});
    get();const i=setInterval(get,120000);return()=>{live=false;clearInterval(i);};},[]);
  const r=d&&d.ok?d.record:null;
  if(!r)return null;
  const t=r.today||null;const rv=r.review||null;const adv=Array.isArray(r.advice)?r.advice:[];
  const isToday=d.tradingDay===r.date;
  const pnl=t?Number(t.pnl):null;
  const used=pnl!=null&&pnl<0&&r.dayStop?Math.round(Math.abs(pnl)/r.dayStop*100):null;
  const who=r.closedBy==='server'?'closed by the app at '+ppLsTime(r.savedAt)+(r.flat==='unproven'?' · flat not confirmed':''):'closed by you';
  const planC=rv&&rv.plan==='PASS'?'var(--green)':rv&&rv.plan==='FAIL'?'var(--red)':'var(--text-dim)';
  return <div data-tour="last-session" style={{display:'flex',flexDirection:'column',gap:'var(--sp-5)',padding:'var(--sp-4) 0'}}>
    <div style={{display:'flex',alignItems:'baseline',gap:'var(--sp-4)',flexWrap:'wrap'}}>
      <span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:17}}>{isToday?'Today\'s close':'Last session'} · {ppLsDay(r.date)}</span>
      <span style={v2.k}>{(r.account&&r.account.name)||''} · {who}</span>
      {rv&&rv.plan&&<span style={{marginLeft:'auto',fontSize:'var(--fs-micro)',fontWeight:700,letterSpacing:'.06em',color:planC,border:'1px solid currentColor',borderRadius:'var(--radius-btn)',padding:'1px var(--sp-3)'}}>PLAN {rv.plan}</span>}
    </div>
    {t?<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:'var(--sp-5)'}}>
      <PPLsKpi k="Net P&L" v={ppLsMoney(pnl)} c={pnl==null?null:pnl<0?'var(--red)':'var(--green)'} sub={used!=null?used+'% of the $'+r.dayStop+' day stop':(r.dayStop?'day stop $'+r.dayStop:null)}/>
      <PPLsKpi k="Trades" v={t.n!=null?t.n:'—'} sub={t.wins!=null?t.wins+' won · '+t.losses+' lost':null}/>
      <PPLsKpi k="Discipline" v={t.disc!=null?t.disc+'%':'—'} c={t.disc==null?null:t.disc>=70?'var(--green)':t.disc>=50?'var(--amber)':'var(--red)'} sub={t.maxSize!=null?'largest size '+t.maxSize:null}/>
    </div>:<div style={v2.k}>No trade numbers were saved for this day.</div>}
    {rv&&rv.fix&&<div style={{borderLeft:'3px solid var(--accent)',padding:'var(--sp-3) var(--sp-5)',background:'var(--surface2)'}}>
      <div style={{fontSize:'var(--fs-micro)',fontWeight:700,letterSpacing:'.06em',textTransform:'uppercase',color:'var(--text-dim)'}}>One fix for the next session</div>
      <div style={{fontSize:13.5,fontWeight:600,marginTop:2}}>{rv.fix}</div></div>}
    {adv.length>0&&<div style={{display:'flex',flexDirection:'column',gap:'var(--sp-2)'}}>
      <div style={{fontSize:'var(--fs-micro)',fontWeight:700,letterSpacing:'.06em',textTransform:'uppercase',color:'var(--text-dim)'}}>Earlier advice, checked against this day</div>
      {adv.map((a,i)=><div key={i} style={{fontSize:12.5,color:a.held?'var(--green)':'var(--red)'}}>{a.text}</div>)}</div>}
    {rv&&rv.text&&<div>
      <button onClick={()=>setOpen(!open)} aria-expanded={open} style={{...v2.chip,height:26}}>{open?'Hide the full report':'Read the full report'}</button>
      {open&&<div style={{whiteSpace:'pre-wrap',fontSize:12.5,lineHeight:1.55,marginTop:'var(--sp-4)',maxHeight:420,overflow:'auto',borderTop:v2.line,paddingTop:'var(--sp-4)'}}>{rv.text}</div>}</div>}
  </div>;}
Object.assign(window,{PPLastSession});

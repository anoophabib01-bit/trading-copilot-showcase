// Payout Clock, the Rules-you shadow ledger, and the Session cockpit.
// All three read PP.clock, which the server builds from the trader's own record.

function ppDaysText(usd){const c=PP.clock;const r=c&&c.dollarsPerDay;if(!(r>0)||!Number.isFinite(Number(usd)))return null;
  const d=Math.round((Number(usd)/r)*10)/10;return (d>=0?'+':'−')+Math.abs(d)+' day'+(Math.abs(d)===1?'':'s');}
function ppClockDays(e){if(!e)return '—';if(e.days===0)return 'Reached';return e.days==null?'No date':'~'+e.days+' days';}
function ppClockRange(e){if(!e||e.days==null||e.days===0)return null;return e.worst==null?e.best+'+ days, could be much longer':e.best+'–'+e.worst+' days';}

function PPPayoutClock(){const c=PP.clock;if(!c)return null;const Y=c.you,R=c.rules,today=PP.today||{pnl:0};const moved=ppDaysText(today.pnl);
  const col=(title,e,color)=><div><div style={v2.k}>{title}</div><div style={{...v2.mono,fontSize:30,fontWeight:700,color,lineHeight:1.15}}>{ppClockDays(e)}</div><div style={v2.k}>{ppClockRange(e)||(e.days==null?'this record does not reach payout':'')}</div><div style={{...v2.k,marginTop:2}}>{c.stage==='EVAL'?(e.perDay<0?'−$':'$')+Math.abs(e.perDay)+' a trading day':Math.round(e.perDay*100)+'% of days qualify'}</div></div>;
  return <section aria-label="Payout clock" style={{gridColumn:'1/-1',background:'var(--surface)',border:'1px solid var(--border)',borderRadius:'var(--radius-card)',padding:'16px 20px'}}>
    <div style={{display:'flex',alignItems:'baseline',gap:8,flexWrap:'wrap',marginBottom:12}}><span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:16}}>When do you get paid?</span><span style={v2.k}>{c.goal}</span></div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))',gap:16}}>{col('As you trade',Y,Y.days==null?'var(--red)':'var(--text)')}{col('Rules-you: same trades, no rule breaks',R,'var(--green)')}</div>
    <div style={{fontSize:13,marginTop:12}}>{c.costPerDay<0?<>Rule breaks cost you <b>${Math.abs(c.costPerDay)}</b> a trading day.</>:'Rule breaks are not costing you on this record.'}{moved&&today.n>0?<> Today moved payout <b>{moved}</b>.</>:null}</div>
    <div style={{...v2.k,marginTop:4}}>{c.enough?'Estimate from your last '+c.tradingDays+' trading days across accounts.':'Rough: only '+c.tradingDays+' of '+c.minDays+' trading days so far.'} Rules-you assumes the rest of each day would have gone the same way.</div>
    <button onClick={()=>window.PPEnterCockpit&&window.PPEnterCockpit()} style={{...v2.chip,marginTop:8}}>Enter session cockpit</button>
  </section>;}

const PP_FLAG_LABEL={oversize:'Oversize',revenge:'Revenge','out-of-window':'Out of session','hold-exceeded':'Held too long'};
function PPShadowLedger(){const c=PP.clock;if(!c)return null;const L=c.ledger;const m=n=>(n<0?'−$':'$')+Math.abs(n).toLocaleString('en-US');
  return <Fold title="You vs Rules-you" sub={m(L.youTotal)+' as traded · '+m(L.rulesTotal)+' without rule breaks'}>
    <div style={{fontSize:13,marginBottom:8}}>{L.broken} of {L.trades} trades broke a rule, across {c.tradingDays} trading days.</div>
    {L.byFlag.map(b=><VKV key={b.flag} k={(PP_FLAG_LABEL[b.flag]||b.flag)+' · '+b.trades+' trades'} v={m(b.pnl)}/>)}
    {L.byFlag.length>1&&<div style={v2.k}>A trade can break more than one rule, so these overlap.</div>}
    {L.recent.length>0&&<table style={{width:'100%',borderCollapse:'collapse',fontSize:12.5,marginTop:8}}><thead><tr style={{textAlign:'left',color:'var(--text-mid)'}}><th>Day</th><th>You</th><th>Rules-you</th><th>Broke</th></tr></thead><tbody>{L.recent.map(d=><tr key={d.iso}><td style={{padding:'3px 0'}}>{d.iso}</td><td style={{...v2.mono,color:d.you<0?'var(--red)':'var(--text)'}}>{m(d.you)}</td><td style={{...v2.mono,color:d.rules<0?'var(--red)':'var(--green)'}}>{m(d.rules)}</td><td>{d.broken} of {d.n}</td></tr>)}</tbody></table>}
  </Fold>;}

// Session window, seconds left, from the rules the server resolved for today.
function ppSessionWindow(now){const t=new Date(now+5.5*3600e3),s=t.getUTCHours()*3600+t.getUTCMinutes()*60+t.getUTCSeconds(),wk=t.getUTCDay();
  if(wk===0||wk===6)return null;
  const w=((window.PP_RULES||{}).sessionWindowsIST||[]).find(x=>s>=x.startMin*60&&s<x.endMin*60);
  return w?{name:w.name,left:w.endMin*60-s}:null;}
function ppClockText(sec){const m=Math.floor(sec/60),h=Math.floor(m/60);return (h?h+':'+String(m%60).padStart(2,'0'):m)+':'+String(sec%60).padStart(2,'0');}
const ppCockpitKey=()=>'pp_cockpit_'+new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10);
function ppCockpitRead(){try{return JSON.parse(localStorage.getItem(ppCockpitKey())||'{}');}catch(e){return {};}}
function ppCockpitWrite(v){try{localStorage.setItem(ppCockpitKey(),JSON.stringify(v));}catch(e){}}
const PP_STEP_OUT_MS=5*60000;

// Whether the cockpit should be up. It opens only by hand; the corner clock is what stays on screen. Pure, so the rule can be tested.
function ppCockpitOpen({manual,ended,stepOutUntil,now}){if(ended)return false;if(stepOutUntil&&now<stepOutUntil)return false;return !!manual;}

// Seconds left in the cooldown after the last exit. A reminder, nothing here stops an entry.
function ppCooldownLeft(now){const ex=window.PP_SNAP&&window.PP_SNAP.lastExit,at=ex&&Number(ex.at);return at?Math.ceil(((window.PP_RULES||{}).cooldownMinutes??15)*60-(now-at)/1000):0;}
function ppNextSession(now){const t=new Date(now+5.5*3600e3),m=t.getUTCHours()*60+t.getUTCMinutes(),w=[...((window.PP_RULES||{}).sessionWindowsIST||[])].sort((a,b)=>a.startMin-b.startMin);const n=w.find(x=>x.startMin>m)||w[0];return n?n.name+' '+String(Math.floor(n.startMin/60)).padStart(2,'0')+':'+String(n.startMin%60).padStart(2,'0'):null;}
/* The session clock: in the left panel's footer, or in the corner when full screen hides that panel. */
function PPSessionClock({corner}){const [now,setNow]=React.useState(Date.now());React.useEffect(()=>{const i=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(i);},[]);
  const win=ppSessionWindow(now),brk=ppCooldownLeft(now),next=ppNextSession(now),soon=win&&win.left<=600;
  const text=brk>0?'Break '+ppClockText(brk):win?win.name+' '+ppClockText(win.left):'No session'+(next?' · '+next:'');
  return <button aria-label="Session clock" title="Open or close the session cockpit" onClick={()=>window.PPToggleCockpit&&window.PPToggleCockpit()} style={{...v2.mono,display:'inline-flex',alignItems:'center',gap:4,height:23,boxSizing:'border-box',padding:'0 8px',fontSize:12,fontWeight:brk>0?600:400,whiteSpace:'nowrap',cursor:'pointer',borderRadius:5,border:'1px solid '+(brk>0||soon?'var(--amber)':'var(--border)'),background:brk>0?'var(--amber-tint)':win?'var(--surface)':'var(--surface2)',color:brk>0||win?'var(--text)':'var(--text-dim)',...(corner?{position:'fixed',left:8,bottom:8,zIndex:61}:null)}}><VDot c={brk>0?'var(--amber)':win?'var(--green)':'var(--text-dim)'}/>{text}</button>;}

function PPCockpit({guards,notify,tab}){const [now,setNow]=React.useState(Date.now());const [st,setSt]=React.useState(ppCockpitRead);const [manual,setManual]=React.useState(false);const [plan,setPlan]=React.useState(null);const openRef=React.useRef(false);
  React.useEffect(()=>{const i=setInterval(()=>setNow(Date.now()),1000);window.PPEnterCockpit=()=>{const n={...ppCockpitRead(),stepOutUntil:0};ppCockpitWrite(n);setSt(n);setManual(true);};window.PPToggleCockpit=()=>{if(openRef.current)setManual(false);else window.PPEnterCockpit();};return()=>clearInterval(i);},[]);
  React.useEffect(()=>{setManual(false);},[tab]);
  const win=ppSessionWindow(now);const open=ppCockpitOpen({manual,ended:st.ended,stepOutUntil:st.stepOutUntil,now});openRef.current=open;
  React.useEffect(()=>{if(!open||!window.PPLiveAct)return;const iso=new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10);window.PPLiveAct.ckLoad().then(a=>setPlan((a[iso]&&a[iso].b)||{})).catch(()=>setPlan({}));},[open]);
  const brk=ppCooldownLeft(now);
  if(!open)return null;
  const G=window.PP_GO,P=PP.dayPlan||{};
  const col=G&&G.level==='go'?'var(--green)':G&&G.level==='nogo'?'var(--red)':'var(--amber)';
  const stepOut=()=>{const reason=window.prompt('Why are you stepping out? This is logged.');if(!reason||!reason.trim())return;const n={...ppCockpitRead(),stepOutUntil:Date.now()+PP_STEP_OUT_MS};ppCockpitWrite(n);setSt(n);setManual(false);window.PPLiveAct.coachNote('Stepped out of the cockpit: '+reason.trim());};
  const endDay=()=>{if(!window.confirm('End the day and save the snapshot?'))return;window.PPLiveAct.endDay().then(()=>{const n={...ppCockpitRead(),ended:true};ppCockpitWrite(n);setSt(n);setManual(false);notify('Day ended. Tools are back.');}).catch(e=>notify('⚠ Day not ended: '+e.message,'warn'));};
  const box={background:'var(--surface)',border:'1px solid var(--border)',borderRadius:'var(--radius-card)',padding:'12px 16px',minWidth:0};
  const big=(v,c)=><div style={{...v2.mono,fontSize:34,fontWeight:700,color:c||'var(--text)',lineHeight:1.15}}>{v}</div>;
  const pl=plan||{};
  return <div role="dialog" aria-label="Session cockpit" style={{position:'absolute',inset:0,zIndex:60,background:'var(--bg)',overflow:'auto',padding:20,display:'flex',flexDirection:'column',gap:12}}>
    <div style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}><b style={{fontSize:16}}>{win?win.name+' session':'Session cockpit'}</b><span style={{...v2.mono,fontWeight:700,color:col,border:'1px solid '+col,borderRadius:5,padding:'2px 8px'}}>{G?(G.level==='nogo'?'NO-GO':G.level.toUpperCase()):'…'}</span><span style={{flex:1,fontSize:12.5,color:'var(--text-mid)'}}>{G?G.reasons.join(' · '):'Waiting for the server'}</span>{PP.activeInstrument&&<b style={v2.mono}>{PP.activeInstrument}</b>}<button onClick={()=>setManual(false)} style={{...v2.chip,height:30}}>✕ Back to chat</button></div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))',gap:12}}>
      <div style={box}><div style={v2.k}>Session ends in</div>{big(win?ppClockText(win.left):'—')}</div>
      <div style={box}><div style={v2.k}>Cooldown</div>{brk>0?big(ppClockText(brk),'var(--amber)'):big('Clear','var(--green)')}<div style={v2.k}>{brk>0?((window.PP_RULES||{}).cooldownMinutes??15)+' min after each exit · a reminder, not a lock':'You may look for a setup'}</div></div>
    </div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(260px,1fr))',gap:12,flex:1}}>
      <div style={box}><b style={{fontSize:13}}>Your plan</b>{plan==null?<div style={v2.k}>Reading…</div>:<><VKV k="Bias" v={pl.bias||'not set'}/><VKV k="Playbook" v={pl.pb||'not set'}/><VKV k="Max trades" v={pl.maxT||PPLimitText(P,'maxTrades',v=>v||'—')}/><VKV k="Key levels" v={pl.levels||'not set'}/><VKV k="First news" v={pl.news||'not set'}/><VKV k="Focus" v={pl.loop||pl.focus||'not set'}/></>}</div>
      <div style={box}><b style={{fontSize:13}}>Guards</b>{(guards||[]).map(g=><div key={g.id} style={{display:'grid',gridTemplateColumns:'14px 1fr auto',gap:8,alignItems:'center',padding:'4px 0',fontSize:13}}><VDot c={vstate[g.state]}/><span>{g.name}</span><span style={v2.k}>{g.label||g.state.toUpperCase()}</span></div>)}<VKV k="Size cap" v={PPLimitText(P,'sizeCap',v=>v||'—')}/></div>
    </div>
    <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}><button onClick={endDay} style={{...v2.chip,background:'var(--accent)',color:'var(--accent-active-text)',border:'none',fontWeight:600}}>End day</button><button onClick={stepOut} style={v2.chip}>Step out for 5 minutes</button><span style={v2.k}>Stepping out asks why, and the reason goes into today’s review.</span></div>
  </div>;}

Object.assign(window,{ppDaysText,PPPayoutClock,PPShadowLedger,PPCockpit,PPSessionClock});

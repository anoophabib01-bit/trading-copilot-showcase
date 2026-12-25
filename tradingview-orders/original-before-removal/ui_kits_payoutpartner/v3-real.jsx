// Review, Accounts and alert panels that were still Classic-only.
// Every value comes from a server reply. A panel with no reply yet says so, and a
// request that fails says why. Nothing here sends an order or changes account data.
const ppMoney=n=>n==null||!isFinite(Number(n))?'—':(Number(n)<0?'−$':'$')+Math.abs(Math.round(Number(n)*100)/100).toLocaleString('en-US');
const ppBtn=p=>({...v2.chip,height:30,...(p?{background:'var(--accent)',color:'var(--accent-active-text)',border:'none',fontWeight:600}:{})});
const PPWait=({busy,err,empty})=>busy?<div style={v2.k}>Loading…</div>:err?<div style={{...v2.k,color:'var(--red)'}}>{err}</div>:empty?<div style={v2.k}>{empty}</div>:null;
function ppAsk(msg,timeout){return window.PPLiveAct.ask(msg,timeout);}
function ppToday(){return new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10);}
function PPTable({head,rows}){return <div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',fontSize:12.5,fontVariantNumeric:'tabular-nums'}}><thead><tr>{head.map(h=><th key={h} style={{...vlbl,textAlign:'left',padding:'4px 4px',borderBottom:v2.line}}>{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i} style={{borderBottom:v2.line,opacity:r.dim?.55:1}}>{r.cells.map((c,j)=><td key={j} style={{padding:'4px 4px'}}>{c}</td>)}</tr>)}</tbody></table></div>;}

/* A10: which side the watchers may fire on, from the server's htf-status. */
function PPSideBand(){const h=window.PP&&window.PP.htf;if(!h||!h.headline)return <div style={{padding:'8px 12px',margin:'8px 0',border:v2.line,fontSize:12.5,color:'var(--text-mid)'}}>Waiting for the 1H and 4H read. Both directions are scanned on every closed bar.</div>;
  return <div role="status" style={{padding:'8px 12px',margin:'8px 0',border:v2.line,borderLeft:'3px solid '+(h.stale?'var(--amber)':'var(--accent)'),background:'var(--surface2)',fontSize:13}}><b>{h.headline}</b>{h.stale&&<span style={v2.k}> · old read, do not trade from it</span>}{h.detail&&<div style={{...v2.k,marginTop:2}}>{h.detail}</div>}{h.totalCount!=null&&<div style={{...v2.k,marginTop:2}}>Watchers armed {h.armedCount} of {h.totalCount}{(h.missingWatchers||[]).length?' · missing '+h.missingWatchers.join(', '):''}</div>}</div>;}


/* A2: full-screen notice when the server reports the day stop. Warns only; typing
 * the phrase hides it for this account today. It does not touch any position. */
function PPDayStopOverlay(){const [t,setT]=React.useState('');const [,bump]=React.useReducer(x=>x+1,0);const key='pp_daystop_ack__'+(window.PP_SLOT||'none')+'__'+ppToday();
  let acked=false;try{acked=localStorage.getItem(key)==='1';}catch(e){}
  const G=window.PP_GO;if(acked||!(G&&(G.reasons||[]).includes('Day stop hit')))return null;
  const ok=t.trim().toLowerCase()==='i am done';
  return <div role="alertdialog" aria-label="Day stop hit" style={{position:'absolute',inset:0,zIndex:95,display:'grid',placeItems:'center',background:'color-mix(in srgb,var(--bg) 80%,transparent)'}}><div style={{width:400,maxWidth:'92%',background:'var(--surface)',border:'1px solid var(--red)',borderRadius:'var(--radius-card)',padding:20,display:'grid',gap:8}}><b style={{color:'var(--red)',fontSize:18}}>Day stop hit</b><div style={{fontSize:13,color:'var(--text-mid)',lineHeight:1.5}}>You have reached your day stop. Close the platform for today.</div><label><div style={vlbl}>Type “i am done” to continue</div><input value={t} onChange={e=>setT(e.target.value)} style={vin} autoComplete="off"/></label><button disabled={!ok} onClick={()=>{try{localStorage.setItem(key,'1');}catch(e){}bump();}} style={{...ppBtn(),opacity:ok?1:.5,color:'var(--red)',borderColor:'var(--red)'}}>Acknowledge</button></div></div>;}

/* E5–E9: week navigation, commitment, doctrine, freeze. */
function PPWeekTools({notify}){const [off,setOff]=React.useState(0),[d,setD]=React.useState(null),[busy,setBusy]=React.useState(true),[err,setErr]=React.useState(null),[saving,setSaving]=React.useState(false);
  const [c,setC]=React.useState({}),[doc,setDoc]=React.useState('');
  const take=m=>{if(!m||!m.week){setD(null);setErr((m&&m.error)||'No data for that week.');return;}setErr(null);setD(m);const e=m.nextCommitment||{};setC({maxSize:e.maxSize!=null?e.maxSize:2,maxTradesPerDay:e.maxTradesPerDay!=null?e.maxTradesPerDay:4,stopTheWeekAt:e.stopTheWeekAt!=null?Math.abs(e.stopTheWeekAt):'',allowedSetups:(e.allowedSetups||[]).join(', '),focus:e.focus||''});setDoc((m.doctrine&&m.doctrine.text)||'');};
  React.useEffect(()=>{setBusy(true);ppAsk({type:'week-report-get',offset:off},20000).then(take).catch(e=>setErr('Could not load the week: '+e.message)).finally(()=>setBusy(false));},[off]);
  const run=(msg,done)=>{setSaving(true);ppAsk(Object.assign({offset:off},msg),20000).then(m=>{take(m);notify&&notify(done);}).catch(e=>notify&&notify('⚠ Not saved: '+e.message,'warn')).finally(()=>setSaving(false));};
  const w=d&&d.week;const g=d&&d.grade;
  return <Fold title="Week tools" sub={w?w.weekKey+(d.frozen?' · frozen':w.complete?' · not frozen':' · in progress'):'Previous weeks, commitment, doctrine'}>
    <div style={{display:'flex',gap:8,alignItems:'center',marginBottom:8}}><button onClick={()=>setOff(off-1)} style={ppBtn()}>‹ Previous</button><b style={{flex:1,textAlign:'center',fontSize:13}}>{w?w.weekKey:'—'}</b><button disabled={off>=0} onClick={()=>setOff(Math.min(0,off+1))} style={{...ppBtn(),opacity:off>=0?.5:1}}>Next ›</button></div>
    <PPWait busy={busy} err={err}/>
    {w&&<>{d.weekBorrowed&&<div style={{...v2.k,marginBottom:4}}>This week belongs to {d.weekOwnerLabel||d.weekOwnerSlot||'another account'}.</div>}
      <VKV k="Net" v={ppMoney(w.money&&w.money.net)}/>
      {g&&g.checkable?<div style={{marginTop:8}}><div style={vlbl}>Commitment kept {g.kept} of {g.checkable}</div>{(g.checks||[]).map(x=><VKV key={x.label} k={x.label} v={x.kept?'Kept':'Broken'} c={x.kept?'var(--green)':'var(--red)'}/>)}</div>:<div style={{...v2.k,marginTop:4}}>No commitment was recorded for this week.</div>}
      {w.complete&&<button disabled={saving} onClick={()=>run({type:'week-freeze',weekKey:w.weekKey},'Week frozen.')} style={{...ppBtn(),marginTop:8}}>{d.frozen?'Re-freeze':'Freeze this week'}</button>}
      <div style={{borderTop:v2.line,marginTop:12,paddingTop:8}}><div style={{fontSize:13,fontWeight:600,marginBottom:4}}>Commitment for {d.nextWeekKey}</div>
        <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8}}>{[['Max size','maxSize'],['Max trades / day','maxTradesPerDay'],['Stop the week at ($)','stopTheWeekAt']].map(([l,k])=><label key={k}><div style={vlbl}>{l}</div><input type="number" min="0" value={c[k]} onChange={e=>setC({...c,[k]:e.target.value})} style={vin}/></label>)}</div>
        <label><div style={{...vlbl,marginTop:8}}>Allowed setups</div><input value={c.allowedSetups} onChange={e=>setC({...c,allowedSetups:e.target.value})} placeholder="A, B" style={vin}/></label>
        <label><div style={{...vlbl,marginTop:8}}>One thing to fix</div><input maxLength="400" value={c.focus} onChange={e=>setC({...c,focus:e.target.value})} style={vin}/></label>
        <button disabled={saving} onClick={()=>run({type:'week-commit-set',weekKey:d.nextWeekKey,commitment:{maxSize:Number(c.maxSize),maxTradesPerDay:Number(c.maxTradesPerDay),stopTheWeekAt:c.stopTheWeekAt===''?null:Number(c.stopTheWeekAt),allowedSetups:String(c.allowedSetups).split(',').map(s=>s.trim()).filter(Boolean),focus:c.focus}},'Commitment saved.')} style={{...ppBtn(1),marginTop:8}}>{d.nextCommitment?'Update commitment':'Commit to this'}</button></div>
      <div style={{borderTop:v2.line,marginTop:12,paddingTop:8}}><div style={{fontSize:13,fontWeight:600,marginBottom:4}}>Doctrine</div><textarea rows="3" value={doc} onChange={e=>setDoc(e.target.value)} style={vin}></textarea><button disabled={saving} onClick={()=>run({type:'week-doctrine-set',text:doc},'Doctrine saved.')} style={{...ppBtn(),marginTop:8}}>Save doctrine</button></div></>}
  </Fold>;}

/* E10, E11: expectancy and counterfactuals from the forensics report. */
function PPForensicsDepth(){const [d,setD]=React.useState(null),[busy,setBusy]=React.useState(false),[err,setErr]=React.useState(null);
  const load=()=>{setBusy(true);setErr(null);ppAsk({type:'forensics-get'},20000).then(m=>{if(m.error)setErr('Forensics could not be built: '+m.error);else setD(m);}).catch(e=>setErr('Could not load forensics: '+e.message)).finally(()=>setBusy(false));};
  const tables=(d&&d.expectancy)||[];const cf=(d&&d.counterfactuals)||[];
  return <><Fold title="Expectancy by tag" sub={d?'Ranked per '+window.SizeWords.singular():'Load to rank your setups'}>{!d&&!busy&&!err&&<button onClick={load} style={ppBtn()}>Load expectancy</button>}<PPWait busy={busy} err={err}/>
    {d&&tables.map(t=><div key={t.label} style={{marginBottom:12}}><div style={{fontSize:13,fontWeight:600,marginBottom:4}}>{t.label}</div>{t.rows.length?<PPTable head={[t.label,'n','Win %','Exp / contract','Exp / trade','Total']} rows={t.rows.map(r=>({dim:r.underMin,cells:[r.tag+(r.underMin?' (thin)':''),r.n,r.winRate!=null?Math.round(r.winRate*(r.winRate<=1?100:1))+'%':'—',ppMoney(r.expectancyPerContract),ppMoney(r.expectancyPerTrade),ppMoney(r.totalPnl)]}))}/>:<div style={v2.k}>Nothing tagged on this yet.</div>}</div>)}
    {d&&<div style={v2.k}>Rows under {d.minN} trades are thin and not findings.</div>}</Fold>
  <Fold title="Counterfactuals" sub="One changed rule at a time">{!d&&!busy&&<button onClick={load} style={ppBtn()}>Load counterfactuals</button>}<PPWait busy={busy} err={null} empty={d&&!cf.length?'Nothing to replay yet.':null}/>
    {d&&cf.map(c=>c.unavailable||c.degenerate?<VKV key={c.label} k={c.label} v={c.unavailable||c.degenerate}/>:<VKV key={c.label} k={c.label} v={(Number(c.deltaVsActual)>0?'+':'')+ppMoney(c.deltaVsActual)} c={Number(c.deltaVsActual)>0?'var(--green)':Number(c.deltaVsActual)<0?'var(--red)':undefined}/>)}
    {d&&cf.length>0&&<div style={{...v2.k,marginTop:4}}>These replay past trades. They don't add up and are not a forecast.</div>}</Fold></>;}

/* E13: repeat patterns; E15: saved reviews. */
function PPPatternMemory(){const [d,setD]=React.useState(null),[busy,setBusy]=React.useState(false),[err,setErr]=React.useState(null);
  const load=()=>{setBusy(true);setErr(null);ppAsk({type:'pattern-memory-query',scope:'memory'},15000).then(m=>{if(m.error)setErr('Could not read patterns: '+m.error);else setD(Array.isArray(m.data)?m.data:[]);}).catch(e=>setErr('Could not read patterns: '+e.message)).finally(()=>setBusy(false));};
  return <Fold title="Pattern memory" sub={d?d.length+' repeat patterns':'What keeps coming back'}>{!d&&!busy&&!err&&<button onClick={load} style={ppBtn()}>Load patterns</button>}<PPWait busy={busy} err={err} empty={d&&!d.length?'No repeat patterns recorded yet.':null}/>{d&&d.length>0&&<PPTable head={['Pattern','Repeats','Days','Dollars','Trend']} rows={d.map(r=>({cells:[r.label||r.kind,r.count,r.days!=null?r.days:'—',ppMoney(r.type==='positive'?r.totalGain:(r.totalCost!=null?-Math.abs(r.totalCost):null)),r.trend||'—']}))}/>}</Fold>;}
function PPPastReviews(){const [d,setD]=React.useState(null),[open,setOpen]=React.useState(null),[busy,setBusy]=React.useState(false),[err,setErr]=React.useState(null);
  const load=()=>{setBusy(true);setErr(null);ppAsk({type:'reviews-load',limit:20},15000).then(m=>setD(Array.isArray(m.data)?m.data:[])).catch(e=>setErr('Could not load reviews: '+e.message)).finally(()=>setBusy(false));};
  return <Fold title="Past reviews" sub={d?d.length+' saved':'Judge verdicts and session reviews'}>{!d&&!busy&&!err&&<button onClick={load} style={ppBtn()}>Load reviews</button>}<PPWait busy={busy} err={err} empty={d&&!d.length?'No saved reviews yet.':null}/>
    {(d||[]).map((r,i)=><div key={i} style={{borderTop:i?v2.line:'none'}}><button onClick={()=>setOpen(open===i?null:i)} style={{display:'flex',justifyContent:'space-between',gap:8,width:'100%',padding:'8px 0',background:'none',border:'none',color:'var(--text)',fontFamily:'inherit',fontSize:13,cursor:'pointer',textAlign:'left'}}><span>{r.kind==='judge'?'Judge verdict':'Session review'}</span><span style={v2.k}>{r.tradingDay||String(r.ts||'').slice(0,10)}</span></button>{open===i&&<div style={{fontSize:13,lineHeight:1.5,paddingBottom:8}}>{ppMd(r.text||'')}</div>}</div>)}</Fold>;}

/* B15: the post-session report, streamed. */
function PPSessionReview(){const [t,setT]=React.useState(''),[s,setS]=React.useState(null),[err,setErr]=React.useState(null);
  const run=()=>{setT('');setErr(null);setS('Gathering your session…');window.PPLiveAct.postReview({status:p=>setS(p==='analyzing'?'Writing the review…':'Gathering your session…'),token:x=>setT(a=>a+x),done:f=>{if(f)setT(f);setS(null);},error:m=>{setErr(m);setS(null);}});};
  return <Fold title="End-of-session review" sub="A full report on today"><button disabled={!!s} onClick={run} style={ppBtn(1)}>{s?'Running…':'Run the review'}</button>{s&&<div style={{...v2.k,marginTop:4}}>{s}</div>}{err&&<div style={{...v2.k,marginTop:4,color:'var(--red)'}}>Review failed: {err}</div>}{t&&<div style={{fontSize:13,lineHeight:1.55,marginTop:8}}>{ppMd(t)}</div>}</Fold>;}

/* H3, H6: read-only. Choosing a firm sets the floor the order gate uses, so that
 * stays in setup until it is approved for this screen. */
function PPJourneys(){const [d,setD]=React.useState(null),[busy,setBusy]=React.useState(false),[err,setErr]=React.useState(null);
  const load=()=>{setBusy(true);setErr(null);ppAsk({type:'journey-list'},15000).then(m=>setD(m.journeys||[])).catch(e=>setErr('Could not load journeys: '+e.message)).finally(()=>setBusy(false));};
  return <Fold title="Journey" sub={d?d.length+' accounts':'Each account from eval to payout'}>{!d&&!busy&&!err&&<button onClick={load} style={ppBtn()}>Load journeys</button>}<PPWait busy={busy} err={err} empty={d&&!d.length?'No journeys recorded yet. A journey starts when you start a new account here.':null}/>{d&&d.length>0&&<PPTable head={['Account','Size','Eval','Funded','Payouts']} rows={d.map(j=>({cells:[j.slotId||'—',j.size||'—',(j.eval&&j.eval.status)||'—',j.funded?j.funded.status:'—',j.funded?(j.funded.payouts||[]).length:0]}))}/>}</Fold>;}
/* C2, C7: read a reply aloud, and search past chats. */
/* One reader for the whole page (2026-11-17): a second click stops it, and a re-render can never start a second voice
 * over the first. `run` changes on every start and stop, so a reply that arrives after Stop is dropped. */
const ppSpeech=window.__ppSpeech||(window.__ppSpeech={run:0,audio:null,on:false,subs:new Set()});
const ppSpeechSet=on=>{ppSpeech.on=on;ppSpeech.subs.forEach(f=>f(on));};
const ppSpeechStop=()=>{ppSpeech.run++;if(ppSpeech.audio){try{ppSpeech.audio.pause();}catch(e){}ppSpeech.audio=null;}ppSpeechSet(false);};
function PPReadAloud({text,notify}){const [on,setOn]=React.useState(ppSpeech.on);
  React.useEffect(()=>{ppSpeech.subs.add(setOn);return()=>ppSpeech.subs.delete(setOn);},[]);
  const play=()=>{if(ppSpeech.on){ppSpeechStop();return;}if(!text)return;const run=++ppSpeech.run;ppSpeechSet(true);
    const fail=msg=>{if(run!==ppSpeech.run)return;ppSpeech.audio=null;ppSpeechSet(false);notify(msg,'warn');};
    ppAsk({type:'tts-speak',text:String(text).slice(0,3000)},60000).then(r=>{if(run!==ppSpeech.run)return;const c=(r.clips||[]).slice(),m=r.mime||'audio/mpeg';if(!c.length)throw new Error('no audio came back');
      const next=()=>{if(run!==ppSpeech.run)return;if(!c.length){ppSpeech.audio=null;ppSpeechSet(false);return;}const au=new Audio('data:'+m+';base64,'+c.shift());ppSpeech.audio=au;au.onended=next;au.onerror=()=>fail('⚠ Could not play the audio.');au.play().catch(()=>fail('⚠ The browser blocked the audio.'));};next();
    }).catch(e=>fail('⚠ Read aloud failed: '+e.message));};
  return <button disabled={!on&&!text} onClick={play} aria-pressed={on} title={on?'Stop reading':"Read Jessi's last reply aloud"} style={{...v2.chip,height:26,fontSize:11.5,whiteSpace:'nowrap',flex:'none',opacity:on||text?1:.5}}>{on?'■ Stop reading':'🔊 Read aloud'}</button>;}
function PPChatHistory({onClose}){const [q,setQ]=React.useState(''),[r,setR]=React.useState(null),[busy,setBusy]=React.useState(false),[err,setErr]=React.useState(null);
  const go=()=>{if(!q.trim())return;setBusy(true);setErr(null);ppAsk({type:'chat-archive-query',scope:'search',query:q.trim(),limit:30},20000).then(m=>{if(m.error)setErr('Search failed: '+m.error);else setR(Array.isArray(m.data)?m.data:[]);}).catch(e=>setErr('Search failed: '+e.message)).finally(()=>setBusy(false));};
  return <V2Sheet title="Chat history" onClose={onClose} width={620}><div style={{display:'flex',gap:8}}><input value={q} onChange={e=>setQ(e.target.value)} onKeyDown={e=>e.key==='Enter'&&go()} placeholder="Search past chats" style={vin}/><button onClick={go} style={ppBtn(1)}>Search</button></div><div style={{marginTop:8}}><PPWait busy={busy} err={err} empty={r&&!r.length?'Nothing found.':null}/>{(r||[]).map((x,i)=><div key={i} style={{padding:'8px 0',borderTop:i?v2.line:'none',fontSize:13,lineHeight:1.45}}><div style={v2.k}>{x.day||String(x.at||x.ts||'').slice(0,16)}{x.role?' · '+x.role:''}</div>{String(x.text||x.content||'').slice(0,400)}</div>)}</div></V2Sheet>;}
// inline (2026-11-20): the two buttons without their own row, for the chat's single row of controls.
function PPChatTools({msgs,notify,inline}){const [h,setH]=React.useState(false);if(!window.PP_LIVE)return null;const last=[...(msgs||[])].reverse().find(m=>m.role!=='user'&&m.text&&!m.typing);
  const btns=<><PPReadAloud text={last&&last.text} notify={notify}/><button onClick={()=>setH(true)} style={{...v2.chip,height:26,fontSize:11.5,whiteSpace:'nowrap',flex:'none'}}>🕘 History</button>{h&&<PPChatHistory onClose={()=>setH(false)}/>}</>;
  return inline?btns:<div style={{display:'flex',gap:4,marginBottom:8}}>{btns}</div>;}
Object.assign(window,{PPSideBand,PPDayStopOverlay,PPWeekTools,PPForensicsDepth,PPPatternMemory,PPPastReviews,PPSessionReview,PPJourneys,PPChatTools});

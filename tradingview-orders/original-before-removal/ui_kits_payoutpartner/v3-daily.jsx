// Daily session panels for the Today tab, and the chat's text renderer.
// Every number here comes from a server reply. A panel with no reply yet says
// so, and a request that fails says why. Nothing is filled in with a sample.

// Tables, bold, bullets and numbered lists, built as React elements so model
// text can never become HTML.
function ppInline(text){return String(text).split(/(\*\*[^*]+\*\*)/g).map((p,i)=>/^\*\*[^*]+\*\*$/.test(p)?React.createElement('b',{key:i},p.slice(2,-2)):p);}
function ppCells(line){return line.trim().replace(/^\||\|$/g,'').split('|').map(c=>c.trim());}
function ppMd(text){const lines=String(text||'').split('\n'),out=[];let i=0;
  const isRule=l=>/^\s*\|?[\s:-]*-{2,}[\s:|-]*\|?\s*$/.test(l)&&l.includes('-');
  while(i<lines.length){const l=lines[i];
    if(l.includes('|')&&i+1<lines.length&&isRule(lines[i+1])){const head=ppCells(l),rows=[];i+=2;
      while(i<lines.length&&lines[i].includes('|')){rows.push(ppCells(lines[i]));i++;}
      out.push(React.createElement('table',{key:'t'+i,style:{borderCollapse:'collapse',fontSize:12.5,margin:'4px 0'}},
        React.createElement('thead',null,React.createElement('tr',null,head.map((c,j)=>React.createElement('th',{key:j,style:{textAlign:'left',padding:'3px 8px 3px 0',borderBottom:'1px solid var(--border)'}},ppInline(c))))),
        React.createElement('tbody',null,rows.map((r,k)=>React.createElement('tr',{key:k},r.map((c,j)=>React.createElement('td',{key:j,style:{padding:'3px 8px 3px 0'}},ppInline(c))))))));
      continue;}
    const li=l.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
    if(li){const items=[];const ordered=/^\s*\d+\./.test(l);
      while(i<lines.length){const m=lines[i].match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);if(!m||/^\s*\d+\./.test(lines[i])!==ordered)break;items.push(m[1]);i++;}
      out.push(React.createElement(ordered?'ol':'ul',{key:'l'+i,style:{margin:'4px 0',paddingLeft:20}},items.map((t,j)=>React.createElement('li',{key:j},ppInline(t)))));
      continue;}
    const h=l.match(/^#{1,4}\s+(.*)$/);
    if(h)out.push(React.createElement('div',{key:'h'+i,style:{fontWeight:700,marginTop:4}},ppInline(h[1])));
    else if(l.trim())out.push(React.createElement('div',{key:'p'+i},ppInline(l)));
    else out.push(React.createElement('div',{key:'s'+i,style:{height:6}}));
    i++;}
  return out;}

function ppSign(n){return (n>0?'+':n<0?'−':'')+Math.abs(n);}
const ppHealthColor={healthy:'var(--green)',amber:'var(--amber)',red:'var(--red)','tv-offline':'var(--red)',stopped:'var(--text-dim)',off:'var(--text-dim)'};
// The server's state names, in the trader's words: the feed is the add-on on their PC, not TradingView (2026-11-20).
const ppHealthWord={'tv-offline':'feed offline',amber:'late',red:'not checking',starting:'starting',stopped:'stopped',off:'off'};

function PPMarketBrief({notify}){const [b,setB]=React.useState(null),[err,setErr]=React.useState(null),[busy,setBusy]=React.useState(false);
  const load=refresh=>{setBusy(true);setErr(null);window.PPLiveAct.getBrief(refresh).then(r=>{setB(r.brief||null);if(!r.brief)setErr(r.error||'The brief came back empty.');}).catch(e=>setErr(e.message)).finally(()=>setBusy(false));};
  return <Fold title="Market brief" sub={(window.PP_OVERNIGHT&&window.PP_OVERNIGHT.summary)||'Overnight range, gaps, sudden moves and the overnight scan'}>
    {!b&&!busy&&!err&&<button onClick={()=>load(false)} style={v2.chip}>Load the brief</button>}
    {busy&&<div style={v2.k}>Reading the market…</div>}{err&&<div style={{...v2.k,color:'var(--red)'}}>Could not load the brief: {err}</div>}
    {b&&<>{(b.instruments||[]).filter(x=>x.ok).map(x=><div key={x.label} style={{padding:'4px 0',borderTop:'1px solid var(--border)'}}>
      <div style={{fontSize:13,fontWeight:600}}>{x.label} {x.last&&x.last.price}</div>
      {x.overnight&&<VKV k="Overnight" v={x.overnight.l+' – '+x.overnight.h+' · '+x.overnight.range+' pts'}/>}
      {x.gap&&<VKV k="Gap" v={ppSign(x.gap.pts)+' pts · '+x.gap.dir}/>}
      {(x.sudden||[]).length>0&&<VKV k="Sudden moves" v={x.sudden.length+', largest '+ppSign(x.sudden.reduce((a,s)=>Math.abs(s.move)>Math.abs(a)?s.move:a,0))+' pts'}/>}
    </div>)}
      <div style={{display:'flex',gap:12,alignItems:'center',marginTop:4}}><span style={v2.k}>{b.now&&b.now.at}</span><button onClick={()=>load(true)} style={v2.chip}>Refresh</button></div></>}
    <PPOvernightScan notify={notify}/>
  </Fold>;}

function PPOvernightScan({notify}){const r=window.PP_OVERNIGHT;
  return <div style={{borderTop:'1px solid var(--border)',marginTop:8,paddingTop:8}}>
    <div style={{fontSize:13,fontWeight:600,marginBottom:4}}>Overnight scan</div>
    {PP.brief&&PP.brief['Overnight scan']&&<div style={{fontSize:13,marginBottom:4}}>{PP.brief['Overnight scan']}</div>}
    {r&&r.error&&<div style={{...v2.k,color:'var(--red)'}}>Scan failed: {r.error}</div>}
    <button onClick={()=>{window.PPLiveAct.runOvernight();notify('Running the overnight scan…');}} style={v2.chip}>Scan now</button>
  </div>;}

function PPPerformance(){const [d,setD]=React.useState(null),[err,setErr]=React.useState(null);const P=window.PP_PERF||d;
  React.useEffect(()=>{window.PPLiveAct.getPerf().then(r=>setD(r.data||null)).catch(e=>setErr(e.message));},[]);
  return <Fold title="Performance" sub="Trade ledger in R, and what it has taught">
    {err&&<div style={{...v2.k,color:'var(--red)'}}>{err}</div>}{!P&&!err&&<div style={v2.k}>Reading the ledger…</div>}
    {P&&<><div style={{fontSize:13}}>{P.ledgerLine||'No ledger yet.'}</div>
      {(P.lessons||[]).map(l=><div key={l.playbook+l.label} style={{fontSize:13,padding:'4px 0'}}><b>{l.playbook}</b> {l.label}: {l.reason}{l.fix?' Fix: '+l.fix:''}</div>)}
      {P.shortOfEvidence>0&&<div style={v2.k}>{P.shortOfEvidence} more need more trades before they count.</div>}</>}
  </Fold>;}

// Health for the Monitors panel. Healthy rows stay quiet: only what needs a look is listed.
function PPWatchers(){const W=window.PP_WATCHERS;React.useEffect(()=>{window.PPLiveAct.getWatchers();},[]);
  if(!W)return <div style={{...v2.k,marginTop:4}}>Reading monitor health…</div>;
  const on=W.rows.filter(r=>r.health!=='off'); // a watcher the trader switched off is not unhealthy
  const bad=on.filter(r=>r.health!=='healthy');
  return <div style={{marginTop:8,borderTop:'1px solid var(--border)',paddingTop:4}}><div style={v2.k}>{on.length-bad.length} of {on.length} healthy</div>
    {bad.map(r=><div key={r.id} style={{display:'grid',gridTemplateColumns:'14px 1fr auto',gap:8,alignItems:'center',padding:'4px 0',fontSize:13}}><VDot c={ppHealthColor[r.health]||'var(--amber)'}/><span>{r.label}{r.detail?' · '+r.detail:r.lastError?' · '+r.lastError:''}</span><span style={v2.k}>{ppHealthWord[r.health]||r.health}</span></div>)}
  </div>;}

function PPArmedSetup({notify}){const S=window.PP_ARMED;React.useEffect(()=>{window.PPLiveAct.getArmed();},[]);
  const decide=d=>window.PPLiveAct.signalDecide(d,S.signalTs).then(r=>notify(r&&r.ok?'Recorded: '+d+'.':'⚠ '+((r&&r.error)||'Not recorded'),r&&r.ok?undefined:'warn')).catch(e=>notify('⚠ '+e.message,'warn'));
  if(!S||window.PP_CLOUD)return null; // X23 Paddle: no armed-setup banner or Took it / Passed on a customer desk
  return <div role="status" style={{border:'1px solid var(--accent)',borderRadius:'var(--radius-tile)',padding:'8px 12px',margin:'8px 0'}}>
    <div style={{fontSize:13,fontWeight:700}}>Armed setup: {S.playbook} {S.tfLabel} {S.direction}</div>
    <div style={{display:'flex',gap:8,marginTop:8}}><button onClick={()=>decide('took')} style={v2.chip}>Took it</button><button onClick={()=>decide('passed')} style={v2.chip}>Passed</button></div>
  </div>;}

function PPTradingMode({notify}){const [m,setM]=React.useState(null);const mode=window.PP_TRADING_MODE||m;
  React.useEffect(()=>{window.PPLiveAct.getTradingMode().then(r=>setM(r.mode)).catch(()=>{});},[]);
  const pick=v=>{if(v===mode)return;if(!window.confirm('Switch to '+v+' mode? Limits and grading change straight away.'))return;window.PPLiveAct.setTradingMode(v);notify('Switching to '+v+' mode…');};
  return <Fold title="Trading mode" sub={mode||'reading…'}>{mode&&<VSeg options={[{value:'standard',label:'Standard'},{value:'scalper',label:'Scalper'}]} value={mode} onChange={pick}/>}</Fold>;}

function PPCoachNote({notify}){const [t,setT]=React.useState('');
  return <Fold title="Note for the day coach" sub="Goes into today’s review">
    <textarea aria-label="Note for the day coach" value={t} onChange={e=>setT(e.target.value)} rows={2} style={{width:'100%',boxSizing:'border-box',fontFamily:'inherit',fontSize:13,padding:8,borderRadius:'var(--radius-btn)',border:'1px solid var(--border)',background:'var(--surface)',color:'var(--text)'}}/>
    <button disabled={!t.trim()} onClick={()=>{window.PPLiveAct.coachNote(t.trim());setT('');}} style={{...v2.chip,marginTop:4}}>Save note</button>
  </Fold>;}

function PPLogTrade({notify}){const blank={side:'Long',entry:'',exit:'',size:'',pnl:'',notes:''};const [f,setF]=React.useState(blank),[busy,setBusy]=React.useState(false);
  const set=k=>e=>setF({...f,[k]:e.target.value});
  const ok=f.size&&f.pnl!==''&&Number.isFinite(Number(f.pnl));
  const save=()=>{setBusy(true);window.PPLiveAct.logSessionTrade({direction:f.side,entry:f.entry,exit:f.exit,pnl:f.pnl,notes:'Size '+f.size+(f.notes?' · '+f.notes:'')}).then(()=>{notify('Logged to today’s session note.');setF(blank);}).catch(e=>notify('⚠ Not logged: '+e.message,'warn')).finally(()=>setBusy(false));};
  const box={width:'100%',boxSizing:'border-box',fontFamily:'inherit',fontSize:13,padding:4,borderRadius:'var(--radius-btn)',border:'1px solid var(--border)',background:'var(--surface)',color:'var(--text)'};
  return <div style={{borderTop:'1px solid var(--border)',marginTop:8,paddingTop:8}}>
    <div style={{fontSize:13,fontWeight:600}}>Log a trade by hand</div><div style={{...v2.k,marginBottom:8}}>Session note only. It does not change your ledger or balance</div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:8}}>
      <select aria-label="Side" value={f.side} onChange={set('side')} style={box}><option>Long</option><option>Short</option></select>
      {[['entry','Entry'],['exit','Exit'],['size','Size'],['pnl','P&L $']].map(([k,l])=><input key={k} aria-label={l} placeholder={l} value={f[k]} onChange={set(k)} style={box}/>)}
    </div>
    <input aria-label="Notes" placeholder="Notes" value={f.notes} onChange={set('notes')} style={{...box,marginTop:8}}/>
    <button disabled={!ok||busy} onClick={save} style={{...v2.chip,marginTop:8}}>Log trade</button>
  </div>;}

function PPFrameworkNow(){const M=PP.mech;
  return <Fold title="Framework now" dot={M&&M.ok?(M.aligned?'green':'amber'):undefined} sub={M&&M.ok?(M.aligned?'4H and 1H aligned':'4H and 1H not aligned'):'no chart read yet'}>
    {!M&&<div style={v2.k}>Waiting for a chart read…</div>}{M&&!M.ok&&<div style={{...v2.k,color:'var(--red)'}}>Chart read failing{M.status?': '+M.status:''}</div>}
    {M&&M.ok&&<><VKV k="4H" v={(M.dailyLabel||M.dailyTrend||'—')+(M.dailyScore!=null?' · '+M.dailyScore:'')}/><VKV k="1H" v={(M.hourLabel||M.hourTrend||'—')+(M.hourScore!=null?' · '+M.hourScore:'')}/><VKV k="Key level" v={M.keyLevel&&M.keyLevel.price!=null?M.keyLevel.price:(typeof M.keyLevel==='number'?M.keyLevel:'none near price')}/><VKV k="Last engulf" v={PP.lastEngulf||'none yet'}/><div style={v2.k}>Reading only. Bias and entries are still your call in the Checklist.</div></>}
  </Fold>;}

function ppSignalLine(s){return [s.kind.toUpperCase(),s.tf,s.direction,s.price!=null?'@ '+s.price:null].filter(Boolean).join(' ');}
function PPSignals(){const S=window.PP_SIGNALS||[];
  return <Fold title="Signals this session" sub={S.length?S.length+' · newest first':'none since this page opened'}>
    {!S.length&&<div style={v2.k}>Signals appear here as the monitors fire. The list clears on reload.</div>}
    {S.map((s,i)=><div key={i} style={{padding:'4px 0',borderTop:i?'1px solid var(--border)':'none',fontSize:13}}><b>{ppSignalLine(s)}</b> <span style={v2.k}>{new Date(s.at+5.5*3600e3).toISOString().slice(11,16)}{s.setupValid===false?' · alert only, not a full setup':s.setupValid===true?' · full setup':''}{s.againstBias?' · against HTF bias':''}</span>{s.validity&&<div style={v2.k}>{s.validity}</div>}</div>)}
  </Fold>;}

function PPRouter(){const [r,setR]=React.useState(null),[err,setErr]=React.useState(null);
  const load=()=>{setErr(null);window.PPLiveAct.getRouter().then(x=>setR(x.data||null)).catch(e=>setErr(e.message));};
  React.useEffect(load,[]);const S=r&&r.switches,E=r&&r.escalation;
  return <div style={{borderTop:'1px solid var(--border)',marginTop:8,paddingTop:8}}>
    <div style={v2.k}>Router {r?(S&&S.router?'on':'off')+(S?' · '+S.callsToday+' of '+S.maxCallsPerDay+' calls today':''):'reading…'}</div>
    {err&&<div style={{...v2.k,color:'var(--red)'}}>{err}</div>}
    {r&&<>{r.line&&<div style={{fontSize:13,marginBottom:4}}>{r.line}</div>}{E&&<VKV k="Escalation" v={E.mode+' · '+E.today+' today'}/>}{r.plan&&<VKV k="Plan check" v={r.plan.written?r.plan.matched+' of '+r.plan.asked+' matched':'no plan written'}/>}<button onClick={load} style={{...v2.chip,marginTop:4}}>Refresh</button></>}
  </div>;}

// What the YOU / PARTNER switch means right now. Silent unless something holds it back.
function PPControlLine(){const A=window.PP_AUTONOMY;if(!A)return null;const b=A.blockers||[];
  return <div title={A.summary} style={{...v2.k,fontSize:10.5,margin:'-8px 0 12px',color:b.length?'var(--amber)':undefined}}>{b.length?'Held back: '+b.join('; '):(A.livePlaybooks||[]).length?'Live playbooks: '+A.livePlaybooks.join(', '):null}</div>;}

// Checklist items, same wording as the Classic page. Ticks live in today's entry
// (b.ticks) in ck_history__<slot>, so they follow the account.
const PP_CK_ITEMS={
  htf:[['bias','Daily bias confirmed','Clear directional structure, not consolidation'],['align','4H and 1H in the same direction','No trade if they disagree. This one is your manual read'],['pd','Previous day high / low marked','PDH and PDL plotted before session open']],
  liq:[['sweep','Liquidity sweep confirmed on HTF','Price swept a high/low, grabbed stops, rejected back'],['fpr','Failure pattern reversal present','BOS after sweep, market failing to continue'],['sfp','SFP visible','Spike beyond prior swing, closed back inside'],['fvg','FVG identified as entry zone','Gap between candle 1 and candle 3, price returning to fill']],
  entry:[['close','Engulfing candle closed on 5M','Full body engulf, candle closed, not still forming'],['dir','Direction matches 4H + 1H bias','Not counter-trend'],['micro','3M / 1M micro-structure aligned','Wait for 2–3 closes in direction before entering']]
};
// Forex desk F3: no "2 losses in a row" rule on a forex desk (Anoop, 2026-11-17), so its item is not listed there.
// A getter, because the market arrives with the config message after this file loads; futures gets today's list.
const PP_CK_RISK=[['tier','Daily loss tier checked before entry','Know your stop before you enter'],['news','No high-impact news within 15 minutes','Check No-trade windows on the left'],['losses','Not after 2 consecutive losses this session','2 losses in a row: stop and reassess'],['close','Positions closed per the firm’s close time','Check your firm’s mandatory close']];
Object.defineProperty(PP_CK_ITEMS,'risk',{enumerable:true,get:()=>typeof window!=='undefined'&&window.SizeWords&&window.SizeWords.market()==='forex'?PP_CK_RISK.filter(([id])=>id!=='losses'):PP_CK_RISK});
const ppCkCount=(t,sec)=>PP_CK_ITEMS[sec].filter(([id])=>t[sec+'.'+id]).length;

// Counts for ChecklistLogic.ckScore, the same rule Classic records. Playbook C
// has no scoring rule there, so it gets no score instead of a borrowed one.
function ppCkReadiness(b,logic,blackout){const pb=String(b.pb||'')[0],t=b.ticks||{},selPb={A:1,B:2}[pb];
  if(!logic)return null;
  if(pb==='C')return {tier:null,verdict:'Playbook C has no readiness score yet.'};
  const structDone=selPb===1?ppCkCount(t,'entry'):selPb===2?ppCkCount(t,'liq'):0;
  return logic.ckScore({selPb,htfDone:ppCkCount(t,'htf'),structDone,riskDone:ppCkCount(t,'risk'),riskTotal:PP_CK_ITEMS.risk.length,fwDone:(b.fw||[]).filter(Boolean).length,blackout:!!blackout});}

// ck_history in V3 is keyed by date. ckStreak takes rows with date and tier.
function ppCkStreak(hist,today,logic){if(!logic)return 0;
  const rows=Object.keys(hist||{}).filter(k=>hist[k]&&(hist[k].doneAt||hist[k].skipped)).map(k=>({date:k,tier:hist[k].skipped?'SKIPPED':(hist[k].tier||'DONE')}));
  return logic.ckStreak(rows,today);}

// Screen hours per week, newest entry of each week, last four weeks.
function ppCkScreenTrend(hist,logic){if(!logic)return [];const w={};
  Object.keys(hist||{}).sort().forEach(k=>{const v=Number(hist[k]&&hist[k].b&&hist[k].b.screen);if(hist[k]&&hist[k].b&&hist[k].b.screen!==''&&Number.isFinite(v))w[logic.isoWeekKey(Date.parse(k+'T12:00:00Z'))]=v;});
  return Object.keys(w).sort().slice(-4).map(k=>[k,w[k]]);}

const PP_SESS_REMINDER={'New York':'Main session. Run the full checklist before the open.'};
function ppSessReminder(s){return String(s||'').startsWith('London')?'London is prep: small size only, not a full second session.':PP_SESS_REMINDER[s]||null;}

// Pre-flight: the checks the app can answer on its own, from the chart read, news, rules and
// today's trades. The trader answers only what the app cannot know. Plain data, so it can be tested.
const PP_PF_BIAS={Long:'Long',Short:'Short',Wait:'Conflicted — wait'};
function ppPreflightAuto(b,f){const t={},d=b.bias&&b.bias!==PP_PF_BIAS.Wait;
  t['htf.bias']=!!d;t['htf.align']=!!(f.mech&&f.mech.ok&&f.mech.aligned);t['htf.pd']=!!String(b.levels||'').trim();
  t['risk.tier']=f.dayStop>0;t['risk.news']=!f.blackout;t['risk.losses']=!f.twoLosses;t['risk.close']=!!f.flat;
  return t;}
// Framework steps 1, 2 and 5 are morning facts; 3 and 4 come from the before-this-trade checks.
function ppPreflightFw(b,ticks,f){const pb=String(b.pb||'')[0],sec=pb==='B'?'liq':'entry',n=ppCkCount(ticks,sec);
  return [!!(b.bias&&b.bias!==PP_PF_BIAS.Wait),!!String(b.levels||'').trim(),n>0,n===PP_CK_ITEMS[sec].length,f.sizeCap>0];}
const PP_PF_ASK=[['feel','How you feel'],['bias','Your bias'],['pb','Playbook'],['levels','Key level'],['loop','Hold today']];
function ppPreflightMissing(b){return PP_PF_ASK.filter(([k])=>!String(b[k]||'').trim()).map(([,l])=>l);}

function CkTicks({sec,ticks,set}){return <div>{PP_CK_ITEMS[sec].map(([id,l,sub])=><label key={id} style={{display:'flex',gap:8,fontSize:13,padding:'4px 0'}}><input type="checkbox" checked={!!ticks[sec+'.'+id]} onChange={e=>set(sec+'.'+id,e.target.checked)} style={{accentColor:'var(--accent)'}}/><span>{l}<span style={{...v2.k,display:'block'}}>{sub}</span></span></label>)}</div>;}

/* Today's checklist entry, shared by the pre-flight and the before-this-trade card. One copy for
   every panel, so a save from one can never overwrite answers given in another. Same store and format as before. */
const ppCkStore={hist:undefined,err:null,loading:false,subs:new Set()};
function ppCkEmit(){ppCkStore.subs.forEach(f=>f());}
function ppUseCkToday(notify){const iso=new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10);const [,force]=React.useReducer(x=>x+1,0);
  React.useEffect(()=>{ppCkStore.subs.add(force);if(ppCkStore.hist===undefined&&!ppCkStore.loading){ppCkStore.loading=true;
    window.PPLiveAct.ckLoad().then(all=>{ppCkStore.hist=all||{};ppCkStore.err=null;window.PPLiveAct.ckPublish(all);}).catch(e=>{ppCkStore.err='Could not read the checklist: '+e.message;}).finally(()=>{ppCkStore.loading=false;ppCkEmit();});}
    return()=>{ppCkStore.subs.delete(force);};},[]);
  const hist=ppCkStore.hist,e=hist?hist[iso]||null:undefined;
  const save=next=>{ppCkStore.hist={...(ppCkStore.hist||{}),[iso]:next};window.PP_CK_DONE=!!(next&&next.doneAt);window.PP_CK_N=Object.values((next&&next.d)||{}).filter(Boolean).length;ppCkEmit();
    window.PPLiveAct.ckSave(iso,next).then(r=>{if(r&&r.ok===false)throw new Error('the server refused the save');if(ppCkStore.err){ppCkStore.err=null;ppCkEmit();}}).catch(x=>{ppCkStore.err='Checklist not saved: '+x.message;ppCkEmit();notify&&notify('⚠ Checklist not saved: '+x.message,'warn');});};
  return {iso,hist,e,save,err:ppCkStore.err};}
function ppPreflightFacts(){const P=PP.dayPlan||{},jt=(PP.journalTrades||[]).filter(x=>x.iso===new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10));
  return {mech:window.PP.mech,blackout:!!window.PP_NEWS_BLACKOUT,dayStop:PPLimitText(P,'dayStop',v=>Number(v)||0,0),sizeCap:PPLimitText(P,'sizeCap',v=>Number(v)||0,0),flat:!window.PP_LAST_POS,twoLosses:jt.length>=2&&jt[0].pnl<0&&jt[1].pnl<0};}
function ppTierColor(t){return t==='GO'?'var(--green)':t==='CAUTION'?'var(--amber)':t?'var(--red)':'var(--border2)';}

/* The pre-flight: what the app knows, five questions, a live verdict. Warns only; nothing is locked. */
function PPPreflight({notify}){const {iso,hist,e,save,err}=ppUseCkToday(notify);const logic=window.ChecklistLogic;
  if(e===undefined)return <PPWait busy={!err} err={err}/>;
  const b=(e&&e.b)||{},f=ppPreflightFacts(),P=PP.dayPlan||{},M=f.mech;
  const ticks={...(b.ticks||{}),...ppPreflightAuto(b,f)},fw=ppPreflightFw(b,ticks,f),R=ppCkReadiness({...b,ticks,fw},logic,f.blackout);
  const miss=ppPreflightMissing(b),started=e&&e.doneAt;
  const yest=hist&&hist[Object.keys(hist).filter(k=>k<iso).sort().pop()];const streak=ppCkStreak(hist,iso,logic);
  const set=(k,v)=>save({...(e||{}),d:(e&&e.d)||{},b:{...b,[k]:v},ts:new Date().toISOString()});
  // Read the stored entry at click time: a field that was still being typed in saves on blur, just before this runs.
  const start=()=>setTimeout(()=>{const cur=(ppCkStore.hist&&ppCkStore.hist[iso])||{},b=cur.b||{},ticks={...(b.ticks||{}),...ppPreflightAuto(b,f)},fw=ppPreflightFw(b,ticks,f),R=ppCkReadiness({...b,ticks,fw},logic,f.blackout),miss=ppPreflightMissing(b);
    if(miss.length){notify('Still to answer: '+miss.join(', ')+'.');return;}const ts=new Date().toISOString();
    const d=Object.fromEntries(['loop','screen','body','session','plan','playbook','framework','htf','liq','entry','risk','weekly'].map(k=>[k,true]));
    const sess=ppSessionWindow(Date.now());const next={d,b:{...b,ticks,fw,sess:sess?(sess.name==='NY'?'New York':sess.name):'None',b4h:M&&M.dailyTrend||b.b4h,b1h:M&&M.hourTrend||b.b1h},ts,doneAt:ts,tier:R&&R.tier,score:R&&R.score};
    save({...next,b:{...next.b}});window.PPLiveAct.ckDone({d:next.d,b:next.b,ts,date:iso,tier:next.tier,score:next.score});notify('Session started. Your plan is pinned to the cockpit.');window.PPEnterCockpit&&window.PPEnterCockpit();},0);
  const chip=(ok,txt,key)=><span key={key} style={{display:'inline-flex',alignItems:'center',gap:4,fontSize:12,padding:'4px 8px',borderRadius:'var(--radius-tile)',background:ok===true?'var(--green-tint)':ok===false?'var(--amber-tint)':'var(--surface2)',color:'var(--text)'}}><VDot c={ok===true?'var(--green)':ok===false?'var(--amber)':'var(--text-dim)'}/>{txt}</span>;
  const win=ppSessionWindow(Date.now()),nn=PP.nextNews;
  const row=(label,ctl)=><div style={{display:'grid',gridTemplateColumns:'120px minmax(0,1fr)',gap:8,alignItems:'center',padding:'8px 0'}}><span style={{fontSize:13,color:'var(--text-mid)'}}>{label}</span><div>{ctl}</div></div>;
  return <section aria-label="Pre-flight" style={{margin:'12px 0',padding:'16px 16px',border:'1px solid var(--border)',borderRadius:'var(--radius-card)',background:'var(--surface)'}}>
    {err&&<div role="alert" style={{background:'var(--red)',color:'#fff',fontSize:12.5,fontWeight:700,padding:'8px 12px',borderRadius:'var(--radius-btn)',marginBottom:8}}>⚠ {err}</div>}
    <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}><b style={{fontSize:16}}>Pre-flight</b><span style={v2.k}>{started?'started '+new Date(started).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):e&&e.skipped?'skipped today':'about a minute'}</span><span style={{flex:1}}/>{streak>0&&<span style={v2.k}>{streak} day streak</span>}{R&&R.tier&&<span style={{...v2.mono,fontSize:11.5,fontWeight:700,padding:'2px 8px',borderRadius:5,border:'1px solid '+ppTierColor(R.tier),color:ppTierColor(R.tier)}}>{R.tier}{R.score!=null?' · '+R.score+'/10':''}</span>}</div>
    <div style={{...vlbl,margin:'12px 0 4px'}}>The app already knows</div>
    <div style={{display:'flex',flexWrap:'wrap',gap:4}}>
      {chip(!!win,win?win.name+' session · '+ppClockText(win.left)+' left':'No session open',1)}
      {chip(M&&M.ok?!!M.aligned:null,M&&M.ok?'4H '+(M.dailyTrend||'—')+' · 1H '+(M.hourTrend||'—')+(M.aligned?' · aligned':' · not aligned'):'Chart not read · check 4H and 1H yourself',2)}
      {chip(!f.blackout,f.blackout?'News blackout now':nn?'Next news '+nn.time+' · '+nn.title:'No news on the calendar',3)}
      {chip(f.dayStop>0?true:null,'Stop '+PPLimitText(P,'dayStop',v=>'−$'+(v||'—'))+' · '+(P.stopsLeft!=null?P.stopsLeft:'—')+' stops left · cap '+PPLimitText(P,'sizeCap',v=>v||'—'),4)}
      {chip(f.twoLosses?false:true,f.twoLosses?'Last 2 trades were losses':'No loss streak today',5)}
      {yest&&yest.b&&yest.b.loop&&chip(null,'Yesterday: '+yest.b.loop,6)}
    </div>
    <div style={{...vlbl,margin:'16px 0 2px'}}>Only you know</div>
    {row('How you feel',<VChips opts={['Sharp','OK','Off']} val={b.feel} set={v=>set('feel',v)}/>)}
    {row('Your bias',<VChips opts={['Long','Short','Wait']} val={Object.keys(PP_PF_BIAS).find(k=>PP_PF_BIAS[k]===b.bias)} set={v=>set('bias',PP_PF_BIAS[v])}/>)}
    {row('Playbook',<VChips opts={['A · 15M engulf','B · London sweep']} val={b.pb} set={v=>set('pb',v)}/>)}
    {row('Key level',<CkField value={b.levels} onCommit={v=>set('levels',v)} placeholder="PDH 28,910" style={{...vin,maxWidth:260}}/>)}
    {row('Hold today',<CkField value={b.loop} onCommit={v=>set('loop',v)} placeholder="One trade at a time" style={vin}/>)}
    <div role="status" style={{margin:'12px 0',padding:'8px 12px',borderLeft:'3px solid '+ppTierColor(R&&R.tier),background:'var(--surface2)',fontSize:13,lineHeight:1.5}}>
      {R&&R.verdict?R.verdict:'Pick a playbook to see the verdict.'}{R&&R.label&&R.tier!=='GO'&&!f.blackout&&R.riskFull&&<> A full GO needs the before-this-trade checks.</>}{b.feel==='Off'&&<> You said you feel off. Consider sitting this one out.</>}{b.bias===PP_PF_BIAS.Wait&&<> Your call is Wait, so let price come to you.</>} <span style={v2.k}>A reminder, not a lock.</span></div>
    <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}><button onClick={start} style={{...v2.chip,background:'var(--accent)',color:'var(--accent-active-text)',border:'none',fontWeight:600,opacity:miss.length?.6:1}}>{started?'Update and open cockpit':'Start session'}</button>
      <span style={v2.k}>{miss.length?'Still to answer: '+miss.join(', '):'Saves your plan and pins it to the cockpit'}</span><span style={{flex:1}}/>
      {!started&&<button onClick={()=>{save({...(e||{}),b,skipped:true,ts:new Date().toISOString()});notify('Pre-flight skipped today. Logged.');}} style={v2.chip}>Skip today</button>}
      <button onClick={()=>{if(!window.confirm('Reset today’s pre-flight? Your answers for today are cleared.'))return;save(null);notify('Pre-flight reset for today.');}} style={v2.chip}>Reset</button></div>
  </section>;}

/* Before this trade: the setup checks that change trade by trade. Clears for the next one. */
function PPBeforeTrade({notify}){const {e,save,err}=ppUseCkToday(notify);const logic=window.ChecklistLogic;
  if(e===undefined)return <PPWait busy={!err} err={err}/>;
  const b=(e&&e.b)||{},f=ppPreflightFacts(),pb=String(b.pb||'')[0];
  if(!pb)return <div style={{fontSize:13,color:'var(--text-mid)'}}>Pick a playbook in the pre-flight first. The checks follow it.</div>;
  const sec=pb==='B'?'liq':'entry',ticks={...(b.ticks||{}),...ppPreflightAuto(b,f)},fw=ppPreflightFw(b,ticks,f),R=ppCkReadiness({...b,ticks,fw},logic,f.blackout);
  const tick=(key,on)=>save({...(e||{}),d:(e&&e.d)||{},b:{...b,ticks:{...(b.ticks||{}),[key]:on}},ts:new Date().toISOString()});
  const clear=()=>{const t={...(b.ticks||{})};['liq','entry'].forEach(s=>PP_CK_ITEMS[s].forEach(([id])=>{delete t[s+'.'+id];}));save({...(e||{}),d:(e&&e.d)||{},b:{...b,ticks:t},ts:new Date().toISOString()});notify('Cleared for the next trade.');};
  return <div aria-label="Before this trade">
    <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:4}}><span style={v2.k}>Playbook {b.pb}</span><span style={{flex:1}}/>{R&&R.tier&&<span style={{...v2.mono,fontSize:11.5,fontWeight:700,color:ppTierColor(R.tier)}}>{R.tier}{R.score!=null?' · '+R.score+'/10':''}</span>}</div>
    <CkTicks sec={sec} ticks={ticks} set={tick}/>
    <div style={{...v2.k,margin:'4px 0'}}>{R&&R.verdict} A reminder, not a lock.</div>
    <button onClick={clear} style={v2.chip}>Clear for the next trade</button></div>;}

Object.assign(window,{PP_CK_ITEMS,ppCkReadiness,ppPreflightAuto,ppPreflightFw,ppPreflightMissing,ppUseCkToday,PPPreflight,PPBeforeTrade,ppCkStreak,ppCkScreenTrend,ppSessReminder,CkTicks,ppMd,PPMarketBrief,PPOvernightScan,PPPerformance,PPWatchers,PPArmedSetup,PPTradingMode,PPCoachNote,PPLogTrade,PPFrameworkNow,PPSignals,PPRouter,PPControlLine});

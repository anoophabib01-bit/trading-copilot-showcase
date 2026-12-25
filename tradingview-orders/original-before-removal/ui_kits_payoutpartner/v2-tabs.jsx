// v2 tabs: Overview · Today · Checklist · Review · Rules · Accounts. Every section folds; all start collapsed.
const vin={width:'100%',boxSizing:'border-box',background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:'var(--radius-tile)',padding:'8px 8px',color:'var(--text)',fontFamily:'inherit',fontSize:12.5};
const vlbl={fontSize:10.5,fontWeight:700,letterSpacing:'.06em',textTransform:'uppercase',color:'var(--text-dim)',marginBottom:4};
function VChips({opts,val,set}){return <div style={{display:'flex',gap:4,flexWrap:'wrap'}}>{opts.map(o=><button key={o} onClick={()=>set(o)} style={{fontFamily:'inherit',fontSize:12,padding:'4px 12px',borderRadius:'var(--radius-chip)',border:'1px solid '+(val===o?'var(--accent)':'var(--border)'),background:val===o?'var(--accent-dim)':'transparent',color:val===o?'var(--text)':'var(--text-dim)',cursor:'pointer'}}>{o}</button>)}</div>;}

/* Overview — every tab's summary on one screen */
function OverviewTab({go,today,state}){
  const L=!!window.PP_LIVE;const r=recovery(),g=PP.gate,days=PP.days.slice(-5);const monIso=L?ppIstISO().slice(0,7):null;const monDays=L?PP.days.filter(d=>(d.iso||'').slice(0,7)===monIso):PP.days;const net=monDays.reduce((a,d)=>a+d.pnl,0);const monName=L?new Date().toLocaleString('en-GB',{month:'long',timeZone:'Asia/Kolkata'}):'October';const DP=PP.dayPlan||{};const nn=PP.nextNews;
  const tile=(id,title,children,span)=><DeskItem key={id} id={'tile-'+id} title={title} span={span}><button data-tour={'ov-'+id} onClick={()=>go(id)} style={{gridColumn:span,textAlign:'left',background:'var(--surface)',border:'1px solid var(--border)',borderRadius:'var(--radius-card)',padding:'16px 20px',cursor:'pointer',color:'var(--text)',fontFamily:'inherit',display:'flex',flexDirection:'column',gap:8,minHeight:0,transition:'border-color .15s'}} onMouseEnter={e=>e.currentTarget.style.borderColor='var(--border2)'} onMouseLeave={e=>e.currentTarget.style.borderColor='var(--border)'}>
    <div style={{display:'flex',alignItems:'center'}}><span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:15,flex:1}}>{title}</span><span style={{color:'var(--text-dim)'}}>→</span></div>{children}</button></DeskItem>;
  const kv=(k,v,c)=><div style={{display:'flex',justifyContent:'space-between',fontSize:12.5,gap:8}}><span style={{color:'var(--text-mid)'}}>{k}</span><span style={{...v2.mono,color:c||'var(--text)',whiteSpace:'nowrap'}}>{v}</span></div>;
  return <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(260px,1fr))',gap:12,padding:'20px 0'}}>
    {L&&window.PPLevelsLadder&&<DeskItem id="levels" title="Levels"><PPLevelsLadder/></DeskItem>}
    {L&&window.PPScorecards&&<DeskItem id="scorecards" title="Today's trades" span="1 / -1"><div style={{gridColumn:'1 / -1'}}><PPScorecards/></div></DeskItem>}
    {L&&<PPPayoutClock/>}
    {tile('today','Today',<>{kv('Session',L?ppLiveHead().sub.split(' · ').slice(0,2).join(' · '):'NY open · 19:00–21:00')}{kv('Trades',today.n+' of '+(L?PPLimitText(DP,'maxTrades',v=>v||'—'):3)+' · '+fmtS(today.pnl),pc(today.pnl))}{!L&&kv('Ticket',PP.ticket.side+' '+PP.ticket.qty+' @ '+PP.ticket.entry)}{kv('Monitors on',PP.monitors.filter(m=>m[1]==='on').length+' of '+PP.monitors.length)}{kv('Next news',L?(nn?nn.time+' '+nn.title+(nn.today?'':' · '+nn.date):'none this week'):'19:30 CB Confidence','var(--red)')}</>)}
    {tile('checklist','Checklist',<><div style={{display:'flex',alignItems:'baseline',gap:8}}><span style={{...v2.mono,fontSize:28,fontWeight:600}}>{(window.PP_LIVE?(window.PP_CK_N||0):7)}/12</span><span style={{fontSize:12,color:'var(--amber)',fontWeight:700}}>{window.PP_LIVE&&window.PP_CK_DONE?'DONE':'PENDING'}</span></div><div style={{display:'flex',gap:3}}>{Array.from({length:12}).map((_,i)=><span key={i} style={{flex:1,height:5,borderRadius:3,background:i<(window.PP_LIVE?(window.PP_CK_N||0):7)?'var(--green)':'var(--surface3)'}}></span>)}</div><div style={{fontSize:12,color:'var(--text-mid)'}}>{window.PP_LIVE?'Open the checklist to continue':'Next: HTF alignment · loop focus: one direction today'}</div></>)}
    {tile('review','Review',<><div style={{display:'flex',alignItems:'flex-end',gap:8}}>{days.map(d=><Maru key={d.d} pnl={d.pnl} peak={d.peak} trough={d.trough} height={54} eyes={false}/>)}</div>{kv(monName+' net',fmtS(net),pc(net))}{kv('This week',PP.week.kpis[0][1],L?undefined:'var(--green)')}<div style={{fontSize:12,color:'var(--text-mid)'}}>{L?monDays.length+' session'+(monDays.length===1?'':'s')+' logged in '+monName+'.':'3 Wick days in 18, all after a second loss.'}</div></>)}
    {tile('rules','Rules',<>{kv('Size cap',L?PPLimitText(DP,'sizeCap',v=>v?v+' per entry':'—'):'4 per entry')}{kv('Trades / day',L?PPLimitText(DP,'maxTrades',v=>v||'—'):'3')}{kv('Armed lessons',PP.mind.filter(m=>m[0]==='Armed').length)}<div style={{fontSize:12,color:'var(--text-mid)'}}>{window.PP_LIVE?'Limits are read from rules.json.':'Last change 22/9/2026: session windows (DST).'}</div></>)}
    {tile('accounts','Accounts',<><div style={{display:'flex',alignItems:'baseline',gap:8}}><span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:30,lineHeight:1}}>{r.pct}%</span><span style={{fontSize:12,color:'var(--text-mid)'}}>recovery</span></div><div style={{height:5,background:'var(--surface3)',borderRadius:3,overflow:'hidden'}}><div style={{width:r.pct+'%',height:'100%',background:'var(--accent)'}}></div></div>{kv('Family',PP.family.elders.length+' elders · Maru · '+PP.family.children.length+' child')}{kv('Next account',L?'—':g.bodyStreak+'/'+g.need+' Body sessions')}</>,'1 / -1')}
  </div>;}

/* Today — brief, in-trade, setup, ticket, playbooks, monitors, chart tools, trades */
/* LIVE helpers (PP_LIVE): real IST date, NY session, today's trades, persisted state */
function ppIstISO(){return new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10);}
function ppLiveHead(){const now=new Date();const d=now.toLocaleDateString('en-GB',{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Kolkata'}).replace(',','');
  const ny=new Date(now.toLocaleString('en-US',{timeZone:'America/New_York'}));const m=ny.getHours()*60+ny.getMinutes(),wd=ny.getDay();
  const open=wd>0&&wd<6&&m>=570&&m<690;const off=now-ny;const ist=t=>{const y=new Date(ny);y.setHours(Math.floor(t/60),t%60,0,0);return new Date(+y+off).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'});};
  const a=(PP.accounts||[]).find(x=>x.active)||(PP.accounts||[])[0]||{};const n=(PP.days||[]).length;
  return {date:d,sub:'NY session '+(open?'open':'closed')+' · '+ist(570)+'–'+ist(690)+' IST · '+(a.stage||'—')+' · '+n+' trading day'+(n===1?'':'s')+' logged'};}
function ppTodayTrades(){const iso=ppIstISO();return (PP.journalTrades||[]).filter(t=>t.iso===iso).map(t=>({t:t.time,side:t.side,qty:t.qty,sym:t.sym,pnl:t.pnl,h5:t.h5,h2:t.h2,eod:t.eod}));}
function usePersist(key,init){const [v,setV]=React.useState(init);const ready=React.useRef(!window.PP_LIVE);
  React.useEffect(()=>{if(!window.PP_LIVE||!window.PPLiveAct)return;const k=key+'__'+(window.PP_SLOT||'none');
    (function go(n){window.PPLiveAct.load?window.PPLiveAct.load(k).then(d=>{if(d!=null)setV(d);ready.current=true;}).catch(()=>{if(n<5)setTimeout(()=>go(n+1),1500);else ready.current=true;}):(ready.current=true);})(0);},[]);
  const set=x=>{setV(x);if(window.PP_LIVE&&window.PPLiveAct&&window.PPLiveAct.save&&ready.current)window.PPLiveAct.save(key+'__'+(window.PP_SLOT||'none'),x).catch(e=>window.PPNotify&&window.PPNotify('Not saved: '+e.message));};
  return [v,set];}
/* Item 1 (odds/risk/sizing): manual Setup + ticket form. The stop is sized
 * server-side from rules.json (live-ws.js → /api/pp-size); this form only
 * displays the result. It never sends an order. */
function ManualTicket(){
  const [sym,setSym]=React.useState(window.SizeWords.defaultSymbols().includes(PP.activeInstrument)?PP.activeInstrument:window.SizeWords.defaultSymbol());
  React.useEffect(()=>{if(window.SizeWords.defaultSymbols().includes(PP.activeInstrument))setSym(PP.activeInstrument);},[PP.activeInstrument]);
  const [side,setSide]=React.useState('buy');
  const [entry,setEntry]=React.useState('');
  const [stop,setStop]=React.useState('');
  const [target,setTarget]=React.useState('');
  const [res,setRes]=React.useState(null);
  const [busy,setBusy]=React.useState(false);
  const [risk,setRisk]=React.useState(null);
  const sizeIt=()=>{
    const e=parseFloat(entry),s=parseFloat(stop);
    if(!window.PPLiveAct||!window.PPLiveAct.sizeTicket){setRes({ok:false,reason:'Sizing is not connected to the server.'});return;}
    if(!(isFinite(e)&&isFinite(s))){setRes({ok:false,reason:'Enter entry and stop prices first.'});return;}
    setBusy(true);
    window.PPLiveAct.sizeTicket({symbol:sym,side:side,entry:e,stop:s})
      .then(r=>{setRes(r);setBusy(false);setRisk(null);if(r&&r.ok&&window.PPLiveAct&&window.PPLiveAct.riskCheck){window.PPLiveAct.riskCheck({symbol:sym,side:side,entry:e,stop:s,target:parseFloat(target)||null,size:r.contracts}).then(rk=>setRisk(rk)).catch(()=>setRisk(null));}})
      .catch(err=>{setRes({ok:false,reason:'Sizing failed: '+(err&&err.message||err)});setBusy(false);});
  };
  const binding=res&&res.ok?(res.binding==='sizeCap'?'size cap '+res.sizeCap:res.binding==='both'?'max loss & cap '+res.sizeCap:'max loss $'+res.dollarsAtRisk):'';
  const rr=res&&res.ok?(function(){const t=parseFloat(target);const e=parseFloat(entry);if(isFinite(t)&&isFinite(e)&&res.riskPerContractTotal>0&&res.pointValue>0){const reward=Math.abs(t-e)*res.pointValue*res.contracts;if(reward>0)return '1 : '+(reward/res.riskPerContractTotal).toFixed(2);}return null;})():null;
  return <div>
    <div style={{display:'flex',gap:8,marginBottom:8}}><VChips opts={window.SizeWords.defaultSymbols()} val={sym} set={setSym}/><VChips opts={['Buy','Sell']} val={side==='buy'?'Buy':'Sell'} set={v=>setSide(v==='Buy'?'buy':'sell')}/></div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8,marginBottom:12}}>
      <label><div style={vlbl}>Entry</div><input value={entry} onChange={e=>setEntry(e.target.value)} placeholder="21000.00" style={vin} inputMode="decimal"/></label>
      <label><div style={vlbl}>Stop</div><input value={stop} onChange={e=>setStop(e.target.value)} placeholder="20990.00" style={vin} inputMode="decimal"/></label>
      <label><div style={vlbl}>Target (optional)</div><input value={target} onChange={e=>setTarget(e.target.value)} placeholder="21020.00" style={vin} inputMode="decimal"/></label>
    </div>
    <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
      <button onClick={sizeIt} disabled={busy} style={{...v2.chip,background:'var(--accent)',color:'var(--accent-active-text)',border:'none',height:34,fontWeight:600}}>{busy?'Sizing…':'Size position'}</button>
      <span style={v2.k}>Sized server-side from rules.json · nothing is sent without your click.</span>
    </div>
    {res&&(res.ok?<div style={{marginTop:12}}>
      <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:12}}>
        <Figure label={window.SizeWords.pluralCap()} value={String(res.contracts)} size={20}/>
        <Figure label="Decided by" value={binding} size={12}/>
        <Figure label="Stop distance" value={res.stopDistancePoints+' pt'} size={13}/>
        <Figure label="Risk / contract" value={'$'+res.riskPerContractTotal} size={13}/>
      </div>
      {rr&&<div style={{...v2.k,marginTop:8}}>Reward : risk ≈ {rr} at target (before fees)</div>}
      {res.warning&&<div style={{marginTop:8,padding:'8px 8px',borderLeft:'3px solid var(--amber)',background:'var(--amber-dim)',fontSize:12.5,fontWeight:600}}>⚠ {res.warning}</div>}
      {risk&&<div style={{marginTop:8,padding:'8px 8px',borderLeft:'3px solid '+(risk.verdict==='PASS'?'var(--green)':risk.verdict==='BLOCK'?'var(--red)':'var(--amber)'),background:'var(--surface2)',fontSize:12.5,fontWeight:600}}>{risk.verdict==='PASS'?'✅':risk.verdict==='BLOCK'?'🚫':'⚠'} Risk check: {risk.verdict}{risk.reason?' — '+risk.reason:''}</div>}
    </div>:<div style={{marginTop:12,padding:'8px 12px',borderLeft:'3px solid var(--red)',background:'var(--surface2)',fontSize:13,fontWeight:600}}>✋ {res.reason}</div>)}
  </div>;
}

/* Today's sections as their own blocks (2026-11-04), shared by Today and the Market and Setup tabs. */
function PPTodayPlaybooks({notify}){const L=!!window.PP_LIVE;const [pb,setPb]=usePersist('pp_playbooks',PP.playbooks);
  // B2: real playbook registry rows (router-get) instead of the browser-only sample
  const [reg,setReg]=React.useState(null);
  const refreshReg=()=>{if(!window.PP_LIVE||!window.PPLiveAct)return;window.PPLiveAct.getRouter().then(r=>{if(r&&r.data&&Array.isArray(r.data.registry))setReg(r.data.registry);}).catch(()=>{});};
  React.useEffect(()=>{if(!L)return;refreshReg();},[L]);
  return <>
    <Fold title="Playbooks" sub={L?(reg?reg.filter(e=>e.enabled&&!e.shadowOnly).length+' live · '+reg.filter(e=>e.enabled&&e.shadowOnly).length+' shadow':'reading registry…'):(pb.filter(p=>p[2]).length+' live · '+pb.filter(p=>p[3]).length+' shadow')}>
      {L&&reg==null&&<div style={{...v2.k,padding:'4px 0 8px'}}>Reading the playbook registry…</div>}
      {L&&reg&&!reg.length&&<div style={{...v2.k,padding:'4px 0 8px'}}>No playbooks registered yet.</div>}
      {(L?(reg||[]):pb).map((e,i)=>{const id=e.id||e[0],label=e.label||e[1],on=L?e.enabled:e[2],sh=L?e.shadowOnly:e[3],locked=L?e.kind==='gate':false;
        return <div key={id} style={{display:'grid',gridTemplateColumns:'24px 1fr auto auto',gap:12,alignItems:'center',padding:'4px 0',fontSize:13}}><b>{id}</b><span>{label}{locked?' · gate (locked)':''}</span>
          <label style={{display:'flex',gap:4,alignItems:'center',...v2.k}}>live<VToggle on={on} onChange={v=>{if(L&&window.PPLiveAct){if(locked){notify('🔒 '+label+' is a validity gate — it cannot be switched off.');return;}window.PPLiveAct.registryToggle(id,v);setTimeout(refreshReg,400);}else setPb(pb.map((x,j)=>j===i?[x[0],x[1],v,x[3]]:x));}} label={'Live '+id}/></label>
          <label style={{display:'flex',gap:4,alignItems:'center',...v2.k}}>shadow<VToggle on={sh} onChange={v=>{if(L&&window.PPLiveAct){window.PPLiveAct.registryShadowSet(id,v);setTimeout(refreshReg,400);}else setPb(pb.map((x,j)=>j===i?[x[0],x[1],x[2],v]:x));}} label={'Shadow '+id}/></label></div>;})}
    {L&&<PPRouter/>}
    </Fold>
  </>;}
// 2026-11-20 (Anoop): one row and ONE switch per pattern. Engulfing and FVG each cover every timeframe picked
// below; the row shows those timeframes and the latest signal from any of them. Check now checks them all.
const ppMonKindName={engulf:'Engulfing',fvg:'FVG'};
function ppMonitorRows(mon,W){const out=[];const seen={};
  mon.forEach(m=>{const k=m[3]&&m[3].kind;if(k!=='engulf'&&k!=='fvg'){out.push(m);return;}
    let g=seen[k];if(!g){g=seen[k]=[ppMonKindName[k],'off','—',{kind:k,group:true,tfs:[]},0];out.splice(out.length,0,g);}
    g[3].tfs.push(m[3].tf);if(m[1]==='on')g[1]='on';if(m[2]&&m[2]!=='—'&&(m[4]||0)>=g[4]){g[2]=String(m[3].tf||'').toUpperCase()+' · '+m[2];g[4]=m[4]||0;}});
  if(W&&Array.isArray(W.off))out.forEach(g=>{if(g[3]&&g[3].group&&W.off.includes(g[3].kind))g[1]='off';});
  return out;}
function PPTodayMonitors({notify}){const L=!!window.PP_LIVE;const [monS,setMon]=React.useState(PP.monitors);const mon0=L?PP.monitors:monS;
  const mon=L?ppMonitorRows(mon0,window.PP_WATCH_TF):mon0.filter(m=>!/^SFP/.test(m[0]));
  const check=m=>{if(!(L&&window.PPLiveAct)){notify(m[0]+': checked now — no new signal.');return;}const k=m[3];if(!k){notify('Not connected to the server.','warn');return;}
    const ok=k.group?k.tfs.map(tf=>window.PPLiveAct.checkNow(k.kind,tf)).every(Boolean):window.PPLiveAct.checkNow(k.kind,k.tf);notify(ok?'Checking '+m[0]+'…':'Not connected to the server.',ok?undefined:'warn');};
  const flip=(m,i,v)=>{if(!(L&&window.PPLiveAct&&m[3])){setMon(mon.map((x,j)=>j===i?[x[0],v?'on':'off',x[2]]:x));return;}
    const ok=m[3].group?window.PPLiveAct.watchKindToggle(m[3].kind,v):window.PPLiveAct.monitorToggle(m[3].kind,m[3].tf,v);notify(ok?(v?'Started ':'Stopped ')+m[0]:'⚠ Not connected',ok?undefined:'warn');};
  return <>
    <Fold title="Monitors" sub={mon.filter(m=>m[1]==='on').length+' on · Engulfing, FVG, Power of 3'}>
      {L&&!mon.length&&<div style={v2.k}>Waiting for the server’s monitor status…</div>}{mon.map((m,i)=><div key={m[0]} style={{display:'grid',gridTemplateColumns:'1fr auto auto auto',gap:12,alignItems:'center',padding:'4px 0',fontSize:13}}><span>{m[0]}{m[3]&&m[3].group&&<span style={{...v2.k,marginLeft:8}}>{m[3].tfs.map(t=>String(t).toUpperCase()).join(' · ')}</span>}</span><span style={{...v2.mono,fontSize:12,color:'var(--text-mid)'}}>{m[2]}</span><button onClick={()=>check(m)} style={{...v2.link,fontSize:12}}>↻ Check now</button><VToggle on={m[1]==='on'} onChange={v=>flip(m,i,v)} label={m[0]}/></div>)}{L&&<PPWatchTimeframes notify={notify}/>}{L&&<PPWatchers/>}</Fold>
  </>;}
// X38 (2026-11-20): the trader picks the Engulf and FVG timeframes from the server's menu (up to its max each).
// Judged on the closed candle; the server cleans the list and answers, and the rows above follow.
const ppTfName=m=>m%60===0?(m/60)+'H':m+'M';
function PPWatchTimeframes({notify}){const W=window.PP_WATCH_TF;const [draft,setDraft]=React.useState(null);
  React.useEffect(()=>{window.PPLiveAct&&window.PPLiveAct.getWatchTimeframes&&window.PPLiveAct.getWatchTimeframes();},[]);
  if(!W||!Array.isArray(W.menu))return null;
  const cur=draft||{engulf:W.engulf||[],fvg:W.fvg||[]};
  const flip=(kind,m)=>{const has=cur[kind].includes(m);if(!has&&cur[kind].length>=W.max){notify('You can select up to '+W.max+' timeframes for '+(kind==='fvg'?'FVG':'Engulfing')+'.','warn');return;}
    if(has&&cur[kind].length===1){notify('Keep at least one timeframe; switch a watcher off with its toggle instead.','warn');return;}
    setDraft(Object.assign({},cur,{[kind]:has?cur[kind].filter(x=>x!==m):cur[kind].concat(m)}));};
  const same=k=>cur[k].slice().sort((a,b)=>a-b).join()===(W[k]||[]).slice().sort((a,b)=>a-b).join();
  const dirty=draft&&!(same('engulf')&&same('fvg'));
  const row=(kind,label)=><div style={{display:'grid',gridTemplateColumns:'64px 1fr',gap:8,alignItems:'center',padding:'4px 0'}}><span style={{fontSize:13}}>{label}</span>
    <div style={{display:'flex',flexWrap:'wrap',gap:4}}>{W.menu.map(m=>{const on=cur[kind].includes(m);return <button key={m} onClick={()=>flip(kind,m)} aria-pressed={on} title={(on?'Stop watching ':'Watch ')+label+' on '+ppTfName(m)+' candles'} style={{...v2.chip,height:26,padding:'0 8px',fontSize:12,...v2.mono,background:on?'var(--accent)':'transparent',color:on?'var(--accent-active-text)':'var(--text-mid)',borderColor:on?'var(--accent)':'var(--border)'}}>{ppTfName(m)}</button>;})}</div></div>;
  return <div style={{marginTop:8,borderTop:'1px solid var(--border)',paddingTop:6}}>
    <div style={v2.k}>Timeframes · you can select up to {W.max} for Engulfing and up to {W.max} for FVG · each is checked when its candle closes</div>
    {row('engulf','Engulfing')}{row('fvg','FVG')}
    {dirty&&<div style={{display:'flex',gap:8,marginTop:4}}><button onClick={()=>{window.PPLiveAct.setWatchTimeframes(cur.engulf,cur.fvg);setDraft(null);notify('Saving timeframes: Engulf '+cur.engulf.map(ppTfName).join(', ')+' · FVG '+cur.fvg.map(ppTfName).join(', '));}} style={v2.chip}>Save timeframes</button><button onClick={()=>setDraft(null)} style={v2.link}>Cancel</button></div>}
  </div>;}
function PPTodayTrades({notify}){const L=!!window.PP_LIVE;const TR=L?ppTodayTrades():PP.trades;const [open,setOpen]=React.useState(null);
  const trNet=TR.reduce((a,t)=>a+(Number(t.pnl)||0),0),trWorst=TR.reduce((a,t)=>Math.min(a,Number(t.pnl)||0),0);
  return <>
    <Fold title="Trades" dot={L&&TR.length?(trNet<0?'red':'green'):undefined} sub={L?(TR.length?TR.length+' today · net '+fmtS(trNet)+' · worst '+fmtS(trWorst):'none closed today'):TR.length+' today · tap one for “if held”'}>
      {L&&!TR.length&&<div style={{fontSize:13,color:'var(--text-dim)',padding:'4px 0'}}>No closed trades today yet.</div>}
      {TR.map((t,i)=><div key={i} style={{borderTop:i?'1px solid var(--border)':'none'}}><button onClick={()=>setOpen(open===i?null:i)} style={{display:'grid',gridTemplateColumns:'60px 1fr auto 14px',gap:12,width:'100%',padding:'8px 0',background:'none',border:'none',color:'var(--text)',fontFamily:'inherit',fontSize:13,cursor:'pointer',textAlign:'left'}}><span style={{...v2.mono,color:'var(--text-dim)'}}>{t.t}</span><span>{t.side} {t.qty} {t.sym}</span><span style={{...v2.mono,color:pc(t.pnl)}}>{fmtS(t.pnl)}</span><span style={{color:'var(--text-dim)'}}>{open===i?'▾':'›'}</span></button>
        {open===i&&<div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:12,padding:'0 0 12px 72px'}}>{[['+5 min','h5'],['+2 h','h2'],['To EOD','eod']].map(([l,k])=><Figure key={k} label={'If held '+l} value={t[k]==null?'—':fmtS(t[k])} color={t[k]==null?'var(--text-dim)':pc(t[k])} size={14}/>)}</div>}
        {open===i&&L&&window.PPTradeScorecard&&(()=>{const rc=(window.PP_RECEIPTS||[]).find(x=>String(x.side||'').toUpperCase()===String(t.side||'').toUpperCase()&&Number(x.size)===Number(t.qty)&&x.pnl!=null&&Math.round(x.pnl)===Number(t.pnl));return rc?<div style={{padding:'0 0 12px 72px'}}><PPTradeScorecard r={rc} notify={notify}/></div>:null;})()}</div>)}
      <div style={{display:'flex',gap:16,marginTop:8}}><button onClick={()=>{if(window.PP_LIVE&&window.PPLiveAct){const t=window.prompt('Paste the broker CSV text (Tradovate trade export):');if(!t)return;window.PPLiveAct.csvImport(t).then(r=>{if(r&&r.ok){const days=r.perDay||[];const tr=days.reduce((a,d)=>a+(d.n||0),0);const net=days.reduce((a,d)=>a+(d.net||0),0);notify('CSV imported: '+days.length+' day(s), '+tr+' trade(s), net '+(net<0?'-\$':'\$')+Math.abs(Math.round(net))+(r.duplicatesDropped?' (dropped '+r.duplicatesDropped+' dup)':''));}else notify('Import failed: '+(r&&r.error||'unknown'));}).catch(e=>notify('Import failed: '+e.message));}else notify('Not wired.');}} style={v2.link}>▤ Reconcile with broker export</button></div>{L&&<PPLogTrade notify={notify}/>}</Fold>
  </>;}
function PPTodayTicket(){if(window.PP_CLOUD)return null;return <Fold title="Trade ticket" sub="Manual size from your stop" aside={<span style={{fontSize:11,color:'var(--text-dim)',fontWeight:700}}>MANUAL</span>}><ManualTicket/><div style={{...v2.k,marginTop:8}}>A playbook setup can also write a ticket here — both are sized server-side. Orders from the app are <b>off</b> on this test build; you place trades in {window.ppFeedName()} and the app reads them back.</div></Fold>;}

function Today2({state,notify,today}){
  const T=PP.ticket;const L=!!window.PP_LIVE;const H=L?ppLiveHead():null;const MX=window.PP.mech;const SU=L?{bias:MX&&MX.ok?(MX.aligned?(MX.dailyTrend||'—'):'Not aligned'):'—',key:MX&&MX.ok&&MX.keyLevel?(typeof MX.keyLevel==='object'?(MX.keyLevel.price!=null?(MX.keyLevel.label?MX.keyLevel.label+' ':'')+Number(MX.keyLevel.price).toFixed(2):'—'):String(MX.keyLevel)):'—',engulf:window.PP.lastEngulf||'—'}:{bias:'Conflicted',key:'21,340.00',engulf:'15M bearish 19:15'};
  const ph=usePPPhase();
  if(state==='empty') return <EmptyState title="Your first session starts here" body="Run the checklist, mark your zones, then trade. Maru draws himself from what happens."/>;
  const pbFold=<PPTodayPlaybooks notify={notify}/>;
  const monFold=<PPTodayMonitors notify={notify}/>;
  const trFold=<PPTodayTrades notify={notify}/>;
  if(L)return <div data-tour="today">
    <PPArmedSetup notify={notify}/>
    <div style={{display:'flex',alignItems:'center',gap:12,padding:'16px 0 8px'}}><div style={{flex:1}}><div style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:19}}>{L?H.date:'Friday 24/10/2026'}</div><div style={v2.k}>{L?H.sub:'NY session open · 19:00–21:00 IST · Stage 1, day 23 of 30'}</div></div>
      <button onClick={()=>{if(window.PP_LIVE&&window.PPLiveChatSend){window.PPLiveChatSend(window.PP_CLOUD?'Full analysis: read 4H, 1H and 15M structure — the bias and key levels.':'Full analysis: read 4H, 1H and 15M structure — give me the setup, bias and key levels.');}else notify('🔒 Full analysis not wired.');}} style={v2.chip}>◎ Full analysis</button></div>
    <PPDeskGrid min={290}>
      <PPDeskGroup id="before" title="Before" hint="the market, your levels, the setup" now={ph==='before'}>
        <DeskItem id="levels" title="Levels"><div style={{margin:'8px 0'}}><PPLevelsLadder/></div></DeskItem>
        <PPMarketBrief notify={notify}/>
        <DeskItem id="side-band" title="Which side"><PPSideBand/></DeskItem>
        <PPFrameworkNow/>
        <PPGoldBrief/>
        <Fold title="Before this trade" sub="Setup checks, then the ticket"><PPBeforeTrade notify={notify}/></Fold>
        <PPTradingMode notify={notify}/>
        {pbFold}
      </PPDeskGroup>
      <PPDeskGroup id="during" title="During" hint="the ticket, signals and monitors" now={ph==='during'}>
        <PPTodayTicket/>
        <PPOfferTicket notify={notify}/>
        <PPSignals/>
        {monFold}
      </PPDeskGroup>
      <PPDeskGroup id="after" title="After" hint="your exit, trades and notes" now={ph==='after'}>
        <PPLastExit/>
        {trFold}
        <PPPerformance/>
        <PPDailyNote notify={notify}/>
        <PPCoachNote notify={notify}/>
        <PPSessions/>
      </PPDeskGroup>
    </PPDeskGrid>
  </div>;
  return <div data-tour="today">
    {L&&<PPArmedSetup notify={notify}/>}
    <div style={{display:'flex',alignItems:'center',gap:12,padding:'16px 0 8px'}}><div style={{flex:1}}><div style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:19}}>{L?H.date:'Friday 24/10/2026'}</div><div style={v2.k}>{L?H.sub:'NY session open · 19:00–21:00 IST · Stage 1, day 23 of 30'}</div></div>
      <button onClick={()=>{if(window.PP_LIVE&&window.PPLiveChatSend){window.PPLiveChatSend(window.PP_CLOUD?'Full analysis: read 4H, 1H and 15M structure — the bias and key levels.':'Full analysis: read 4H, 1H and 15M structure — give me the setup, bias and key levels.');}else notify('🔒 Full analysis not wired.');}} style={v2.chip}>◎ Full analysis</button></div>
    {L&&<PPMarketBrief notify={notify}/>}
    {!L&&<Fold title="Brief" sub="Overnight range, gaps, cross-market, event risk">{Object.entries(PP.brief).map(([k,v])=><VKV key={k} k={k[0].toUpperCase()+k.slice(1)} v={v}/>)}<div style={{...v2.k,marginTop:4}}>Describes the tape only — no direction, no setup.</div></Fold>}
    {L&&<PPSideBand/>}
    {!L&&<Fold title="Setup" sub="Bias · key level · framework · last signal">
      <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:16,marginBottom:12}}><Figure label="Bias" value={SU.bias} size={16}/><Figure label="Key level" value={SU.key} size={16}/><Figure label="Last engulf" value={SU.engulf} size={14}/></div>
      {L&&<div style={v2.k}>Framework steps are ticked off in the Checklist tab — nothing is pre-ticked here.</div>}{!L&&PP.framework.map(([l,d],i)=><div key={i} style={{display:'flex',gap:8,fontSize:13,padding:'4px 0',color:d?'var(--text-dim)':'var(--text)'}}><span style={{color:d?'var(--green)':'var(--text-dim)'}}>{d?'✓':'○'}</span>{i+1}. {l}</div>)}</Fold>}
    {L&&<Fold title="Before this trade" sub="Setup checks, then the ticket"><PPBeforeTrade notify={notify}/></Fold>}{L?<PPTodayTicket/>:<>
    <Fold title="Trade ticket" sub={T.side+' '+T.qty+' · '+T.playbook} aside={<span style={{fontSize:11,color:'var(--amber)',fontWeight:700}}>AWAITING CONFIRM</span>}>
      <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:12}}><Figure label="Entry" value={T.entry.toFixed(2)} size={15}/><Figure label="Stop" value={T.stop.toFixed(2)} color="var(--red)" size={15}/><Figure label="Target" value={T.target.toFixed(2)} color="var(--green)" size={15}/><Figure label="Risk / reward" value={'$'+T.risk+' / $'+T.reward} size={15}/></div>
      <div style={{display:'flex',gap:8,marginTop:12}}><button onClick={()=>notify('🔒 Sample ticket — nothing is sent. Real tickets come from a Judge GO.')} style={{...v2.chip,background:'var(--accent)',color:'var(--accent-active-text)',border:'none',height:34,fontWeight:600}}>Confirm to place</button><button onClick={()=>notify('Ticket dismissed.')} style={{...v2.chip,height:34}}>Dismiss</button></div>
      <div style={{...v2.k,marginTop:8}}>Nothing is sent without your click. Only available in ASSIST.</div></Fold>
    </>}
    {pbFold}
    {L&&<><PPFrameworkNow/><PPSignals/><PPPerformance/><PPTradingMode notify={notify}/><PPCoachNote notify={notify}/><PPOfferTicket notify={notify}/><PPDailyNote notify={notify}/><PPLastExit/><PPGoldBrief/><PPSessions/></>}
    {monFold}
    {trFold}
  </div>;}

/* Checklist — all 12 sections, collapsible. Everything a section shows is either saved
 * per account per day (ck_history__<slot>) or read live; nothing here is pre-filled in LIVE. */
function CkField({value,onCommit,area,...rest}){const [v,setV]=React.useState(value||'');React.useEffect(()=>setV(value||''),[value]);
  const p={value:v,onChange:e=>setV(e.target.value),onBlur:()=>{if(v!==(value||''))onCommit(v);},...rest};return area?<textarea {...p}/>:<input {...p}/>;}
function ppCkWeek(all){const now=new Date(Date.now()+5.5*3600e3),dow=(now.getUTCDay()+6)%7;let done=0;for(let i=0;i<=dow;i++){const k=new Date(+now-i*864e5).toISOString().slice(0,10);if(all&&all[k]&&all[k].doneAt)done++;}return {done,days:Math.min(dow+1,5)};}
function Checklist2({notify}){if(window.PP_LIVE)return <div data-tour="checklist"><PPPreflight notify={notify}/><Fold title="Before this trade" sub="Setup checks for each trade"><PPBeforeTrade notify={notify}/></Fold></div>;return <Checklist2Sample notify={notify}/>;}
function Checklist2Sample({notify}){const [ck,setCk]=React.useState(null);const [hist,setHist]=React.useState(null);const D0={loop:true,screen:true,body:true,session:true,plan:true,playbook:true,framework:true,htf:false,liq:false,entry:false,risk:false,weekly:false};const B0={gym:'High',sleep:'OK',nap:'Yes',stress:'2 min breathing',sess:'New York'};
  const LV=!!window.PP_LIVE;const iso=ppIstISO();
  React.useEffect(()=>{if(!LV||!window.PPLiveAct)return;let dead=false;window.PPLiveAct.ckLoad().then(all=>{if(dead)return;setHist(all||{});setCk(all&&all[iso]?all[iso]:null);window.PPLiveAct.ckPublish(all);}).catch(e=>notify('⚠ Could not read the checklist: '+e.message,'warn'));return()=>{dead=true;};},[LV,iso]);
  const d=LV?((ck&&ck.d)||Object.fromEntries(Object.keys(D0).map(k=>[k,false]))):(ck&&ck.d)||D0;const b=(ck&&ck.b)||(LV?{}:B0);
  const [saveErr,setSaveErr]=React.useState(null);const logic=window.ChecklistLogic;
  const persist=e=>{setCk(e);setHist(h=>({...(h||{}),[iso]:e}));window.PP_CK_DONE=!!(e&&e.doneAt);window.PP_CK_N=Object.values((e&&e.d)||{}).filter(Boolean).length;if(LV&&window.PPLiveAct)window.PPLiveAct.ckSave(iso,e).then(r=>{if(r&&r.ok===false)throw new Error('the server refused the save');setSaveErr(null);}).catch(err=>{setSaveErr(err.message);notify('⚠ Checklist NOT saved: '+err.message,'warn');});};
  const setD=x=>persist({d:x,b,ts:new Date().toISOString()}); // changing an item withdraws an earlier "done"
  const setB=x=>persist({...(ck||{}),d,b:x,ts:new Date().toISOString()});const sb=(k,v)=>setB({...b,[k]:v});
  // A tick withdraws an earlier "done", and a fully ticked section marks itself.
  const tick=(key,on)=>{const ticks={...(b.ticks||{}),[key]:on},sec=key.split('.')[0],all=PP_CK_ITEMS[sec].every(([id])=>ticks[sec+'.'+id]);persist({d:{...d,[sec]:all},b:{...b,ticks},ts:new Date().toISOString()});};
  const reset=()=>{if(!window.confirm('Reset today’s checklist? All ticks and notes for today are cleared.'))return;persist(null);notify('Checklist reset for today.');};
  const n=Object.values(d).filter(Boolean).length;const mk=k=>({done:d[k],aside:<span onClick={e=>{e.stopPropagation();setD({...d,[k]:!d[k]});}} style={{...v2.link,fontSize:11.5}}>{d[k]?'undo':'mark done'}</span>});
  const sel=(k,opts)=><select style={vin} value={b[k]||''} onChange={e=>sb(k,e.target.value)}><option value="">—</option>{opts.map(o=><option key={o}>{o}</option>)}</select>;
  const autoSess=()=>{const t=new Date(Date.now()+5.5*3600e3),m=t.getUTCHours()*60+t.getUTCMinutes();const w=((window.PP_RULES||{}).sessionWindowsIST||[]).find(x=>m>=x.startMin&&m<x.endMin);sb('sess',w&&w.name==='NY'?'New York':w&&w.name==='London'?'London 13:30–15:00':'None');};
  const P=PP.dayPlan||{},M=window.PP.mech,wk=ppCkWeek(hist),fw=b.fw||[];const ready=n===12,doneAt=ck&&ck.doneAt;const ticks=b.ticks||{};const R=LV?ppCkReadiness(b,logic,window.PP_NEWS_BLACKOUT):null;const streak=LV?ppCkStreak(hist,iso,logic):0;const screenTrend=LV?ppCkScreenTrend(hist,logic):[];const yest=LV&&hist?hist[Object.keys(hist).filter(k=>k<iso).sort().pop()]:null;
  const markDone=()=>{if(!ready){notify((12-n)+' section'+(12-n===1?'':'s')+' still open — finish them first.');return;}const ts=new Date().toISOString();persist({d,b,ts,doneAt:ts,tier:R&&R.tier,score:R&&R.score});if(LV&&window.PPLiveAct)window.PPLiveAct.ckDone({d,b,ts,date:iso,tier:R&&R.tier,score:R&&R.score});notify('Pre-trade done — saved to this account.');};
  return <div data-tour="checklist">
    {saveErr&&<div role="alert" style={{background:'var(--red)',color:'#fff',fontSize:12.5,fontWeight:700,padding:'8px 12px',borderRadius:'var(--radius-btn)',marginTop:8}}>⚠ NOT SAVING: this checklist is not being recorded ({saveErr}).</div>}
    <div style={{display:'flex',alignItems:'center',gap:12,padding:'16px 0 8px'}}><span style={{...v2.mono,fontSize:22,fontWeight:600}}>{n}/12</span><span style={{fontSize:11,fontWeight:800,letterSpacing:'.06em',padding:'2px 8px',borderRadius:5,border:'1px solid '+(doneAt?'var(--green)':'var(--amber)'),color:doneAt?'var(--green)':'var(--amber)'}}>{doneAt?'DONE':'NOT DONE'}</span><span style={v2.k}>{LV?(doneAt?'done '+new Date(doneAt).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):ck&&ck.skipped?'skipped today':ck&&ck.ts?'saved '+new Date(ck.ts).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):'not started'):'🔥 streak 2'}</span><span style={{flex:1}}></span>
      <button onClick={markDone} aria-disabled={!ready} style={{...v2.chip,background:'var(--accent)',color:'var(--accent-active-text)',border:'none',fontWeight:600,opacity:ready?1:.5}}>✓ Pre-trade done</button><button onClick={()=>{persist({d,b,skipped:true,ts:new Date().toISOString()});notify('Checklist skipped today — logged.');}} style={v2.chip}>Skip today</button>{LV&&<button onClick={reset} style={v2.chip}>Reset</button>}</div>
    {LV&&R&&<div role="status" style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',fontSize:13,padding:'8px 12px',margin:'0 0 8px',border:'1px solid '+(R.tier==='GO'?'var(--green)':R.tier==='CAUTION'?'var(--amber)':R.tier?'var(--red)':'var(--border)'),borderRadius:'var(--radius-tile)'}}>{R.tier&&<b>{R.tier}{R.score!=null?' · '+R.score+'/10':''}</b>}<span style={{flex:1}}>{R.verdict}</span>{streak>0&&<span style={v2.k}>{streak} day streak</span>}</div>}
    <Fold title="Loop focus" {...mk('loop')} sub={LV?'one thing for today':'from yesterday’s checker'}>{LV?<><CkField value={b.loop} onCommit={v=>sb('loop',v)} placeholder="The one thing to hold today" style={vin}/>{yest&&yest.b&&yest.b.loop&&<div style={{...v2.k,marginTop:4}}>Last focus: {yest.b.loop}</div>}</>:<div style={{fontSize:13,lineHeight:1.55}}>ONE direction today. Pick the bias, trade it, and if you are wrong — you are done, not flipped. <span style={v2.k}>streak 0/5</span></div>}</Fold>
    <Fold title="Weekend screen time" {...mk('screen')}><div style={{display:'flex',gap:8,alignItems:'center'}}><CkField value={b.screen} onCommit={v=>sb('screen',v)} placeholder="hours" inputMode="decimal" style={{...vin,width:120}}/><span style={v2.k}>hours this week · not part of the gate</span></div></Fold>
    <Fold title="Body check" {...mk('body')}><div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>{[['Gym today','gym',['High','Low','Rest']],['Sleep','sleep',['Good','OK','Poor']],['Nap before NY','nap',['Yes','No']],['Stress routine','stress',['Recording on','2 min breathing','Phone away']]].map(([l,k,o])=><div key={k}><div style={vlbl}>{l}</div><VChips opts={o} val={b[k]} set={v=>sb(k,v)}/></div>)}</div></Fold>
    <Fold title="Trading session" {...mk('session')}><div style={{display:'flex',gap:8,alignItems:'center'}}><VChips opts={['London 13:30–15:00','New York','None']} val={b.sess} set={v=>sb('sess',v)}/><button onClick={autoSess} style={v2.link}>Auto</button></div>{LV&&ppSessReminder(b.sess)&&<div style={{...v2.k,marginTop:8}}>{ppSessReminder(b.sess)}</div>}</Fold>
    <Fold title="Today’s plan" {...mk('plan')}><div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}>{[['Daily bias','bias',['Conflicted — wait','Long','Short']],['Max trades','maxT',['2','3','5']],['4H bias','b4h',['Conflicted','Bull','Bear']],['1H bias','b1h',['Conflicted','Bull','Bear']]].map(([l,k,o])=><label key={k}><div style={vlbl}>{l}</div>{sel(k,o)}</label>)}{[['Key levels','levels'],['First news event','news'],['Session focus','focus']].map(([l,k])=><label key={k}><div style={vlbl}>{l}</div><CkField value={b[k]} onCommit={v=>sb(k,v)} placeholder={k==='levels'?'PDH 21450, PDL 21210':''} style={vin}/></label>)}</div></Fold>
    <Fold title="Playbook" {...mk('playbook')}><VChips opts={['A · 15M engulf','B · London sweep']} val={b.pb} set={v=>sb('pb',v)}/></Fold>
    <Fold title="5-step framework" {...mk('framework')}>{PP.framework.map(([l],i)=><label key={i} style={{display:'flex',gap:8,fontSize:13,padding:'4px 0'}}><input type="checkbox" checked={!!fw[i]} onChange={e=>{const x=[...fw];x[i]=e.target.checked;sb('fw',x);}} style={{accentColor:'var(--accent)'}}/>{l}</label>)}</Fold>
    <Fold title="HTF alignment" {...mk('htf')}>{LV&&<CkTicks sec="htf" ticks={ticks} set={tick}/>}<div style={{fontSize:13,color:'var(--text-mid)'}}>4H and 1H must agree before a 15M entry. {LV?(M&&M.ok?<>Now: 4H <b style={{color:'var(--text)'}}>{M.dailyTrend||'—'}</b>, 1H <b style={{color:'var(--text)'}}>{M.hourTrend||'—'}</b> — <b style={{color:'var(--text)'}}>{M.aligned?'aligned':'not aligned'}</b>.</>:'No chart read yet.'):<>Today: <b style={{color:'var(--text)'}}>they don’t</b>.</>}</div></Fold>
    <Fold title="Liquidity & structure" {...mk('liq')}>{LV&&<CkTicks sec="liq" ticks={ticks} set={tick}/>}<CkField area rows="2" value={b.liq} onCommit={v=>sb('liq',v)} placeholder="Which side was taken? Where is the next pool?" style={vin}/></Fold>
    <Fold title="5M entry" {...mk('entry')}>{LV&&<CkTicks sec="entry" ticks={ticks} set={tick}/>}<div style={{fontSize:13,color:'var(--text-mid)'}}>Wait for a 5M close back inside the zone. No market orders on the first touch.</div></Fold>
    <Fold title="Risk gate" {...mk('risk')}>{LV&&<CkTicks sec="risk" ticks={ticks} set={tick}/>}{LV?<><VKV k="Day stop" v={PPLimitText(P,'dayStop',v=>v!=null?'−$'+v:'—')}/><VKV k="Per-trade max loss" v={PPLimitText(P,'perTradeMaxLoss',v=>v!=null?'$'+v:'—')}/><VKV k="Stops left" v={P.stopsLeft??'—'}/><VKV k="Size cap" v={PPLimitText(P,'sizeCap',v=>v||'—')}/></>:<><VKV k="Risk per trade" v="$64 (2 × 8 pt)"/><VKV k="Stops left today" v="2"/><VKV k="Inside size cap" v="yes" c="var(--green)"/></>}</Fold>
    <Fold title="Weekly trend" {...mk('weekly')}><div style={{fontSize:13,color:'var(--text-mid)'}}>{LV?(hist?'Checklist completed '+wk.done+' of '+wk.days+' days this week.':'Reading this week…'):'Checklist completed 4 of 5 days this week.'}</div>{screenTrend.map(([k,v])=><VKV key={k} k={k+' screen time'} v={v+'h'}/>)}</Fold>
  </div>;}

/* Review — Month / Week, forensics, journal */
/* 4c: 20-trade odds calibration — were the odds right? Reads the saved
 * /api/pp-odds-history and shows the predicted target/stop/neither + breach facts. */
function OddsCalibration(){
  const [h,setH]=React.useState(null);
  React.useEffect(()=>{fetch('/api/pp-odds-history',{cache:'no-store'}).then(r=>r.json()).then(x=>setH(x)).catch(()=>{});},[]);
  if(!h||!h.ok||!h.records||!h.records.length)return <Fold title="Odds calibration" sub="0 saved · size a trade to start"><div style={{...v2.k,padding:'4px 0',lineHeight:1.5}}>No odds checks saved yet. The odds check runs when you size a trade; after 20 trades this panel grades whether the odds were right.</div></Fold>;
  const recs=[...h.records].reverse();
  const fmtP=p=>p!=null?(p*100).toFixed(0)+'%':'—';
  return <Fold title="Odds calibration" sub={h.count+' saved · '+(h.count>=20?'20+ — ready to grade':'need 20 to grade')}>
    <div style={{...v2.k,marginBottom:8}}>Were the odds right? One row per pre-trade odds check — predicted target-first / stop-first / neither, plus what the stop would have cost.</div>
    <table style={{width:'100%',borderCollapse:'collapse',fontSize:12.5,fontVariantNumeric:'tabular-nums'}}><thead><tr>{['When','Trade','Target','Stop','Neither','Stop cost','Breach day?','Breach floor?'].map(x=><th key={x} style={{...vlbl,textAlign:'left',padding:'4px 4px',borderBottom:'1px solid var(--border)'}}>{x}</th>)}</tr></thead><tbody>{recs.slice(0,20).map((r,i)=>{const q=r.result||{};return <tr key={i} style={{borderBottom:'1px solid var(--border)'}}>{[new Date(r.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),(r.side||'').toUpperCase()+' '+(r.size||'')+' '+(r.symbol||''),fmtP(q.pTarget),fmtP(q.pStop),fmtP(q.pNeither),q.stopCostUsd!=null?'$'+q.stopCostUsd:'—',q.wouldBreachDailyStop?'yes':'no',q.wouldBreachFloor?'yes':'no'].map((c,j)=><td key={j} style={{padding:'4px 4px',fontFamily:'var(--font-mono)',color:(j===6||j===7)&&c==='yes'?'var(--red)':'var(--text)'}}>{c}</td>)}</tr>})}</tbody></table>
  </Fold>;
}
function ppMonthStats(){
  if(!window.PP_LIVE)return [['Net P&L','+$1,265','var(--green)'],['Win rate','61%'],['Profit factor','2.07'],['Avg W / L','$166 / $97'],['Expectancy','+$70'],['Green days','11 / 18']];
  const mon=ppIstISO().slice(0,7);const rows=(PP.journalTrades||[]).filter(t=>(t.iso||'').slice(0,7)===mon);const ds=(PP.days||[]).filter(d=>(d.iso||'').slice(0,7)===mon);
  if(!rows.length&&!ds.length)return [['Net P&L','—'],['Win rate','—'],['Profit factor','—'],['Avg W / L','—'],['Expectancy','—'],['Green days','—']];
  const w=rows.filter(t=>t.pnl>0),l=rows.filter(t=>t.pnl<0);const gw=w.reduce((a,t)=>a+t.pnl,0),gl=-l.reduce((a,t)=>a+t.pnl,0);
  const tot=rows.reduce((a,t)=>a+t.pnl,0);const net=ds.length?ds.reduce((a,d)=>a+d.pnl,0):tot;
  return [['Net P&L',fmtS(net),pc(net)],['Win rate',rows.length?Math.round(w.length/rows.length*100)+'%':'—'],['Profit factor',gl?(gw/gl).toFixed(2):'—'],['Avg W / L',(w.length?fmt(window.SizeWords.roundMoney(gw/w.length)):'—')+' / '+(l.length?fmt(window.SizeWords.roundMoney(gl/l.length)):'—')],['Expectancy',rows.length?fmtS(window.SizeWords.roundMoney(tot/rows.length)):'—'],['Green days',ds.length?ds.filter(d=>d.pnl>0).length+' / '+ds.length:'—']];}
function ppQuadrants(){
  if(!window.PP_LIVE)return [['Earned it','2','var(--green)'],['Got away with it','1','var(--amber)'],['Cost of business','1','var(--text-mid)'],['Self-inflicted','1','var(--red)']];
  const q=PP.week&&PP.week.quad;const f=k=>q&&q[k]!=null?String(q[k]):'—';
  return [['Earned it',f('earned'),'var(--green)'],['Got away with it',f('gotAway'),'var(--amber)'],['Cost of business',f('badLuck'),'var(--text-mid)'],['Self-inflicted',f('selfInflicted'),'var(--red)']];}
function ppLossParts(){
  if(!window.PP_LIVE)return [['Revenge re-entry',140,'var(--red)'],['Oversized',90,'var(--amber)'],['Cut winner early',60,'var(--accent)'],['Outside session',40,'var(--text-dim)']];
  const a=PP.week&&PP.week.attribution;const cols=['var(--red)','var(--amber)','var(--accent)','var(--text-dim)','var(--text-mid)','var(--surface3)'];
  return ((a&&a.slices)||[]).filter(s=>s.loss<0).map((s,i)=>[s.label,Math.abs(s.loss),cols[i%cols.length]]);}
function ppForensicRows(F,ff){const r=F.rows||[];if(!window.PP_LIVE||ff==='all')return r;const meas=x=>x[6]!=='—'||x[7]!=='—';return r.filter(x=>ff==='m'?meas(x):!meas(x));}
function ppForensicChips(F){
  if(!window.PP_LIVE)return [{value:'all',label:'All (93)'},{value:'m',label:'Measured (7)'},{value:'n',label:'Not measured (86)'}];
  const r=F.rows||[];const m=r.filter(x=>x[6]!=='—'||x[7]!=='—').length;
  return [{value:'all',label:'All ('+r.length+')'},{value:'m',label:'Measured ('+m+')'},{value:'n',label:'Not measured ('+(r.length-m)+')'}];}
/* Review's sections as their own blocks (2026-11-04), shared by Review and the Process and Money tabs. */
function PPReviewStats(){return <Fold title="Stats" dot={(ppMonthStats()[0]||[])[2]||undefined} sub={ppMonthStats().slice(0,2).map(([k,v])=>k+' '+v).join(' · ')}><div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:12}}>{ppMonthStats().map(([k,v,c])=><Figure key={k} label={k} value={v} color={c} size={17}/>)}</div></Fold>;}
function PPReviewCalendar(){const days=PP.days;const [mv,setMv]=React.useState('calendar');return <Fold title="Calendar · Marus · Equity" aside={<span onClick={e=>e.stopPropagation()}><VSeg options={['calendar','marus','equity']} value={mv} onChange={setMv} size={11}/></span>}>{mv==='calendar'?<Calendar days={days}/>:mv==='marus'?<div style={{display:'flex',alignItems:'flex-end',gap:8,overflowX:'auto'}}>{days.map(d=><Maru key={d.d} pnl={d.pnl} peak={d.peak} trough={d.trough} height={78} eyes={false}/>)}</div>:<Equity days={days}/>}</Fold>;}
function PPReviewWeekKPIs(){const W=PP.week;return <Fold title="Week KPIs"><div style={{display:'grid',gridTemplateColumns:'repeat(6,1fr)',gap:8}}>{W.kpis.map(([k,v,c])=><Figure key={k} label={k} value={v} color={c?'var(--'+c+')':undefined} size={16}/>)}</div></Fold>;}
function PPReviewDayByDay(){const days=PP.days,W=PP.week;return <Fold title="Day by day"><div style={{display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:8}}>{(window.PP_LIVE&&W.from?days.filter(d=>d.iso>=W.from&&d.iso<=W.to):days.slice(-5)).map(d=><div key={d.d} style={{textAlign:'center'}}><Maru pnl={d.pnl} peak={d.peak} trough={d.trough} height={70}/><div style={{...v2.mono,fontSize:12,color:pc(d.pnl)}}>{fmtS(d.pnl)}</div><FormTag form={maruForm(d)}/></div>)}</div></Fold>;}
function PPReviewQuadrants(){return <Fold title="Money × process"><div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}>{ppQuadrants().map(([t,n,c])=><div key={t} style={{padding:'8px 12px',background:'var(--surface2)',borderRadius:'var(--radius-tile)'}}><div style={{fontSize:11,fontWeight:700,color:c}}>{t}</div><div style={{...v2.mono,fontSize:20,color:c}}>{n}</div></div>)}</div></Fold>;}
function PPReviewInsights(){const days=PP.days;return <Fold title="Insights & patterns" sub={window.PP_LIVE?(days.length+' sessions, all time'):'3 Wick days in 18, all after a second loss'}><div style={{display:'grid',gap:8,marginBottom:12}}>{[...days].reverse().slice(0,3).map(d=><div key={d.d} style={{display:'grid',gridTemplateColumns:'auto 90px 70px 1fr',gap:12,alignItems:'center',padding:'8px 8px',background:'var(--surface2)',borderRadius:'var(--radius-tile)',fontSize:12.5}}><Maru pnl={d.pnl} peak={d.peak} trough={d.trough} height={30} eyes={false}/><span>{d.dow} {d.d}</span><span style={{...v2.mono,color:pc(d.pnl)}}>{fmtS(d.pnl)}</span><span style={{color:'var(--text-mid)'}}>{d.revenge?'Re-entered after a stop — the pattern to break.':d.giveback>d.pnl?'Gave back more than kept. Take 1R first.':'Clean: inside size, no chase.'}</span></div>)}</div><div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:12}}>{MARU_FORMS.map(f=><div key={f.id} style={{display:'flex',gap:8,alignItems:'center'}}><Maru {...f.day} height={56}/><div><b style={{fontSize:13}}>{f.name}</b><div style={{...v2.k,lineHeight:1.4}}>{f.meaning}</div></div></div>)}</div></Fold>;}
function PPReviewCommit(){const W=PP.week;return <Fold title="Notes & commitment"><div style={{fontSize:13}}>{W.commit}</div>{window.PP_LIVE?<div style={v2.k}>Edit your commitment and doctrine in Week tools.</div>:<textarea rows="2" style={{...vin,marginTop:8}} placeholder="Add a note for next week"></textarea>}</Fold>;}
function PPReviewLossParts(){return <Fold title="Where the losses came from" sub={(()=>{const p=ppLossParts().slice().sort((a,b)=>b[1]-a[1])[0];return p&&p[1]?'Mostly '+p[0]:'Loss attribution, one cause per losing trade';})()}><div style={{display:'flex',gap:20,alignItems:'center',flexWrap:'wrap'}}>{(()=>{const parts=ppLossParts();const tot=parts.reduce((a,p)=>a+p[1],0);if(!tot)return <div style={v2.k}>{window.PP_LIVE?'No losing trades this week — nothing to attribute.':''}</div>;let acc=0;const R=52,C=2*Math.PI*R;return <><svg width="140" height="140" viewBox="0 0 140 140">{parts.map(([n,v,c])=>{const len=v/tot*C;const el=<circle key={n} cx="70" cy="70" r={R} fill="none" stroke={c} strokeWidth="18" strokeDasharray={len+' '+(C-len)} strokeDashoffset={-acc} transform="rotate(-90 70 70)"/>;acc+=len;return el;})}<text x="70" y="68" textAnchor="middle" fontSize="17" fontWeight="700" fill="var(--text)" fontFamily="var(--font-mono)">{fmt(-tot)}</text><text x="70" y="86" textAnchor="middle" fontSize="9" fill="var(--text-dim)">lost this week</text></svg><div style={{display:'grid',gap:4,fontSize:12.5}}>{parts.map(([n,v,c])=><div key={n} style={{display:'flex',gap:8,alignItems:'center'}}><span style={{width:10,height:10,borderRadius:2,background:c}}></span><span style={{minWidth:130}}>{n}</span><span style={v2.mono}>{fmt(-v)}</span></div>)}</div></>;})()}</div></Fold>;}
function PPReviewForensics(){const F=PP.forensics,L=!!window.PP_LIVE;const [ff,setFf]=React.useState('all');return <Fold title="Forensics" sub={F.coverage}><div style={{marginBottom:8}}><VSeg options={ppForensicChips(F)} value={ff} onChange={setFf} size={11}/></div>
      <table style={{width:'100%',borderCollapse:'collapse',fontSize:12.5,fontVariantNumeric:'tabular-nums'}}><thead><tr>{['Day','In','Side','Size','P&L','Hold','MAE','MFE'].map(h=><th key={h} style={{...vlbl,textAlign:'left',padding:'4px 4px',borderBottom:'1px solid var(--border)'}}>{h}</th>)}</tr></thead><tbody>{ppForensicRows(F,ff).map((r,i)=><tr key={i} style={{borderBottom:'1px solid var(--border)'}}>{r.map((c,j)=><td key={j} style={{padding:'8px 4px',fontFamily:j>3?'var(--font-mono)':'inherit',color:j===4?pc(c):'var(--text)'}}>{j===4?fmtS(c):j>5?c+' pt':c}</td>)}</tr>)}</tbody></table></Fold>;}

function Review2({state,notify}){const [view,setView]=React.useState('month');const [jo,setJo]=React.useState(-1);
  if(state==='empty') return <EmptyState title="Nothing to review yet" body="Your calendar, Marus and patterns appear after the first logged session."/>;
  const days=PP.days,W=PP.week,F=PP.forensics;
  return <div data-tour="review">{window.PP_LIVE&&<DeskItem id="summary" title="Summary"><PPSummary/></DeskItem>}
    <div style={{display:'flex',alignItems:'center',gap:12,padding:'16px 0 8px'}}><VSeg options={[{value:'month',label:'Month'},{value:'week',label:'Week'}]} value={view} onChange={setView}/><span style={{flex:1}}></span><span style={v2.k}>{view==='month'?(window.PP_LIVE?new Date().toLocaleString('en-GB',{month:'long',year:'numeric',timeZone:'Asia/Kolkata'}):'October 2026')+' · '+(window.PP_LIVE?days.filter(d=>(d.iso||'').slice(0,7)===ppIstISO().slice(0,7)).length:days.length)+' sessions':W.key+' · '+W.range}</span></div>
    {view==='week'&&<>
      <div style={{padding:'8px 12px',borderLeft:'3px solid var(--amber)',background:'var(--amber-dim)',fontSize:13.5,fontWeight:600,margin:'4px 0 8px'}}>{W.verdict}</div>
    </>}
    <PPDeskGrid min={290}>
      <PPDeskGroup id="money" title="Money" hint="what the account did">
      {view==='month'?<>
      <PPReviewStats/>
      <PPReviewCalendar/>
      </>:<>
      <PPReviewWeekKPIs/>
      <PPReviewDayByDay/>
      <PPReviewQuadrants/>
      </>}
      {window.PP_LIVE&&<PPSurvival/>}
      </PPDeskGroup>
      <PPDeskGroup id="process" title="Process" hint="how you traded">
      {window.PP_LIVE&&<><PPScorecard/><PPShadowLedger/></>}
      {view==='month'?<>
      {!window.PP_LIVE&&<Fold title="Discipline radar"><div style={{display:'grid',placeItems:'center'}}><Radar vals={{Rules:82,Risk:74,Edge:58,Process:79,Consistency:66}}/></div></Fold>}
      <PPReviewInsights/>
      </>:<>
      <PPReviewCommit/>
      </>}
      {window.PP_LIVE&&<PPWeekTools notify={notify}/>}
      </PPDeskGroup>
      <PPDeskGroup id="patterns" title="Patterns" hint="what keeps repeating">
      {window.PP_LIVE&&<PPRedDays/>}
      {view==='week'&&<>
      <PPReviewLossParts/>
      </>}
      {window.PP_LIVE&&<><PPPatternMemory/><PPPastReviews/></>}
      </PPDeskGroup>
      <PPDeskGroup id="deep" title="Deep dive" hint="trade by trade" full>
      {window.PP_LIVE&&<PPForensicsDepth/>}
      <OddsCalibration/>
    <PPReviewForensics/>
      </PPDeskGroup>
    </PPDeskGrid>
    <div style={{padding:'8px 0',fontSize:12.5,color:'var(--text-dim)'}}>Full daily journal with every trade lives in the <b style={{color:'var(--text)'}}>Journal</b> tab.</div>
  </div>;}

/* Rules' sections as their own blocks (2026-11-04), shared by Rules and the Process and Setup tabs. */
function PPRulesEnforced(){return <Fold title="Rules as enforced" sub={window.PP_LIVE?PP.rules.length+' limits':PP.rules.length+' limits · each with the day it changed'}>{PP.rules.map(([k,v,d,why])=><div key={k} style={{display:'grid',gridTemplateColumns:'150px 1fr auto',gap:12,padding:'8px 0',borderBottom:'1px solid var(--border)',fontSize:13}}><span style={{color:'var(--text-mid)'}}>{k}</span><span style={v2.mono}>{v}</span><span style={{...v2.k,textAlign:'right'}}>{d}{why?' · '+why:''}</span></div>)}<div style={{...v2.k,marginTop:8}}>Source: rules.json, read at runtime. Edit it there, not here.</div></Fold>;}
function PPRulesAlignment({notify}){const [mind,setMind]=React.useState(PP.mind);const [nv,setNv]=React.useState('');return <Fold title="Alignment · notes & armed lessons" sub={mind.filter(m=>m[0]==='Armed').length+' armed'}>{mind.map(([t,x],i)=><div key={i} style={{display:'flex',gap:8,padding:'4px 0',fontSize:13}}><span style={{fontSize:10,fontWeight:800,letterSpacing:'.06em',color:t==='Armed'?'var(--accent)':'var(--text-dim)',width:48,flex:'none',paddingTop:2}}>{t.toUpperCase()}</span><span>{x}</span></div>)}
      <div style={{display:'flex',gap:8,marginTop:8}}><input value={nv} onChange={e=>setNv(e.target.value)} placeholder="New note or lesson" style={vin}/><button onClick={()=>{if(!nv)return;if(window.PP_LIVE&&window.PPLiveAct){window.PPLiveAct.mindAdd(nv).then(()=>{setMind([['Note',nv],...mind]);setNv('');notify('Saved to your Alignment notes ✓');}).catch(e=>notify('Could not save the note: '+e.message,'warn'));}else{setMind([...mind,['Note',nv]]);setNv('');}}} style={v2.chip}>+ Add entry</button></div></Fold>;}
function PPRulesBasics(){return <Fold title="Prop-firm basics" sub="Plain-English for a new trader">{PP.basics.map(([k,v])=><div key={k} style={{padding:'8px 0',borderBottom:'1px solid var(--border)'}}><div style={{fontSize:13,fontWeight:600}}>{k}</div><div style={{fontSize:12.5,color:'var(--text-mid)',lineHeight:1.5,marginTop:2}}>{v}</div></div>)}<div style={{...v2.k,marginTop:8}}>Ask Jessi any of these in the chat for more. 💬</div></Fold>;}
function PPFirmDirectory(){return <Fold title="Firm directory" sub="Common futures & forex prop firms — reference, not a recommendation">{(window.SizeWords&&window.SizeWords.market()==='forex'?['forex','futures']:['futures','forex']).map(gr=><div key={gr} style={{marginBottom:8}}><div style={{...v2.k,fontSize:10.5,letterSpacing:'.08em',textTransform:'uppercase',margin:'4px 0'}}>{gr==='futures'?'Futures':'Forex / CFD'}</div>{PP.firms.filter(f=>f.type===gr).map(f=><div key={f.name} style={{display:'grid',gridTemplateColumns:'130px 1fr',gap:'2px 12px',padding:'8px 0',borderBottom:'1px solid var(--border)',opacity:1}}><div style={{fontSize:13,fontWeight:600}}>{f.name}</div><div style={{fontSize:12.5}}><span style={{color:'var(--text-mid)'}}>{f.model} · {f.sizes} · payout {f.payout}</span><div style={{...v2.k,marginTop:2}}>{f.note}</div></div></div>)}</div>)}<div style={{...v2.k}}>Jessi stays neutral and never names a firm for a commission. Partner offers, if any, live only on the labelled Partners shelf.</div></Fold>;}

/* Rules — enforced rules, alignment, ladder */
function Rules2({notify,today}){
  return <div data-tour="rules" style={{paddingTop:8}}>
    {window.PP_LIVE&&<DeskItem id="today-sheet" title="Today against your rules"><PPRuleSheet today={today}/></DeskItem>}
    {window.PP_LIVE&&window.PPRulebookLive&&<DeskItem id="rulebook" title="Your Rulebook"><PPRulebookLive notify={notify}/></DeskItem>}
    {window.PP_LIVE&&<DeskItem id="firm-rules" title="Firm rules"><PPActiveRules notify={notify}/></DeskItem>}
    <PPDeskGrid min={360}>
      <PPDeskGroup id="yours" title="Your limits and lessons" hint="what the app holds you to">
    <PPRulesEnforced/>
      {window.PP_LIVE&&<><PPLessons notify={notify}/><PPLadder notify={notify}/><PPHardStop notify={notify}/></>}
      <PPRulesAlignment notify={notify}/>
    {!window.PP_LIVE&&<Fold title="Size ladder" sub="plan vs actual"><table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}><tbody>{PP.ladder.map(r=><tr key={r[0]} style={{borderBottom:'1px solid var(--border)'}}>{r.map((c,j)=><td key={j} style={{padding:'8px 4px',fontFamily:j===1||j===3?'var(--font-mono)':'inherit',color:j===2?'var(--text-mid)':'var(--text)'}}>{c}</td>)}</tr>)}</tbody></table><button onClick={()=>notify('🔒 Ladder reset not wired.')} style={{...v2.link,marginTop:8}}>↺ Reset actuals</button></Fold>}
      </PPDeskGroup>
      <PPDeskGroup id="library" title="Library" hint="reading, not limits">
    <PPRulesBasics/>
      <PPFirmDirectory/>
      {window.PP_LIVE&&<PPRulebookDocs/>}
      </PPDeskGroup>
    </PPDeskGrid>
  </div>;}

/* Accounts — reuse clean AccountsTab + lifetime + all-accounts report */
function Accounts2({state,notify}){const L=PP.lifetime;
  // 2026-11-19 (Anoop): forex is built, so the Futures/Forex switch and its "SOON" badge are gone. A desk says the
  // one market it reads: a forex desk never offers futures, a futures desk never offers forex.
  const fx=window.SizeWords&&window.SizeWords.market()==='forex';
  return <div data-tour="accounts">
    <div style={{display:'flex',alignItems:'center',gap:12,padding:'16px 0 4px',flexWrap:'wrap'}}><span style={{fontSize:14,fontWeight:600}}>Asset class</span>
      <span style={{fontSize:12.5,fontWeight:600,padding:'4px 12px',background:'var(--surface2)',borderRadius:'var(--radius-btn)'}}>{fx?'Forex / CFD':'Futures'}</span>
      <span style={{...cl.k,flex:1,minWidth:120}}>{fx?'Percentage-drawdown firms (FTMO, FundingPips, The5ers…).':'Dollar trailing-drawdown firms (Apex, Topstep, Tradeify…).'}</span></div>
    <AccountsTab state={state}/>
  {window.PP_LIVE&&<><PPNewAccount notify={notify}/><PPLifetimeAll/><PPJourneys/><PPRecovery notify={notify}/></>}
  <Fold title="Lifetime record" sub="Every account, read-only"><div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:12}}><Figure label="Accounts" value={L.accounts} size={16}/><Figure label="Trading days" value={L.days} size={16}/><Figure label="Net" value={fmtS(L.net)} color={pc(L.net)} size={16}/><Figure label="Best day" value={L.best} size={12}/></div></Fold>
  <div style={{padding:'12px 0'}}><button onClick={()=>{if(window.PP_LIVE&&window.PPLiveAct){notify('Building the all-accounts report…');window.PPLiveAct.acctRebuild().then(r=>{if(r&&r.ok){notify('📊 All-accounts report ready — opening it in a new tab.');if(r.html){const blob=new Blob([r.html],{type:'text/html;charset=utf-8;'});const url=URL.createObjectURL(blob);window.open(url,'_blank');setTimeout(()=>URL.revokeObjectURL(url),10000);}if(r.csv){const b2=new Blob([r.csv],{type:'text/csv;charset=utf-8;'});const a=document.createElement('a');a.href=URL.createObjectURL(b2);a.download='trading-copilot-all-trades.csv';a.click();}}else notify('⚠ Report failed: '+((r&&r.error)||'unknown'),'warn');}).catch(e=>notify('⚠ Report failed: '+e.message,'warn'));}else notify('🔒 Needs the live server.');}} style={v2.link}>Open all-accounts report</button></div></div>;}
Object.assign(window,{OverviewTab,Today2,Checklist2,Review2,Rules2,Accounts2,ManualTicket,ppTodayTrades,ppLiveHead,PPTodayPlaybooks,PPTodayMonitors,PPWatchTimeframes,PPTodayTrades,PPTodayTicket,PPReviewStats,PPReviewCalendar,PPReviewWeekKPIs,PPReviewDayByDay,PPReviewQuadrants,PPReviewInsights,PPReviewCommit,PPReviewLossParts,PPReviewForensics,PPRulesEnforced,PPRulesAlignment,PPRulesBasics,PPFirmDirectory});

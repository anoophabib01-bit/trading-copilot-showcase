// 2026-11-03 Brains: one place to see whether the AI works, what it costs,
// how long the credit lasts, and what the agents did in the app.
const brCard={border:'1px solid var(--border)',borderRadius:'var(--radius-card)',background:'var(--surface)',padding:'8px 12px',fontSize:12};
const brH={fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:13,margin:'12px 0 4px'};
const brUsd=n=>n==null?'—':'$'+(n<0.01&&n>0?n.toFixed(4):n.toFixed(2));
const brAgo=ms=>{if(!ms)return 'not yet';const s=Math.round((Date.now()-ms)/1000);return s<60?'just now':s<3600?Math.round(s/60)+' min ago':Math.round(s/3600)+' h ago';};
const BR_ACTIONS=[['end_session','End the session'],['switch_account','Switch account']];

function PPBrainsProvider({p,onView,notify}){
  const [key,setKey]=React.useState('');const [busy,setBusy]=React.useState(null);const [msg,setMsg]=React.useState(null);
  const c=p.check;const ok=c&&c.ok;
  const save=()=>{if(!key.trim())return;setBusy('save');setMsg(null);
    window.PPLiveAct.setBrainKey(p.id,key.trim()).then(r=>{setKey('');setMsg({ok:true,text:'Saved and working.'});if(r.view)onView(r.view);}).catch(e=>setMsg({ok:false,text:e.message})).then(()=>setBusy(null));};
  const test=()=>{setBusy('test');setMsg(null);
    window.PPLiveAct.testBrains(p.id==='gemini').then(r=>{onView(r.view);const g=r.geminiAnswer;
      if(p.id==='gemini'&&g)setMsg({ok:g.ok,text:g.ok?'Gemini '+g.detail+' in '+(g.ms/1000).toFixed(1)+'s.':'Gemini did not answer: '+g.detail});
      else{const cc=r.view.providers.find(x=>x.id===p.id).check;setMsg({ok:cc&&cc.ok,text:cc?cc.detail:'no result'});}}).catch(e=>setMsg({ok:false,text:e.message})).then(()=>setBusy(null));};
  return <div style={brCard}>
    <div style={{display:'flex',alignItems:'baseline',gap:8}}>
      <VDot c={!c?'var(--text-dim)':ok?'var(--green)':'var(--red)'}/>
      <span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:14}}>{p.name}</span>
      <span style={{...v2.k,textTransform:'uppercase',letterSpacing:'.06em'}}>{p.role}</span>
      <span style={{flex:1}}></span>
      <span style={{...v2.k}}>{c?(ok?'working':c.detail):'not checked yet'}</span>
    </div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:8,marginTop:4}}>
      <div><div style={v2.k}>Key</div><div style={{...v2.mono,fontSize:11.5}}>{p.key}</div></div>
      <div><div style={v2.k}>Model</div><div style={{...v2.mono,fontSize:11.5}}>{p.model}</div></div>
      <div><div style={v2.k}>{p.id==='deepseek'?'Balance':'Calls in 30 days'}</div><div style={{...v2.mono,fontSize:11.5}}>{p.id==='deepseek'?(c&&c.balanceUsd!=null?brUsd(c.balanceUsd):'—'):String(p.usedLast30||0)}</div></div>
    </div>
    {p.disabled&&<div style={{...v2.k,marginTop:8,color:'var(--amber)'}}>Not answering: you picked Gemini under Who answers. The key is kept.</div>}
    <div style={{display:'flex',gap:4,marginTop:8,alignItems:'center',flexWrap:'wrap'}}>
      <input type="password" autoComplete="off" placeholder={'Paste a new '+p.name+' key'} value={key} onChange={e=>setKey(e.target.value)} style={{flex:'1 1 220px',height:28,boxSizing:'border-box',background:'var(--surface2)',border:v2.line,borderRadius:'var(--radius-tile)',padding:'0 8px',color:'var(--text)',fontFamily:'var(--font-mono)',fontSize:11.5}}/>
      <button disabled={!key.trim()||!!busy} onClick={save} style={{...v2.chip,opacity:!key.trim()||busy?0.5:1}}>{busy==='save'?'Testing…':'Test and save'}</button>
      <button disabled={!!busy} onClick={test} style={v2.chip}>{busy==='test'?'Testing…':p.id==='gemini'?'Test a real answer':'Test'}</button>
      {p.topUp&&<a href={p.topUp} target="_blank" rel="noreferrer" style={v2.link}>Top up</a>}
    </div>
    {msg&&<div style={{...v2.k,marginTop:8,color:msg.ok?'var(--green)':'var(--red)'}}>{msg.ok?'✓ ':'⚠ '}{msg.text}</div>}
  </div>;
}

function PPBrainsPane({notify}){
  const [view,setView]=React.useState(null);const [err,setErr]=React.useState(null);
  React.useEffect(()=>{if(!window.PP_LIVE||!window.PPLiveAct||!window.PPLiveAct.getBrains){setErr('Needs the live server.');return;}
    window.PPLiveAct.getBrains().then(r=>setView(r.view)).catch(e=>setErr(e.message));},[]);
  if(err)return <div style={{...v2.k,padding:'16px 0'}}>{err}</div>;
  if(!view)return <div style={{...v2.k,padding:'16px 0'}}>Checking the AI…</div>;
  const ds=view.providers.find(p=>p.id==='deepseek'),gm=view.providers.find(p=>p.id==='gemini');
  const dsOk=ds.check&&ds.check.ok&&!ds.disabled,gmOk=gm.check&&gm.check.ok;
  const head=!view.ai?'No AI key works, so the chat answers from your own data.':dsOk&&gmOk?'AI is working. DeepSeek answers, and Gemini is ready if it fails.':dsOk?'DeepSeek works, but the backup does not. If DeepSeek fails, the chat answers from your data.':gmOk?'DeepSeek is not answering, so Gemini answers for now.':'Not checked yet. Press Test.';
  const u=view.usage;const feats=Object.entries(u.byFeature||{}).sort((a,b)=>b[1].usd-a[1].usd);
  const pol=view.actions.policy||{};
  const setPol=(a,v)=>window.PPLiveAct.setActionPolicy(a,v).then(r=>setView(r.view)).catch(e=>notify&&notify(e.message,'warn'));
  return <div style={{paddingBottom:8}}>
    <div style={{...brCard,marginTop:8,borderLeft:'3px solid '+(view.ai&&(dsOk||gmOk)?'var(--green)':'var(--amber)')}}>
      <div style={{fontSize:13,lineHeight:1.4}}>{head}</div>
      <div style={{...v2.k,marginTop:3}}>Last checked {brAgo(view.lastRunAt)}. Checks are free and run at start and once an hour.</div>
    </div>

    <div style={brH}>Who answers</div>
    <div style={{...brCard,display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}>
      <span style={{flex:'1 1 260px',fontSize:12,lineHeight:1.4}}>{ds.disabled?'Gemini answers everything. DeepSeek is kept as the backup.':'DeepSeek answers everything. Gemini steps in if it fails.'}</span>
      <VSeg options={['DeepSeek','Gemini']} value={ds.disabled?'Gemini':'DeepSeek'} onChange={v=>{const off=v==='Gemini';
        if(off&&gm.key==='not set'){notify&&notify('Add a Gemini key first.','warn');return;}
        if(!off&&ds.key==='not set'){notify&&notify('Add a DeepSeek key first.','warn');return;}
        window.PPLiveAct.setConfig('disableDeepSeek',off);setTimeout(()=>window.PPLiveAct.getBrains().then(r=>setView(r.view)).catch(()=>{}),400);}} size={11}/>
    </div>

    <div style={brH}>How much it sends</div>
    <div style={{...brCard,display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}>
      <span style={{flex:'1 1 260px',fontSize:12,lineHeight:1.4}}>{view.brainMode==='lean'
        ?'Lean: every agent gets one short Situation Card and fetches more only when needed. Plain factual questions are answered by the app with no AI call.'
        :'Full: every message carries the whole background (about 15,000 tokens for Jessi).'}</span>
      <VSeg options={['Full','Lean']} value={view.brainMode==='lean'?'Lean':'Full'} onChange={v=>window.PPLiveAct.setBrainMode(v==='Lean'?'lean':'full').then(r=>setView(r.view)).catch(e=>notify&&notify(e.message,'warn'))} size={11}/>
    </div>

    <div style={brH}>The brains</div>
    <div style={{display:'grid',gap:4}}>
      <PPBrainsProvider p={ds} onView={setView} notify={notify}/>
      <PPBrainsProvider p={gm} onView={setView} notify={notify}/>
    </div>

    <div style={brH}>Cost</div>
    <div style={brCard}>
      <div style={{display:'grid',gridTemplateColumns:'repeat(4,minmax(0,1fr))',gap:8}}>
        {[['Last 30 days',brUsd(u.usd)],['Per day (14-day average)',brUsd(u.dailyUsd14)],['Calls in 30 days',String(u.calls)],['Credit lasts',view.runwayDays==null?'—':'about '+view.runwayDays+' days']].map(([l,v])=><div key={l}><div style={v2.k}>{l}</div><div style={{...v2.mono,fontSize:13,marginTop:1,color:l==='Credit lasts'&&view.runwayDays!=null&&view.runwayDays<=7?'var(--red)':'var(--text)'}}>{v}</div></div>)}
      </div>
      {feats.length>0&&<div style={{marginTop:8,borderTop:v2.line,paddingTop:4}}>
        <div style={{display:'grid',gridTemplateColumns:'1fr 80px 110px 80px',gap:8,padding:'1px 0',...v2.k}}><span>Feature</span><span style={{textAlign:'right'}}>Calls</span><span style={{textAlign:'right'}}>Sent per call</span><span style={{textAlign:'right'}}>Cost</span></div>
        {feats.slice(0,8).map(([f,x])=><div key={f} style={{display:'grid',gridTemplateColumns:'1fr 80px 110px 80px',gap:8,padding:'1px 0',fontSize:11.5}}><span>{f}</span><span style={{...v2.mono,textAlign:'right',color:'var(--text-dim)'}}>{x.calls}</span><span style={{...v2.mono,textAlign:'right',color:'var(--text-dim)'}}>{x.avgInput!=null?x.avgInput.toLocaleString()+' tok':'—'}</span><span style={{...v2.mono,textAlign:'right'}}>{brUsd(x.usd)}</span></div>)}
      </div>}
      <div style={{...v2.k,marginTop:4,lineHeight:1.4}}>Estimated from logged tokens and the providers' prices, checked on {view.prices.checkedOn}. DeepSeek costs double 06:30–09:30 and 11:30–15:30 IST on weekdays.{view.prices.geminiConfirmed?'':' The Gemini price is not confirmed for this model yet.'} <a href={view.prices.deepseek} target="_blank" rel="noreferrer" style={v2.link}>DeepSeek prices</a> · <a href={view.prices.gemini} target="_blank" rel="noreferrer" style={v2.link}>Gemini prices</a></div>
    </div>

    <div style={brH}>What the agents may do</div>
    <div style={brCard}>
      <div style={{...v2.k,marginBottom:4,lineHeight:1.4}}>When Jessi wants to do one of these, Ask shows a Yes or No in the chat first. Run does it straight away.</div>
      {BR_ACTIONS.map(([a,l])=><div key={a} style={{display:'flex',alignItems:'center',gap:8,padding:'3px 0',borderTop:v2.line}}><span style={{flex:1,fontSize:12}}>{l}</span><VSeg options={['Ask','Run']} value={pol[a]==='run'?'Run':'Ask'} onChange={v=>setPol(a,v==='Run'?'run':'ask')} size={11}/></div>)}
      <div style={{...v2.k,marginTop:4}}>Recent actions</div>
      {view.actions.log.length===0?<div style={{...v2.k,marginTop:4}}>None since the app started.</div>:
        view.actions.log.map((e,i)=><div key={i} style={{display:'grid',gridTemplateColumns:'70px 1fr',gap:8,padding:'3px 0',fontSize:12.5}}><span style={{...v2.mono,color:'var(--text-dim)'}}>{new Date(e.at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</span><span>{String(e.action).replace(/_/g,' ')}{e.ask?' (asked)':''} · <span style={{color:'var(--text-dim)'}}>{e.result||'waiting'}</span></span></div>)}
    </div>
  </div>;
}
window.PPBrainsPane=PPBrainsPane;

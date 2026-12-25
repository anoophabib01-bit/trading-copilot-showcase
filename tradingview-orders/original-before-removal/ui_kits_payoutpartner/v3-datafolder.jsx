// 2026-11-03 Your data: where trade data lives on this PC, a first-run choice,
// and a safe move (copy, check, switch; the old folder is kept).
const dfCard={border:'1px solid var(--border)',borderRadius:'var(--radius-card)',background:'var(--surface)',padding:'8px 12px',fontSize:12};
const dfH={fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:13,margin:'12px 0 4px'};
const dfInp={flex:'1 1 280px',height:28,boxSizing:'border-box',background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:'var(--radius-tile)',padding:'0 8px',color:'var(--text)',fontFamily:'var(--font-mono)',fontSize:11.5};
const dfMB=b=>(b/1048576).toFixed(1)+' MB';
const dfPick=(set)=>window.api&&window.api.pickFolder?<button onClick={()=>window.api.pickFolder().then(p=>p&&set(p)).catch(()=>{})} style={v2.chip}>Choose…</button>:null;

function PPDataFolderPane(){
  const [v,setV]=React.useState(null);const [to,setTo]=React.useState('');const [busy,setBusy]=React.useState(false);const [msg,setMsg]=React.useState(null);
  const load=()=>window.PPLiveAct.getDataFolder().then(r=>{setV(r);setTo(t=>t||r.suggested);}).catch(e=>setMsg({ok:false,text:e.message}));
  React.useEffect(()=>{if(window.PP_LIVE&&window.PPLiveAct&&window.PPLiveAct.getDataFolder)load();else setMsg({ok:false,text:'Needs the live server.'});},[]);
  const go=mode=>{setBusy(true);setMsg(null);window.PPLiveAct.setDataFolder(to,mode).then(r=>{setV(r);
      setMsg({ok:true,text:(r.copied?'Copied '+r.copied.files+' files ('+dfMB(r.copied.bytes)+') and checked every one. ':'Saved. ')+'Restart PayoutPartner to finish.'+(r.copied?' Your old folder is kept at '+r.oldDir+'; delete it yourself once you are happy.':'')});})
    .catch(e=>setMsg({ok:false,text:e.message,offerUse:/already has PayoutPartner data/.test(e.message)})).then(()=>setBusy(false));};
  if(!v)return <div style={{...v2.k,padding:'16px 0'}}>{msg?msg.text:'Reading your data folder…'}</div>;
  return <div style={{paddingBottom:8}}>
    <div style={{...dfCard,marginTop:8,borderLeft:'3px solid '+(v.problem?'var(--red)':'var(--green)')}}>
      <div style={{fontSize:13,lineHeight:1.4}}>{v.problem||'Your trades, journal and chat history are saved on this PC, in this folder:'}</div>
      <div style={{...v2.mono,fontSize:11.5,marginTop:4,wordBreak:'break-all'}}>{v.dir}</div>
      <div style={{...v2.k,marginTop:4}}>Nothing here is uploaded. Settings and AI keys are kept separately in {v.configPath}.</div>
    </div>
    <div style={dfH}>Move my data</div>
    <div style={dfCard}>
      {v.pinnedByLauncher?<div style={{...v2.k,lineHeight:1.4}}>This copy's folder is fixed by the program that starts it, so it cannot be changed here.</div>:<>
        <div style={{...v2.k,marginBottom:4,lineHeight:1.4}}>Copies everything to the new folder, checks every file matches, then switches. Only while you are flat. Your old folder is kept.</div>
        <div style={{display:'flex',gap:4,alignItems:'center',flexWrap:'wrap'}}>
          <input value={to} onChange={e=>setTo(e.target.value)} placeholder={v.suggested} style={dfInp}/>
          {dfPick(setTo)}
          <button disabled={busy||!to.trim()} onClick={()=>go('move')} style={{...v2.chip,opacity:busy||!to.trim()?0.5:1}}>{busy?'Copying…':'Move my data here'}</button>
        </div>
        {msg&&<div style={{...v2.k,marginTop:4,color:msg.ok?'var(--green)':'var(--red)',lineHeight:1.4}}>{msg.ok?'✓ ':'⚠ '}{msg.text}</div>}
        {msg&&msg.offerUse&&<button onClick={()=>go('use')} style={{...v2.chip,marginTop:4}}>Use the data already there instead</button>}
      </>}
    </div>
  </div>;
}

function PPDataFolderFirstRun(){
  const [v,setV]=React.useState(null);const [pick,setPick]=React.useState('suggested');const [custom,setCustom]=React.useState('');const [busy,setBusy]=React.useState(false);const [err,setErr]=React.useState(null);const [done,setDone]=React.useState(null);
  React.useEffect(()=>{let tries=0;const ask=()=>{if(!window.PP_LIVE||!window.PPLiveAct||!window.PPLiveAct.getDataFolder){if(tries++<20)setTimeout(ask,1500);return;}
    window.PPLiveAct.getDataFolder().then(r=>{if(!r.chosen){setV(r);setPick(r.hasData?'current':'suggested');}}).catch(()=>{if(tries++<20)setTimeout(ask,1500);});};ask();},[]);
  if(!v||done==='closed')return null;
  const target=pick==='suggested'?v.suggested:pick==='custom'?custom.trim():v.dir;
  const save=()=>{setBusy(true);setErr(null);
    const p=pick==='current'?window.PPLiveAct.keepDataFolder():window.PPLiveAct.setDataFolder(target,v.hasData?'move':'use');
    p.then(r=>setDone(pick==='current'?'closed':(r.copied?'Copied '+r.copied.files+' files and checked them. Restart PayoutPartner to finish.':'Saved. Restart PayoutPartner to start saving there.'))).catch(e=>setErr(e.message)).then(()=>setBusy(false));};
  const opt=(id,label,sub)=><label style={{display:'flex',gap:8,alignItems:'flex-start',padding:'8px 0',borderTop:'1px solid var(--border)',cursor:'pointer'}}>
    <input type="radio" checked={pick===id} onChange={()=>setPick(id)} style={{marginTop:3}}/><span><div style={{fontSize:13}}>{label}</div>{sub&&<div style={{...v2.mono,fontSize:11,color:'var(--text-dim)',wordBreak:'break-all'}}>{sub}</div>}</span></label>;
  return <div style={{position:'fixed',inset:0,zIndex:120,background:'color-mix(in srgb,var(--bg) 70%,transparent)',display:'grid',placeItems:'center'}}>
    <div role="dialog" aria-label="Choose where to keep your data" style={{width:'min(560px,92vw)',background:'var(--surface)',border:'1px solid var(--border2)',borderRadius:'var(--radius-card)',boxShadow:'var(--shadow-3)',padding:'16px 20px'}}>
      <div style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:18}}>Where should we keep your trade data?</div>
      <div style={{...v2.k,margin:'4px 0 8px',lineHeight:1.45}}>Your trades, journal and chat history stay on this PC, in the folder you choose. Pick one you back up. You can move it later in Settings › Your data.</div>
      {done&&done!=='closed'?<><div style={{fontSize:13,color:'var(--green)',margin:'8px 0'}}>✓ {done}</div><button onClick={()=>setDone('closed')} style={v2.chip}>OK</button></>:<>
        {opt('suggested','In my Documents (recommended)',v.suggested)}
        {v.hasData&&opt('current','Keep it where it is now (your data is already here)',v.dir)}
        {opt('custom','Another folder',null)}
        {pick==='custom'&&<div style={{display:'flex',gap:4,margin:'4px 0 4px 24px'}}><input autoFocus value={custom} onChange={e=>setCustom(e.target.value)} placeholder="D:\\Trading\\PayoutPartner Data" style={dfInp}/>{dfPick(setCustom)}</div>}
        {err&&<div style={{...v2.k,color:'var(--red)',marginTop:4,lineHeight:1.4}}>⚠ {err}</div>}
        <div style={{display:'flex',justifyContent:'flex-end',marginTop:12}}>
          <button disabled={busy||(pick==='custom'&&!custom.trim())} onClick={save} style={{...v2.chip,background:'var(--accent)',borderColor:'var(--accent)',color:'var(--accent-active-text, #fff)',fontWeight:600,opacity:busy?0.6:1}}>{busy?'Saving…':'Save'}</button>
        </div></>}
    </div>
  </div>;
}

window.PPDataFolderPane=PPDataFolderPane;
(function mount(){const el=document.createElement('div');el.id='pp-datafolder-firstrun';document.body.appendChild(el);ReactDOM.createRoot(el).render(<PPDataFolderFirstRun/>);})();

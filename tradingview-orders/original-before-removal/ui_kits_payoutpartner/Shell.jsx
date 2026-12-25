const fmt=n=>window.SizeWords.money(n);
const fmtS=n=>window.SizeWords.moneySigned(n);
const SKINS=[{value:'original',label:'Original'},{value:'cream',label:'PostHog'},{value:'white',label:'Coinbase'},{value:'maru',label:'Maru'},{value:'cockpit',label:'Cockpit'}];
function H({children,size=15,style}){return <div style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:size,lineHeight:1.15,color:'var(--text)',...style}}>{children}</div>;}
function Eyebrow({children,style}){return <div style={{fontSize:11,fontWeight:700,letterSpacing:1.1,textTransform:'uppercase',color:'var(--text-dim)',...style}}>{children}</div>;}
function TitleBar({acct,stage,setStage,onAccount,skin,setSkin,mode,setMode}){
  const {Segmented,Button}=window.PayoutPartnerDS;
  const [wide,setWide]=React.useState(window.innerWidth>1100);
  React.useEffect(()=>{const f=()=>setWide(window.innerWidth>1100);addEventListener('resize',f);return()=>removeEventListener('resize',f);},[]);
  return <header style={{height:52,flex:'none',display:'flex',alignItems:'center',gap:12,padding:'0 16px',minWidth:0,overflow:'hidden',background:'var(--panel)',borderBottom:'1px solid var(--border)'}}>
    <div style={{display:'flex',alignItems:'center',gap:8,flexShrink:0}}><MaruMark size={20}/><H size={17}>PayoutPartner</H></div>
    <span style={{width:1,height:22,background:'var(--border)'}}></span>
    <span style={{fontFamily:'var(--font-mono)',fontSize:12,color:'var(--text-mid)',whiteSpace:'nowrap',flexShrink:1,minWidth:0,overflow:'hidden',textOverflow:'ellipsis'}}>{acct.name} · {acct.size}</span>
    <Segmented tone="amber" size="sm" options={['EVAL','FUNDED']} value={stage} onChange={setStage}/>
    <span style={{flex:1}}></span>
    {wide&&<span style={{fontSize:10,fontWeight:700,letterSpacing:'.08em',textTransform:'uppercase',color:'var(--text-dim)'}}>Skin</span>}
    <Segmented size="sm" options={SKINS} value={skin} onChange={setSkin} style={{flexShrink:0}}/>
    <Button size="sm" onClick={()=>setMode(mode==='dark'?'light':'dark')} aria-label="Toggle light/dark">{wide?(mode==='dark'?'☾ Dark':'☀ Light'):(mode==='dark'?'☾':'☀')}</Button>
    <Button size="sm" icon="⇄" onClick={onAccount} style={{flexShrink:0}}>{wide?'Account':''}</Button>
    <Button size="sm" icon="⚙" style={{flexShrink:0}} aria-label="Settings">{wide?'Settings':''}</Button>
  </header>;
}
function LeftPanel({acct,stage,state,today,onEndSession,onEndDay}){
  const {StatRow,ProgressBar,Pill}=window.PayoutPartnerDS;
  const terms=PP.terms[acct.size]||PP.terms['50K'];
  const breached=state==='breached',empty=state==='empty',loading=state==='loading';
  const bal=empty?terms.start:state==='near'?48730:breached?47960:acct.balance;
  const floor=empty?terms.start-2000:48420;
  const cushion=bal-floor;
  const used=Math.max(0,Math.min(100,(1-cushion/2000)*100));
  const tone=breached?'red':cushion<500?'amber':'green';
  const sk=loading?{color:'transparent',background:'var(--surface3)',borderRadius:4}:{};
  return <aside style={{width:290,flex:'none',background:'var(--panel)',borderRight:'1px solid var(--border)',display:'flex',flexDirection:'column',padding:12,gap:12,overflow:'auto'}}>
    <div style={{background:'var(--surface)',border:'1px solid '+(breached?'var(--red)':cushion<500?'var(--amber)':'var(--border)'),borderRadius:'var(--radius-card)',padding:'12px 16px',position:'relative'}}>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}><Eyebrow>Account health</Eyebrow>{breached?<Pill tone="nogo">BREACHED</Pill>:cushion<500?<Pill tone="pending">NEAR FLOOR</Pill>:empty?<Pill>NEW</Pill>:<Pill tone="go">OK</Pill>}</div>
      <StatRow label="Balance" value={<span style={sk}>{fmt(bal)}</span>}/>
      <StatRow label="Floor" value={<span style={sk}>{fmt(floor)}</span>}/>
      <StatRow label="Target" value={<span style={sk}>{fmt(terms.target)}</span>} tone="green"/>
      {stage==='FUNDED'&&<StatRow label="Buffer" value={fmt(Math.max(0,bal-terms.start))}/>}
      <StatRow label="Cushion" value={<span style={sk}>{fmt(cushion)}</span>} tone={tone} pill/>
      <ProgressBar value={used} tone={tone==='green'?'green':tone==='amber'?'amber':'red'} height={6} style={{marginTop:8}}/>
      <div style={{fontSize:10.5,color:'var(--text-dim)',marginTop:4}}>{Math.round(used)}% of $2,000 EOD drawdown used</div>
      {state==='corrected'&&<div style={{marginTop:8,fontSize:11.5,lineHeight:1.45,padding:'8px 8px',borderRadius:'var(--radius-tile)',background:'var(--surface2)',border:'1px dashed var(--border2)',color:'var(--text-mid)'}}>✎ Balance corrected from the ledger: $50,460 → $50,420. The ledger is the source of truth.</div>}
      {breached&&<div style={{marginTop:8,fontSize:11.5,color:'var(--red)'}}>Read-only. Retired 24/10/2026, logged to Cost.</div>}
    </div>
    <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:'var(--radius-card)',padding:'12px 16px',display:'grid',gridTemplateColumns:'1fr auto',gap:12,alignItems:'center'}}>
      <div><Eyebrow style={{marginBottom:4}}>Today</Eyebrow>
        <div style={{fontFamily:'var(--font-mono)',fontSize:22,fontWeight:700,color:empty?'var(--text-dim)':today.pnl>=0?'var(--green)':'var(--red)'}}>{empty?'$0':fmtS(today.pnl)}</div>
        <div style={{fontSize:11.5,color:'var(--text-dim)'}}>{empty?'No trades yet':today.n+' trades · peak '+fmtS(today.peak)}</div>
        <div style={{fontSize:11.5,color:'var(--text-dim)',marginTop:4}}>Day cap <b style={{fontFamily:'var(--font-mono)',color:'var(--text)'}}>{fmt(terms.dayCap)}</b></div></div>
      <div style={{textAlign:'center'}}>{empty?<Maru pnl={0} peak={0} trough={0} height={92} muted/>:<Maru pnl={today.pnl} peak={today.peak} trough={today.trough} height={92} live/>}<div style={{fontSize:9,letterSpacing:'.1em',textTransform:'uppercase',color:'var(--text-dim)',marginTop:4}}>Maru · forming</div></div>
    </div>
    <span style={{flex:1}}></span>
    <button disabled={breached} onClick={onEndSession} style={{padding:'12px 12px',borderRadius:'var(--radius-nav)',border:'none',background:'var(--accent)',color:'var(--accent-active-text)',fontFamily:'inherit',fontWeight:700,fontSize:13,textAlign:'left',cursor:breached?'not-allowed':'pointer',opacity:breached?.5:1}}>■ End Session<div style={{fontWeight:400,fontSize:11,opacity:.85}}>Runs Jessi's coaching review</div></button>
    <button disabled={breached} onClick={onEndDay} style={{padding:'12px 12px',borderRadius:'var(--radius-nav)',border:'1px dashed var(--border2)',background:'transparent',color:'var(--text)',fontFamily:'inherit',fontWeight:600,fontSize:13,textAlign:'left',cursor:breached?'not-allowed':'pointer',opacity:breached?.5:1}}>📁 End Day &amp; Save<div style={{fontWeight:400,fontSize:11,color:'var(--text-dim)'}}>Writes today's snapshot to disk</div></button>
  </aside>;
}
const MSG_T={coach:{c:'var(--accent)',l:'Coaching'},warn:{c:'var(--red)',l:'Rule break'},fix:{c:'var(--text-dim)',l:'Data correction'}};
function Jessi({msgs,onSend,open,setOpen}){
  const [v,setV]=React.useState('');
  const ref=React.useRef(null);React.useEffect(()=>{if(ref.current)ref.current.scrollTop=1e6;},[msgs,open]);
  const last=msgs[msgs.length-1];
  const send=t=>{const x=(t??v).trim();if(!x)return;onSend(x);setV('');};
  return <div style={{flex:'none',borderTop:'1px solid var(--border)',background:'var(--surface)'}}>
    {open&&<div ref={ref} style={{maxHeight:'min(220px, 26vh)',overflow:'auto',padding:'12px 16px',display:'flex',flexDirection:'column',gap:8}}>
      {msgs.map((m,i)=>m.role==='user'?<div key={i} style={{flexShrink:0,alignSelf:'flex-end',background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:'var(--radius-bubble)',padding:'8px 12px',fontSize:13,maxWidth:'70%'}}>{m.text}</div>:
        <div key={i} style={{flexShrink:0,alignSelf:'flex-start',maxWidth:'78%',width:'fit-content',borderLeft:'3px solid '+MSG_T[m.type||'coach'].c,background:m.type==='warn'?'var(--red-dim)':'transparent',padding:'4px 0 4px 8px'}}>
          <div style={{fontSize:9.5,fontWeight:700,letterSpacing:'.08em',textTransform:'uppercase',color:MSG_T[m.type||'coach'].c}}>{MSG_T[m.type||'coach'].l}</div>
          <div style={{fontSize:13,lineHeight:1.5,color:m.type==='fix'?'var(--text-mid)':'var(--text)'}}>{m.text}</div>
          {m.replies&&<div style={{display:'flex',gap:4,marginTop:4,flexWrap:'wrap'}}>{m.replies.map(r=><button key={r} onClick={()=>send(r)} style={{fontFamily:'inherit',fontSize:11.5,whiteSpace:'nowrap',padding:'4px 12px',borderRadius:'var(--radius-chip)',border:'1px solid var(--border2)',background:'var(--surface2)',color:'var(--text)',cursor:'pointer'}}>{r}</button>)}</div>}
        </div>)}
    </div>}
    <div style={{display:'flex',alignItems:'center',gap:8,padding:'8px 16px',borderTop:open?'1px solid var(--border)':'none'}}>
      <button onClick={()=>setOpen(!open)} style={{background:'none',border:'none',cursor:'pointer',color:'var(--text)',fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:14,display:'flex',alignItems:'center',gap:4}}>Jessi <span style={{color:'var(--text-dim)',fontSize:11,transform:open?'rotate(90deg)':'none',display:'inline-block'}}>▸</span></button>
      {!open&&<span style={{fontSize:12.5,color:'var(--text-mid)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',minWidth:0,flex:'0 1 auto'}}>“{last.text}”</span>}
      <div style={{flex:1,display:'flex',alignItems:'center',gap:4,background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:'var(--radius-bubble)',padding:'4px 4px 4px 12px',minWidth:200}}>
        <input value={v} onChange={e=>setV(e.target.value)} onKeyDown={e=>e.key==='Enter'&&send()} placeholder="type…" style={{flex:1,minWidth:0,background:'transparent',border:'none',outline:'none',color:'var(--text)',fontFamily:'inherit',fontSize:13}}/>
        <button onClick={()=>send()} aria-label="Send" style={{width:30,height:30,borderRadius:'var(--radius-btn)',border:'none',background:'var(--accent)',color:'var(--accent-active-text)',fontWeight:800,cursor:'pointer'}}>↑</button></div>
    </div>
  </div>;
}
Object.assign(window,{TitleBar,LeftPanel,Jessi,H,Eyebrow,fmt,fmtS,SKINS});
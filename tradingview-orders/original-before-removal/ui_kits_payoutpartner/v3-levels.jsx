// Level Watch's statuses, shared by the Levels ladder. The level line it had is now on the Status Rail.
const lvStatus={untouched:'fresh',tested:'tested',broken:'broken'};
// ── Levels ladder (2026-11-03) ───────────────────────────────────────────────
// Every level from highest to lowest with "price now" between them, broken ones
// greyed out, your own marked ★ with ✕ to remove. Add one by price and name, or
// paste a list. Click a row to copy its price for TradingView.
function PPLevelsLadder(){
  const [v,setV]=React.useState(window.PP_LEVELS||null);const [price,setPrice]=React.useState('');const [name,setName]=React.useState('');
  const [untilBroken,setUntil]=React.useState(false);const [paste,setPaste]=React.useState(null);const [msg,setMsg]=React.useState(null);const [busy,setBusy]=React.useState(false);
  const [showBroken,setShowBroken]=React.useState(false);
  React.useEffect(()=>{const on=()=>setV(Object.assign({},window.PP_LEVELS));window.addEventListener('pp-levels',on);return()=>window.removeEventListener('pp-levels',on);},[]);
  if(!window.PP_LIVE)return null;
  const done=p=>{setBusy(true);setMsg(null);p.then(r=>{setMsg({ok:true,text:r.text||'Saved.'});setPrice('');setName('');setPaste(null);}).catch(e=>setMsg({ok:false,text:e.message})).then(()=>setBusy(false));};
  const addOne=()=>done(window.PPLiveAct.addUserLevel({price,name,removeWhenBroken:untilBroken}));
  const addPaste=()=>done(window.PPLiveAct.addUserLevel({paste}));
  const rm=id=>done(window.PPLiveAct.removeUserLevel(id).then(r=>({text:r.text||'Removed.'})));
  const copy=p=>{try{navigator.clipboard.writeText(String(p));setMsg({ok:true,text:'Copied '+p});}catch(e){}};
  // Broken levels are folded away by default, so the live ones stay on screen.
  const all=v&&v.levels?v.levels.slice().sort((a,b)=>b.price-a.price):[];
  const brokenN=all.filter(l=>l.status==='broken').length;
  const rows=showBroken?all:all.filter(l=>l.status!=='broken');
  const tone={untouched:'var(--text)',tested:'var(--amber)',broken:'var(--text-dim)'};
  const inp={background:'var(--surface)',border:'1px solid var(--border2)',borderRadius:6,padding:'4px 8px',fontSize:12.5,color:'var(--text)',fontFamily:'inherit',minWidth:0};
  let priceShown=false;
  const priceRow=<div key="now" style={{display:'flex',alignItems:'center',gap:8,margin:'3px 0',color:'var(--accent)',fontSize:12.5}}><span style={{flex:1,borderTop:'1px solid var(--accent)'}}></span><b>price {v&&v.last}</b><span style={{flex:1,borderTop:'1px solid var(--accent)'}}></span></div>;
  const list=[];
  rows.forEach(l=>{
    if(!priceShown&&v&&l.price<v.last){list.push(priceRow);priceShown=true;}
    list.push(<div key={l.key} style={{display:'flex',alignItems:'baseline',gap:8,padding:'2px 0',fontSize:12.5,color:tone[l.status]||'var(--text)',textDecoration:l.status==='broken'?'line-through':'none'}}>
      <button onClick={()=>copy(l.price)} title="Copy this price" style={{all:'unset',cursor:'pointer',flex:1,display:'flex',gap:8,minWidth:0}}>
        <span style={{minWidth:14}}>{l.mine?'★':''}</span><span style={{flex:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{l.label}</span>
        <span style={v2.mono}>{l.price}</span><span style={{...v2.k,minWidth:62,textAlign:'right'}}>{lvStatus[l.status]||l.status}</span></button>
      {l.mine?<button onClick={()=>rm(l.key.slice(2))} title="Remove this level" style={{all:'unset',cursor:'pointer',color:'var(--text-dim)',padding:'0 2px'}}>✕</button>:<span style={{width:12}}></span>}
    </div>);});
  if(v&&rows.length&&!priceShown)list.push(priceRow);
  return <div data-tour="levels-ladder" style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:'var(--radius-card)',padding:'16px 16px',display:'flex',flexDirection:'column',gap:8,minWidth:0}}>
    <div style={{display:'flex',alignItems:'baseline',gap:8}}><span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:15,flex:1}}>Levels{v&&v.root?' · '+v.root:''}</span>{v&&v.copy&&<button onClick={()=>copy(v.copy)} style={{...v2.link,background:'none',border:'none',padding:0,cursor:'pointer',fontSize:12}}>Copy all</button>}</div>
    {!v?<div style={v2.k}>Waiting for {window.ppFeedName()}'s prices…</div>:<div>{list}</div>}
    {v&&brokenN>0&&<button onClick={()=>setShowBroken(x=>!x)} style={{...v2.link,background:'none',border:'none',padding:0,cursor:'pointer',fontSize:12,alignSelf:'flex-start'}}>{showBroken?'Hide broken levels':brokenN+' broken today · show'}</button>}
    <div style={{borderTop:v2.line,paddingTop:8,display:'flex',gap:4,flexWrap:'wrap',alignItems:'center'}}>
      <input value={price} onChange={e=>setPrice(e.target.value)} placeholder="Price" inputMode="decimal" style={{...inp,width:90}}/>
      <input value={name} onChange={e=>setName(e.target.value)} placeholder="Name, e.g. 1H OB" style={{...inp,flex:1,minWidth:110}} onKeyDown={e=>{if(e.key==='Enter'&&price.trim())addOne();}}/>
      <button disabled={busy||!price.trim()} onClick={addOne} style={v2.chip}>Add</button>
      <label style={{...v2.k,display:'flex',gap:4,alignItems:'center',cursor:'pointer'}}><input type="checkbox" checked={untilBroken} onChange={e=>setUntil(e.target.checked)}/>remove when broken</label>
      <button onClick={()=>setPaste(paste==null?'':null)} style={{...v2.link,background:'none',border:'none',padding:0,cursor:'pointer',fontSize:12}}>{paste==null?'Paste a list':'Cancel paste'}</button>
    </div>
    {paste!=null&&<div style={{display:'flex',gap:4,alignItems:'flex-start'}}><textarea value={paste} onChange={e=>setPaste(e.target.value)} rows={3} placeholder={'1H OB 28150, demand 28020\nor one per line'} style={{...inp,flex:1,resize:'vertical'}}/><button disabled={busy||!paste.trim()} onClick={addPaste} style={v2.chip}>Add all</button></div>}
    {msg&&<div style={{...v2.k,color:msg.ok?'var(--green)':'var(--amber)'}}>{msg.text}</div>}
    <div style={{...v2.k,lineHeight:1.4}}>Also in chat: "watch 28150 as 1H OB", "remove 28150", "show my levels".</div>
  </div>;
}
window.PPLevelsLadder=PPLevelsLadder;

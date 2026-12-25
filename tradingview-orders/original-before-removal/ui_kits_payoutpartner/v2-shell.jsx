// v2 shell: primitives, title bar, alarms, toasts, settings, day recap, in-trade strip, Jessi dock.
const v2={line:'1px solid var(--border)',k:{fontSize:11.5,color:'var(--text-dim)'},mono:{fontFamily:'var(--font-mono)',fontVariantNumeric:'tabular-nums'},
  chip:{display:'inline-flex',alignItems:'center',gap:4,height:30,padding:'0 8px',borderRadius:'var(--radius-btn)',border:'1px solid var(--border)',background:'var(--surface)',color:'var(--text)',fontFamily:'inherit',fontSize:12,cursor:'pointer',whiteSpace:'nowrap',flex:'none'},
  link:{background:'none',border:'none',padding:0,color:'var(--text-mid)',fontFamily:'inherit',fontSize:12.5,cursor:'pointer',textDecoration:'underline',textDecorationColor:'var(--border2)',textUnderlineOffset:3}};
const vstate={armed:'var(--green)',ok:'var(--green)',alarm:'var(--amber)',blind:'var(--red)',failed:'var(--red)',off:'var(--text-dim)',dead:'var(--red)'};
function VDot({c,pulse}){return <span style={{width:7,height:7,borderRadius:'50%',background:c,flex:'none',animation:pulse?'rf-pulse 1.6s ease-in-out infinite':'none'}}></span>;}
// 2026-11-03 desk: inside a tab, a section answers when closed (sub, with an optional
// status dot), remembers open/closed on this PC, and can be hidden from Customize.
// Outside a desk (the left panel, sheets) it behaves exactly as before.
const PPDeskCtx=React.createContext(null);
const ppDeskKey=t=>typeof t==='string'?t.split(' · ')[0].replace(/\s+/g,' ').trim().toLowerCase().slice(0,60):null;
const ppFoldMem={get:k=>{try{return localStorage.getItem('pp.fold.'+k);}catch(e){return null;}},set:(k,v)=>{try{localStorage.setItem('pp.fold.'+k,v?'1':'0');}catch(e){}}};
const PP_LAZY_FOLDS=['market brief','gold brief','past sessions','past reviews','pattern memory','expectancy by tag','counterfactuals','odds calibration','forensics','lifetime detail','journey','end-of-session review','prop-firm basics','firm directory'];
const ppDotC={green:'var(--green)',amber:'var(--amber)',red:'var(--red)',blue:'var(--accent)',grey:'var(--text-dim)'};
function Fold({title,aside,defaultOpen=false,children,done,sub,dot,id,lazy}){
  const desk=React.useContext(PPDeskCtx);const k=desk?(id||ppDeskKey(title)):null;const key=k?desk.tab+':'+k:null;
  // 2026-11-04 5 tabs: sections open as cards, except the heavy ones that load on first click.
  const [o,setO]=React.useState(()=>{const m=key&&ppFoldMem.get(key);return m==null?(defaultOpen||!!(desk&&desk.open&&!lazy&&!PP_LAZY_FOLDS.includes(ppDeskKey(title)))):m==='1';});
  const hidden=!!(key&&desk.hidden.has(key));
  if(hidden&&!desk.customizing)return null;
  const cust=!!(desk&&desk.customizing&&key);
  const flip=()=>{if(cust)return;const v=!o;setO(v);if(key)ppFoldMem.set(key,v);};
  return <div data-desk-item={key||undefined} style={{borderBottom:v2.line,opacity:hidden?0.45:1}}>
    <div role="button" tabIndex={0} onClick={flip} onKeyDown={e=>(e.key==='Enter'||e.key===' ')&&e.target===e.currentTarget&&(e.preventDefault(),flip())} aria-expanded={o} style={{display:'flex',alignItems:'center',gap:8,width:'100%',padding:'12px 0',color:'var(--text)',cursor:cust?'default':'pointer',userSelect:'none',minWidth:0}}>
      {done!=null&&<span style={{width:16,height:16,borderRadius:4,border:'1.5px solid '+(done?'var(--green)':'var(--border2)'),background:done?'var(--green)':'transparent',color:'var(--surface)',fontSize:10,display:'grid',placeItems:'center',flex:'none'}}>{done?'✓':''}</span>}
      {dot&&<span title={dot} style={{width:8,height:8,borderRadius:'50%',background:ppDotC[dot]||dot,flex:'none'}}></span>}
      <span style={{fontSize:14,fontWeight:600,flex:'none'}}>{title}</span>{sub&&<span style={{fontSize:12.5,color:dot&&dot!=='grey'?'var(--text-mid)':'var(--text-dim)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',minWidth:0}}>{sub}</span>}
      <span style={{flex:1}}></span>{!cust&&aside}
      {cust?<span onClick={e=>e.stopPropagation()} style={{display:'flex',alignItems:'center',gap:4,flex:'none',...v2.k}}>{hidden?'hidden':'shown'}<VToggle on={!hidden} label={(hidden?'Show ':'Hide ')+title} onChange={on=>desk.setHidden(key,!on)}/></span>
        :<span style={{color:'var(--text-dim)',transform:o?'rotate(90deg)':'none',transition:'transform .15s',flex:'none'}}>›</span>}</div>
    {o&&!cust&&<div style={{padding:'0 0 16px'}}>{children}</div>}</div>;}
// The same hide switch for a block that isn't a Fold (a card, a band, an Overview tile).
function DeskItem({id,title,span,children}){
  const desk=React.useContext(PPDeskCtx);const key=desk?desk.tab+':'+id:null;const hidden=!!(key&&desk.hidden.has(key));
  if(!desk)return children;
  if(hidden&&!desk.customizing)return null;
  if(!desk.customizing)return children;
  return <div data-desk-item={key} style={{gridColumn:span,position:'relative',opacity:hidden?0.45:1,outline:'1px dashed var(--border2)',outlineOffset:2,borderRadius:8}}>
    <div style={{position:'absolute',top:6,right:8,zIndex:2,display:'flex',alignItems:'center',gap:4,background:'var(--surface)',padding:'2px 4px',borderRadius:6,...v2.k}}>{title} · {hidden?'hidden':'shown'}<VToggle on={!hidden} label={(hidden?'Show ':'Hide ')+title} onChange={on=>desk.setHidden(key,!on)}/></div>
    <div style={{pointerEvents:'none'}}>{children}</div></div>;}
function VToggle({on,onChange,label}){return <button role="switch" aria-checked={on} aria-label={label} onClick={()=>onChange(!on)} style={{width:32,height:18,borderRadius:10,border:'none',padding:2,background:on?'var(--accent)':'var(--surface3)',cursor:'pointer',flex:'none',display:'flex',justifyContent:on?'flex-end':'flex-start',transition:'background .15s'}}><span style={{width:14,height:14,borderRadius:'50%',background:'var(--surface)'}}></span></button>;}
function VSeg({options,value,onChange,size=12}){return <div style={{display:'inline-flex',padding:2,background:'var(--surface2)',borderRadius:'var(--radius-btn)',flex:'none'}}>{options.map(o=>{const v=o.value??o,l=o.label??o;return <button key={v} onClick={()=>onChange(v)} style={{fontFamily:'inherit',fontSize:size,padding:'4px 8px',border:'none',borderRadius:'var(--radius-btn)',background:value===v?'var(--surface)':'transparent',color:value===v?'var(--text)':'var(--text-dim)',boxShadow:value===v?'0 0 0 1px var(--border)':'none',cursor:'pointer',whiteSpace:'nowrap',fontWeight:value===v?600:400}}>{l}</button>;})}</div>;}
function VMenu({label,items,align='right',style}){const [o,setO]=React.useState(false);const [pos,setPos]=React.useState(null);const ref=React.useRef(null),btn=React.useRef(null),pop=React.useRef(null);
  const toggle=()=>{if(!o&&btn.current){const r=btn.current.getBoundingClientRect();setPos({top:r.bottom+6,left:r.left,right:innerWidth-r.right});}setO(!o);};
  React.useEffect(()=>{if(!o)return;const f=e=>{if(ref.current&&!ref.current.contains(e.target)&&pop.current&&!pop.current.contains(e.target))setO(false);};const k=e=>e.key==='Escape'&&setO(false);document.addEventListener('mousedown',f);document.addEventListener('keydown',k);return()=>{document.removeEventListener('mousedown',f);document.removeEventListener('keydown',k);};},[o]);
  const W=280;const left=pos?(align==='right'?Math.max(8,innerWidth-pos.right-W):Math.min(pos.left,innerWidth-W-8)):0;
  return <div ref={ref} style={{position:'relative',flex:'none'}}><button ref={btn} onClick={toggle} aria-haspopup="menu" aria-expanded={o} style={{...v2.chip,...style}}>{label}</button>
    {o&&pos&&ReactDOM.createPortal(<div ref={pop} role="menu" style={{position:'fixed',top:pos.top,left,zIndex:200,width:W,maxHeight:'calc(100vh - '+(pos.top+12)+'px)',overflow:'auto',background:'var(--surface)',border:'1px solid var(--border2)',borderRadius:'var(--radius-card)',boxShadow:'var(--shadow-3)',padding:4,fontFamily:'var(--font-ui)',color:'var(--text)'}}>{items.map((it,i)=>it==='-'?<div key={i} style={{height:1,background:'var(--border)',margin:'4px 0'}}></div>:it.head?<div key={i} style={{...v2.k,padding:'8px 8px 4px',fontSize:10.5,letterSpacing:'.08em',textTransform:'uppercase'}}>{it.head}</div>:it.node?<div key={i} style={{padding:'4px 8px'}}>{it.node}</div>:
      <button key={i} role="menuitem" onClick={()=>{it.onClick&&it.onClick();if(!it.keep)setO(false);}} style={{display:'flex',alignItems:'center',gap:8,width:'100%',padding:'8px 8px',border:'none',borderRadius:'var(--radius-tile)',background:'none',color:it.danger?'var(--red)':it.warn?'var(--amber)':'var(--text)',fontFamily:'inherit',fontSize:13,cursor:'pointer',textAlign:'left'}} onMouseEnter={e=>e.currentTarget.style.background='var(--surface2)'} onMouseLeave={e=>e.currentTarget.style.background='none'}><span style={{width:18,textAlign:'center',flex:'none'}}>{it.icon}</span><span style={{flex:1}}>{it.label}</span>{it.hint&&<span style={v2.k}>{it.hint}</span>}</button>)}</div>,document.body)}</div>;}

function ppFeedItems(feed){
  if(!window.PP_LIVE)return PP.feedChecks.map(([n,s,d])=>({icon:<VDot c={feed==='dead'&&n==='Chart bridge'?'var(--red)':'var(--green)'}/>,label:n,hint:feed==='dead'&&n==='Chart bridge'?'DOWN':d,keep:true}));
  const t=window.PP_FEEDTEST;
  if(!t||!Array.isArray(t.checks)||!t.checks.length)return [{icon:<VDot c="var(--text-dim)"/>,label:'Not run yet',hint:'press Re-run checks',keep:true}];
  return t.checks.map(c=>({icon:<VDot c={c.ok?'var(--green)':'var(--red)'}/>,label:c.label||c.key,hint:c.ok?(c.detail||'ok'):'FAILED · '+(c.detail||'no detail'),keep:true}));}
// Which session is open, from the rules the server resolved for today's clocks.
// A desk fed by a recording (the local checks) says so first: its trades are stamped with the current time and
// read as today's (2026-11-17). Forex has no closing bell on a weekday, so a stale price there is "no live price".
function ppSessionNow(){if(!window.PP_LIVE)return 'NY LIVE';if(window.PP_SNAP&&window.PP_SNAP.replay)return 'REPLAY · NOT LIVE';
  if(window.PP_QUOTE_STALE)return window.SizeWords.market()==='forex'?'NO LIVE PRICE':'MARKET CLOSED';
  const t=new Date(Date.now()+5.5*3600e3),m=t.getUTCHours()*60+t.getUTCMinutes();
  const w=((window.PP_RULES||{}).sessionWindowsIST||[]).find(x=>m>=x.startMin&&m<x.endMin);
  return w?String(w.name).toUpperCase()+' LIVE':'NO SESSION';}
// Every alert stays readable after its toast fades. Newest first.
function ppAlertItems(){const a=(window.PP_ALERTS||[]).slice(-12).reverse();
  if(!a.length)return [{head:'No alerts this session'}];
  return [{head:'This session · newest first'},...a.map(x=>({icon:x.tone==='warn'?'⚠':'•',label:String(x.text).slice(0,70),hint:new Date(x.at+5.5*3600e3).toISOString().slice(11,16),keep:true,onClick:()=>{}}))];}
function V2TopBar({acct,stage,onAccount,tab,setTab,tabs,price,clock,who,setWho,guards,setGuard,feed,setFeed,onSettings,notify,onTour,onRulebook,onFull,full,inst=window.SizeWords.defaultSymbol(),setInst,onFeedback,mode='light',onToggleMode}){
  const anyBad=guards.some(g=>g.state==='blind'||g.state==='failed'||g.state==='off');
  const [w,setW]=React.useState(innerWidth);React.useEffect(()=>{const f=()=>setW(innerWidth);addEventListener('resize',f);return()=>removeEventListener('resize',f);},[]);
  const wide=w>=1280;
  const tabRow=<nav data-tour="tabs" role="tablist" style={{display:'flex',gap:2,flex:wide?'0 1 auto':'1',minWidth:wide?280:0,overflowX:'auto',scrollbarWidth:'none',height:wide?52:40,padding:wide?0:'0 12px'}}>{tabs.map(t=><button key={t.value} role="tab" aria-selected={tab===t.value} title={t.hint} onClick={e=>{if(e.ctrlKey||e.metaKey){window.open(location.pathname+'?tab='+t.value,'_blank');return;}setTab(t.value);}} style={{fontFamily:'inherit',fontSize:13,fontWeight:tab===t.value?800:600,padding:'0 12px',height:wide?52:40,border:'none',borderBottom:'2px solid '+(tab===t.value?'var(--accent)':'transparent'),background:'none',color:tab===t.value?'var(--text)':'var(--text-dim)',cursor:'pointer',whiteSpace:'nowrap',flex:'none'}}>{t.label}</button>)}</nav>;
  // 2026-11-19 (Anoop): Settings is orange and says its name, so it is seen; "⋯ More" sits last.
  const settingsBtn=<button onClick={onSettings} title="Settings" aria-label="Settings" style={{...v2.chip,flex:'none',border:'1px solid var(--amber)',color:'var(--amber)',fontWeight:600}}>⚙{wide?' Settings':''}</button>;
  return <><header style={{height:52,flex:'none',display:'flex',alignItems:'center',gap:wide?14:10,padding:'0 16px',borderBottom:v2.line,background:'var(--panel)',minWidth:0,overflow:'hidden'}}>
    <button onClick={()=>setTab('chat')} title="Back to chat" aria-label="PayoutPartner, back to chat" style={{display:'flex',alignItems:'center',gap:8,flex:'none',background:'none',border:'none',padding:0,cursor:'pointer',color:'var(--text)',fontFamily:'inherit'}}><MaruMark size={20}/><span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:15}}>PayoutPartner</span></button>
    {wide&&<VMenu label={<><span className={window.PP_QUOTE_STALE?undefined:'rf-read'} title={window.PP_QUOTE_WHY||(window.PP_QUOTE_STALE?'Market closed: this is the last traded price':undefined)} style={{width:7,height:7,borderRadius:'50%',background:window.PP_QUOTE_STALE?'var(--text-dim)':'var(--green)',flex:'none'}}></span><b style={{fontFamily:'var(--font-mono)'}}>{inst}</b> <span style={{fontFamily:'var(--font-mono)',color:'var(--text-mid)'}}>{price.toFixed(2)}</span></>} align="left" items={[{head:'Reading now · click to switch'},...PP.instruments.filter(x=>x.watch).map(x=>({icon:x.sym===inst?'●':'○',label:x.sym+' · '+x.name,hint:x.group,onClick:()=>setInst&&setInst(x.sym)})),'-',{head:'Add from your watchlist'},...PP.instruments.filter(x=>!x.watch).map(x=>({icon:'+',label:x.sym+' · '+x.name,onClick:()=>setInst&&setInst(x.sym)}))]}/>}
    {wide?tabRow:<span style={{flex:1}}></span>}
    {wide&&window.PPSearch&&<PPSearch setTab={setTab}/>}
    {window.PP_LIVE&&<span data-tour="alerts"><VMenu label={'🔔'+((window.PP_ALERTS||[]).length?' '+window.PP_ALERTS.length:'')} items={ppAlertItems()}/></span>}
    <span data-tour="guards"><VMenu label={<><span style={{display:'flex',gap:3}}>{guards.map(g=><VDot key={g.id} c={vstate[g.state]} pulse={g.state==='blind'||g.state==='failed'}/>)}</span>Guards</>} style={anyBad?{border:'1px solid var(--red)'}:null} items={[{head:'Protections · always named'},...guards.map(g=>({icon:<VDot c={vstate[g.state]}/>,label:g.name,hint:g.label||g.state.toUpperCase(),keep:true,onClick:()=>setGuard(g.id,g.state==='armed'?'off':g.state==='off'?'blind':'armed')})),'-',{icon:'↻',label:window.ppFeedName()!=='TradingView'?'Re-read '+window.ppFeedName()+' account + re-check':'Repair broker panel + re-check',onClick:()=>{if(window.PP_LIVE&&window.PPLiveAct){window.PPLiveAct.repairBrokerPanel();notify(window.ppFeedName()!=='TradingView'?'Re-reading your '+window.ppFeedName()+' account and guards…':'Re-reading the broker panel and guards…');}else notify('Guards re-query from the live feed.');}}]}/></span>
    <span data-tour="feed"><VMenu label={<><VDot c={feed==='ok'?'var(--green)':feed==='killed'?'var(--amber)':'var(--red)'} pulse={feed==='dead'}/>Feed</>} items={[{head:'Live feed self-test'},...ppFeedItems(feed),...(window.PP&&PP.nt8&&PP.nt8.enabled?[{head:window.ppFeedName()},{icon:<VDot c={PP.nt8.trusted?'var(--green)':'var(--red)'}/>,label:PP.nt8.trusted?'Connected':'Not connected',hint:(PP.nt8.differencesToday||0)+' differences today'}]:[]),{icon:'↻',label:'Re-run checks',onClick:()=>{if(window.PP_LIVE&&window.PPLiveAct){window.PPLiveAct.feedSelfTest();notify('Running the live-feed self-test…');}else notify('🔒 Feed re-check not wired — status comes from the live feed.');}},...(window.PP&&PP.nt8&&PP.nt8.mode==='nt8'?[]:['-',{head:'TradingView'},feed==='killed'?{icon:'↻',label:'Reconnect TradingView',warn:true,onClick:()=>{if(window.PPLiveAct)window.PPLiveAct.restoreTv();}}:{icon:'🛑',label:'Kill TradingView',hint:'closes the app',danger:true,onClick:()=>{if(window.PPLiveAct)window.PPLiveAct.killTv();}}]),...(window.PP_LIVE?[]:[{icon:'⚠',label:'Simulate disconnect',onClick:()=>setFeed('dead')}])]}/></span>
    <button data-tour="account" onClick={onAccount} style={{...v2.chip,flex:'0 1 auto',minWidth:0,overflow:'hidden'}}><VDot c="var(--green)"/><span style={{overflow:'hidden',textOverflow:'ellipsis'}}>{acct.name}{wide?' · '+acct.size:''}</span> <span style={{color:'var(--amber)',fontWeight:600}}>{stage}</span><span style={{color:'var(--text-dim)'}}>⇄</span></button>
    {wide&&(window.PPClockMenu?<PPClockMenu/>:<span style={{...v2.mono,fontSize:11,color:'var(--text-dim)',flex:'none',lineHeight:1.25,textAlign:'right'}}>{clock} IST<br/>{ppSessionNow()}</span>)}
    {/* 2026-11-19 (Anoop): the tour lives in the three dots, and Settings is a button that is always there. */}
    {wide?<>{onRulebook&&<button onClick={onRulebook} title="Your Rulebook: your own limits, in one place" style={{...v2.chip,flex:'none'}}>Rulebook</button>}
    {settingsBtn}
    <button onClick={onToggleMode} title={mode==='light'?'Switch to dark mode':'Switch to light mode'} aria-label={mode==='light'?'Dark mode':'Light mode'} style={{...v2.chip,border:'none',background:'none',fontSize:15,padding:'0 4px'}}>{mode==='light'?'🌙':'☀️'}</button>
    <span data-tour="tour-btn"><VMenu label="⋯ More" items={[{icon:'⛶',label:full?'Leave full screen':'Full screen',onClick:onFull},{icon:'?',label:'Guided tour',onClick:onTour},...(onRulebook?[{icon:'📖',label:'Rulebook',onClick:onRulebook}]:[]),...(onFeedback?[{icon:'💬',label:'Send feedback',onClick:onFeedback}]:[])]}/></span></>:<>{settingsBtn}
    <span data-tour="tour-btn"><VMenu label="⋯" items={[{icon:'⛶',label:'Full-screen reading',onClick:onFull},{icon:'?',label:'Guided tour',onClick:onTour},...(onRulebook?[{icon:'📖',label:'Rulebook',onClick:onRulebook}]:[]),...(onFeedback?[{icon:'💬',label:'Send feedback',onClick:onFeedback}]:[]),{icon:mode==='light'?'🌙':'☀️',label:mode==='light'?'Dark mode':'Light mode',onClick:onToggleMode}]}/></span></>}
  </header>{!wide&&<div style={{flex:'none',borderBottom:v2.line,background:'var(--panel)',display:'flex',alignItems:'center'}}>{tabRow}<span style={{...v2.mono,fontSize:11.5,color:'var(--text-mid)',padding:'0 12px',whiteSpace:'nowrap',flex:'none'}}>{inst} <b style={{color:'var(--text)'}}>{price.toFixed(2)}</b> · {PP.instrument.tf} · {clock} IST</span></div>}</>;}

function V2Alarms({feed,guards,onRepair}){const blind=guards.filter(g=>g.state==='blind'),failed=guards.filter(g=>g.state==='failed');
  return <>{feed==='dead'&&<div role="alert" style={{flex:'none',background:'var(--red)',color:'#fff',fontWeight:800,fontSize:12.5,letterSpacing:'.06em',textAlign:'center',padding:'8px',animation:'rf-pulse 1.1s ease-in-out infinite'}}>⚠ {(window.ppFeedName?window.ppFeedName():window.SizeWords.platformName()).toUpperCase()} NOT CONNECTED — PRICES AND POSITIONS ARE STALE — DO NOT OPEN NEW TRADES</div>}
    {failed.length>0&&<div role="alert" style={{flex:'none',background:'var(--red)',color:'#fff',fontWeight:700,fontSize:12.5,textAlign:'center',padding:'8px'}}>🛑 NOT PROTECTING YOU: {failed.map(g=>g.name+(g.detail?' ('+g.detail.split(' · ')[1]+')':'')).join(', ')}</div>}
    {blind.length>0&&<div role="alert" style={{flex:'none',background:'var(--amber-dim),var(--surface)',borderBottom:'1px solid var(--amber)',color:'var(--text)',fontSize:12.5,padding:'8px 16px',display:'flex',gap:8,alignItems:'center'}}><b style={{color:'var(--amber)'}}>Live feed health:</b>{blind.map(g=>g.name).join(', ')} {blind.length>1?'are':'is'} BLIND — {window.ppFeedName?window.ppFeedName():window.SizeWords.platformName()} returned no positions.<button onClick={onRepair} style={{...v2.link,marginLeft:'auto'}}>Repair now</button></div>}</>;}
function V2Toasts({items,onClose}){return <div style={{position:'absolute',top:64,right:16,zIndex:70,display:'flex',flexDirection:'column',gap:8,width:320}}>{items.map(t=><div key={t.id} role="status" style={{background:'var(--surface)',border:'1px solid var(--border2)',borderLeft:'3px solid '+(t.tone==='warn'?'var(--red)':'var(--accent)'),borderRadius:'var(--radius-tile)',boxShadow:'var(--shadow-3)',padding:'8px 12px',display:'flex',gap:8,fontSize:12.5,lineHeight:1.45,animation:'rf-fly-in .15s ease-out'}}><span style={{flex:1}}>{t.text}</span><button onClick={()=>onClose(t.id)} aria-label="Dismiss" style={{background:'none',border:'none',color:'var(--text-dim)',cursor:'pointer'}}>×</button></div>)}</div>;}
function V2InTradeOpen({t,hide}){return <div style={{flex:'none',display:'flex',alignItems:'center',gap:16,padding:'8px 20px',borderBottom:v2.line,background:'var(--accent-dim)',fontSize:12.5,flexWrap:'wrap'}}><b style={{letterSpacing:'.06em',fontSize:11}}>IN TRADE</b><span style={v2.mono}>{t.side} {t.qty}{t.sym?' '+t.sym:''}{t.entry?' @ '+t.entry.toFixed(2):''} · held {t.since}</span><span>peak <b style={{...v2.mono,color:'var(--green)'}}>{t.peakTxt||('+'+t.peakR+'R')}</b> · given back <b style={{...v2.mono,color:'var(--amber)'}}>{t.givebackTxt||(t.givebackR+'R')}</b>{t.unreal!=null&&<> · open <b style={{...v2.mono,color:t.unreal>=0?'var(--green)':'var(--red)'}}>{ppTradeUsd(t.unreal)}</b></>}</span><span style={{color:'var(--text-mid)'}}>{t.thesis}</span><button onClick={hide} style={{...v2.link,marginLeft:'auto'}}>Hide</button></div>;}
function ppTradeUsd(n){return window.SizeWords.tradeUsd(n);}
function ppTradePts(t){if(t.entry==null||t.exit==null)return null;const p=(t.side==='Short'?t.entry-t.exit:t.exit-t.entry);return window.SizeWords.moveText(p,t.entry);}
function ppMmSs(sec){return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');}
/* The strip stays up: open, just closed (for the cooldown), or flat. Hide keeps one line with the state. */
function V2Sheet({title,onClose,children,width=520}){return <div style={{position:'absolute',inset:0,zIndex:80,background:'color-mix(in srgb,var(--bg) 70%,transparent)',display:'grid',placeItems:'center'}} onMouseDown={e=>e.target===e.currentTarget&&onClose()}><div style={{width,maxWidth:'92%',maxHeight:'86%',overflow:'auto',background:'var(--surface)',border:'1px solid var(--border2)',borderRadius:'var(--radius-card)',boxShadow:'var(--shadow-3)',padding:'20px 20px'}}><div style={{display:'flex',alignItems:'center',marginBottom:12}}><span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:19,flex:1}}>{title}</span><button onClick={onClose} aria-label="Close" style={{background:'none',border:'none',color:'var(--text-dim)',fontSize:18,cursor:'pointer'}}>×</button></div>{children}</div></div>;}
const ESC_OPTS=[["observe", "Observe — record, suppress nothing"], ["gate", "Gate — skip debates outside the band"], ["off", "Off — untouched"]];
const VOICE_OPTS=[["en-IN-NeerjaNeural", "Neerja — Indian English"], ["en-IN-PrabhatNeural", "Prabhat — Indian English"], ["en-US-JennyNeural", "Jenny — US"], ["en-US-GuyNeural", "Guy — US"], ["browser", "Browser — offline"]];
function V2Settings({onClose,skin,setSkin,mode,setMode}){
  const [pane,setPane]=React.useState(window.PP_LIVE&&window.PPBrainsPane?'brains':'keys');const [st,setSt]=React.useState({});const [diag,setDiag]=React.useState(window.PP_LIVE?'No diagnostics have been run from this screen.':'Last call 19:12 IST · 412 ms · ok. Rubric stability 8/8 last run.');const [keys,setKeys]=React.useState(null);React.useEffect(()=>{fetch('/health',{cache:'no-store'}).then(r=>r.json()).then(h=>{if(h&&h.ai&&h.ai.keys)setKeys(h.ai.keys);}).catch(()=>{});},[]);
  // F7/F8: start from the saved values, and Save writes only what changed here.
  const cfg0=React.useRef(window.PP_LIVE?window.PP_CONFIG||null:null).current;
  const init0=React.useRef({mute:!!(cfg0&&cfg0.telegramMuted),tv:!!(cfg0&&cfg0.tvEnabled),voice:(cfg0&&cfg0.edgeVoice)||'en-IN-NeerjaNeural',env:(cfg0&&cfg0.tvEnv)||'demo'}).current;
  const [chk,setChk]=React.useState({journal:true,router:true,mute:init0.mute,tv:init0.tv});
  const [sv,setSv]=React.useState({backend:'typesafe',model:'',esc:'observe',voice:init0.voice,env:init0.env});
  const ts0=React.useRef(null);
  React.useEffect(()=>{if(!window.PP_LIVE||!window.PPLiveAct)return;window.PPLiveAct._rules().then(r=>{const t=(r&&r.typesafe)||{},rt=t.router||{};ts0.current={backend:t.backend||'typesafe',model:t.model||'',esc:rt.escalationMode||'observe',journal:t.enabled===true,router:!!rt.enabled};setSv(s=>({...s,backend:ts0.current.backend,model:ts0.current.model,esc:ts0.current.esc}));setChk(c=>({...c,journal:ts0.current.journal,router:ts0.current.router}));}).catch(()=>{});},[]);
  const [guardSev,setGuardSev]=React.useState({SESSION_WINDOW:'warn',NEWS_WINDOW:'warn'});
  React.useEffect(()=>{fetch('/api/pp-risk-severity',{cache:'no-store'}).then(r=>r.json()).then(s=>{if(s&&s.severity)setGuardSev(s.severity);}).catch(()=>{});},[]);
  const [kv,setKv]=React.useState({ds:'',gm:'',ts:'',tg:'',tgc:'',tvName:'',tvPass:'',tvApp:'',tvCid:'',tvSec:''});
  const [prot,setProt]=React.useState({eval:{stop:'',target:'',be:'',trail:''},funded:{stop:'',target:'',be:'',trail:''}});
  const setGuard=(code,v)=>{setGuardSev({...guardSev,[code]:v});fetch('/api/pp-risk-severity?code='+code+'&severity='+v,{cache:'no-store'}).catch(()=>{});};
  const inp={width:'100%',boxSizing:'border-box',height:34,background:'var(--surface2)',border:v2.line,borderRadius:'var(--radius-tile)',padding:'0 8px',color:'var(--text)',fontFamily:'var(--font-mono)',fontSize:12.5};
  // These stay the same component across renders; a new one each render would drop focus on every keystroke.
  const F=React.useRef(({label,hint,children})=><div style={{display:'grid',gridTemplateColumns:'200px minmax(0,1fr)',gap:'4px 20px',padding:'12px 0',borderBottom:v2.line,alignItems:'start'}}><div style={{fontSize:13,fontWeight:600,paddingTop:8}}>{label}</div><div>{children}{hint&&<div style={{...v2.k,marginTop:4,lineHeight:1.45}}>{hint}</div>}</div></div>).current;
  const Key=React.useRef(({id,ph,val,set})=>{const [show,setShow]=React.useState(false);return <div style={{display:'flex',gap:4}}><input type={show?'text':'password'} placeholder={ph} value={val||''} autoComplete="off" onChange={e=>set&&set(e.target.value)} style={inp}/><button onClick={()=>setShow(!show)} style={{...v2.chip,height:34}}>{show?'Hide':'Show'}</button></div>;}).current;
  const Check=({k,label,note})=><label style={{display:'flex',alignItems:'center',gap:8,fontSize:13,cursor:'pointer',padding:'2px 0'}}><VToggle on={chk[k]} onChange={v=>setChk({...chk,[k]:v})} label={label}/><span>{label} {note&&<span style={{color:'var(--text-dim)'}}>— {note}</span>}</span></label>;
  const Sel=React.useRef(({opts,val,set})=><select value={val} onChange={e=>set(e.target.value)} style={{...inp,fontFamily:'inherit'}}>{opts.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>).current;
  const Num=React.useRef(({ph,val,set})=><input type="number" placeholder={ph} value={val||''} onChange={e=>set&&set(e.target.value)} style={inp}/>).current;
  const Stage=React.useRef(({name,val,set})=><F label={name}><div style={{display:'grid',gridTemplateColumns:'repeat(4,minmax(0,1fr))',gap:8}}>{[['Stop ($)','stop'],['Target ($)','target'],['Break-even at ($)','be'],['Trail distance ($)','trail']].map(([l,k])=><label key={l}><div style={{...v2.k,marginBottom:4}}>{l}</div><Num ph="" val={val[k]} set={v=>set(k,v)}/></label>)}</div></F>).current;
  const doSave=()=>{const saved=[];if(window.PP_LIVE&&window.PPLiveAct){const set=window.PPLiveAct.setConfig,setR=window.PPLiveAct.setRules;
    if(kv.ds&&kv.ds.trim()){set('deepseekApiKey',kv.ds.trim());saved.push('DeepSeek key');}
    if(kv.gm&&kv.gm.trim()){set('geminiApiKey',kv.gm.trim());saved.push('Gemini key');}
    if(kv.ts&&kv.ts.trim()){set('typesafeApiKey',kv.ts.trim());saved.push('TypeSafe key');}
    if(kv.tg&&kv.tg.trim()){set('telegramBotToken',kv.tg.trim());saved.push('Telegram token');}
    if(kv.tgc&&kv.tgc.trim()){set('telegramChatId',kv.tgc.trim());saved.push('Telegram chat id');}
    if(cfg0&&chk.mute!==init0.mute){set('telegramMuted',chk.mute);saved.push('phone mute');}
    if(kv.tvName&&kv.tvName.trim()){set('tvName',kv.tvName.trim());saved.push('Tradovate user');}
    if(kv.tvPass){set('tvPassword',kv.tvPass);saved.push('Tradovate password');}
    if(kv.tvApp&&kv.tvApp.trim()){set('tvAppId',kv.tvApp.trim());saved.push('Tradovate app id');}
    if(kv.tvCid&&kv.tvCid.trim()){set('tvCid',kv.tvCid.trim());saved.push('Tradovate CID');}
    if(kv.tvSec){set('tvSec',kv.tvSec);saved.push('Tradovate secret');}
    if(cfg0&&chk.tv!==init0.tv){set('tvEnabled',chk.tv);saved.push('live feed switch');}
    if(cfg0&&sv.voice!==init0.voice){set('edgeVoice',sv.voice);saved.push('speaking voice');}
    if(cfg0&&sv.env!==init0.env){set('tvEnv',sv.env);saved.push('Tradovate environment');}
    const t0=ts0.current;if(t0&&(sv.backend!==t0.backend||sv.model.trim()!==t0.model||sv.esc!==t0.esc||chk.journal!==t0.journal||chk.router!==t0.router)){setR({typesafe:{backend:sv.backend,model:sv.model.trim(),enabled:!!chk.journal,router:{enabled:!!chk.router,escalationMode:sv.esc}}});saved.push('TypeSafe settings');}
    const readProt=p=>{const o={};const n=k=>{const x=parseFloat(p[k]);return Number.isFinite(x)?x:undefined;};const s=n('stop'),t=n('target'),be=n('be'),tr=n('trail');if(s!==undefined)o.stopLossUsd=s;if(t!==undefined)o.takeProfitUsd=t;if(be!==undefined)o.breakEvenAtUsd=be;if(tr!==undefined)o.trailDistanceUsd=tr;return o;};
    const we=readProt(prot.eval),wf=readProt(prot.funded);if(Object.keys(we).length||Object.keys(wf).length){const ap={enabled:true};if(Object.keys(we).length)ap.eval=we;if(Object.keys(wf).length)ap.funded=wf;setR({autoProtection:ap});saved.push('auto-protection');}
    window.PPNotify&&window.PPNotify(saved.length?('Saved: '+saved.join(', ')+'.'):'Nothing new — blank fields keep their existing value.');
  }else{window.PPNotify&&window.PPNotify('Needs the live server.','warn');}
  onClose();};
  const panes=[...(window.PPBrainsPane?[['brains','Brains','Is the AI working, cost, actions']]:[]),['keys','Keys','AI keys, models, voice'],...(window.PPDataFolderPane?[['data','Your data','Where trades are saved']]:[]),['trading','Trading','Auto-protection per stage'],['integrations','Integrations','Telegram, broker live feed'],['diagnostics','Diagnostics','Tests and measurements'],['appearance','Appearance','Skin and mode']];
  return <div style={{position:'absolute',inset:0,zIndex:80,background:'color-mix(in srgb,var(--bg) 70%,transparent)',display:'grid',placeItems:'center'}} onMouseDown={e=>e.target===e.currentTarget&&onClose()}>
    <div role="dialog" aria-label="Settings" style={{width:'min(1040px,94vw)',height:'min(720px,90vh)',display:'flex',flexDirection:'column',background:'var(--surface)',border:'1px solid var(--border2)',borderRadius:'var(--radius-card)',boxShadow:'var(--shadow-3)',overflow:'hidden'}}>
      <div style={{display:'flex',alignItems:'baseline',gap:8,padding:'16px 24px',borderBottom:v2.line}}><span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:20}}>Settings</span><span style={{...v2.k,letterSpacing:'.06em'}}>v5 · control room</span><span style={{flex:1}}></span><button onClick={onClose} aria-label="Close" style={{background:'none',border:'none',color:'var(--text-dim)',fontSize:20,cursor:'pointer'}}>×</button></div>
      <div style={{flex:1,display:'flex',minHeight:0}}>
        <nav style={{width:220,flex:'none',borderRight:v2.line,padding:'12px 8px',background:'var(--panel)',display:'flex',flexDirection:'column',gap:2}}>{panes.map(([id,l,h])=><button key={id} onClick={()=>setPane(id)} style={{textAlign:'left',padding:'8px 12px',borderRadius:'var(--radius-tile)',border:'none',background:pane===id?'var(--surface)':'transparent',boxShadow:pane===id?'0 0 0 1px var(--border)':'none',color:'var(--text)',fontFamily:'inherit',cursor:'pointer'}}><div style={{fontSize:13.5,fontWeight:pane===id?600:500}}>{l}</div><div style={{...v2.k,fontSize:11}}>{h}</div></button>)}</nav>
        <div style={{flex:1,overflow:'auto',padding:'4px 28px 24px'}}>
          {window.PP_LIVE&&pane!=='brains'&&pane!=='data'&&<div style={{padding:'8px 12px',margin:'0 0 12px',border:'1px solid var(--amber)',borderRadius:'var(--radius-tile)',background:'var(--amber-dim)',fontSize:12.5,lineHeight:1.5}}>Keys, auto-protection and trading guards save here (a blank key keeps the existing one). Account numbers are derived and shown read-only in the left panel.</div>}{pane==='brains'&&window.PPBrainsPane&&<PPBrainsPane notify={window.PPNotify}/>}{pane==='data'&&window.PPDataFolderPane&&<PPDataFolderPane/>}{pane==='keys'&&<>{keys&&<div style={{...v2.k,padding:'8px 0 4px',lineHeight:1.5}}>DeepSeek key {keys.deepseek?'✓ configured':'✗ not configured'} · Gemini key {keys.gemini?'✓ configured':'✗ not configured'}</div>}
            <F label="DeepSeek API key" hint="Every agent — chat, voice, Scalper, Debate, Judge. Blank = keep the existing key."><Key id="ds" ph="sk-…" val={kv.ds} set={v=>setKv({...kv,ds:v})}/></F>
            <F label="Gemini API key" hint="Backup, or the main brain if you pick Gemini under Brains › Who answers."><Key id="gm" ph="AIza…" val={kv.gm} set={v=>setKv({...kv,gm:v})}/></F>
            <F label="TypeSafe API key" hint="Classifies journal notes and ranks setups. Never decides size or stops."><Key id="ts" ph="apikey_…" val={kv.ts} set={v=>setKv({...kv,ts:v})}/></F>
            <F label="Model" hint="Blank uses the backend default. The id is host-specific."><input placeholder="jev-latest" value={sv.model} onChange={e=>setSv({...sv,model:e.target.value})} style={inp}/></F>
            <F label="TypeSafe uses"><Check k="journal" label="Classify journal notes" note="one call per saved note"/><Check k="router" label="Rank armed setups" note="shadow, one call per setup"/></F>
            <F label="Debate escalation"><Sel val={sv.esc} set={v=>setSv({...sv,esc:v})} opts={ESC_OPTS}/></F>
            <F label="Speaking voice"><Sel val={sv.voice} set={v=>setSv({...sv,voice:v})} opts={VOICE_OPTS}/></F>
          </>}
          {pane==='trading'&&<>
            <div style={{padding:'12px 0',borderBottom:v2.line}}><div style={{fontSize:14,fontWeight:600}}>Auto-protection — one roof, per stage</div><div style={{...v2.k,marginTop:4,lineHeight:1.5,maxWidth:'70ch'}}>Every per-trade number, one place. The app warns you at the stop and target, and once in profit it <b style={{color:'var(--text)'}}>tracks a trailing stop</b> (break-even first, then behind the peak) so a winner is banked instead of closed early. Blank = keep the current value; <b style={{color:'var(--text)'}}>0 in both trail boxes = no trailing</b>.</div></div>
            <Stage name="Evaluation" val={prot.eval} set={(k,v)=>setProt({...prot,eval:{...prot.eval,[k]:v}})}/>
            <Stage name="Funded" val={prot.funded} set={(k,v)=>setProt({...prot,funded:{...prot.funded,[k]:v}})}/>
            <div style={{padding:'12px 0',borderBottom:v2.line}}><div style={{fontSize:14,fontWeight:600}}>Trading guards</div><div style={{...v2.k,marginTop:4,lineHeight:1.5}}>Off: no reminder · Warn: a heads-up, and you decide.</div></div>
            <F label="Trade only in my session window"><VSeg options={[{value:'off',label:'Off'},{value:'warn',label:'Warn'}]} value={guardSev.SESSION_WINDOW} onChange={v=>setGuard('SESSION_WINDOW',v)}/></F>
            <F label="Hold during high-impact news"><VSeg options={[{value:'off',label:'Off'},{value:'warn',label:'Warn'}]} value={guardSev.NEWS_WINDOW} onChange={v=>setGuard('NEWS_WINDOW',v)}/></F>
            <div style={{...v2.k,padding:'12px 0',lineHeight:1.5}}>Account numbers — balance, floor, buffer, day stop, target and cushion — are <b style={{color:'var(--text)'}}>not</b> set here. They come from the account’s own terms and show live in the left panel’s Account row.</div>
          </>}
          {pane==='integrations'&&<>
            <div style={{...v2.k,fontSize:10.5,letterSpacing:'.08em',textTransform:'uppercase',paddingTop:12}}>Telegram</div>
            <F label="Bot token"><Key id="tg" ph="from @BotFather" val={kv.tg} set={v=>setKv({...kv,tg:v})}/></F>
            <F label="Chat ID"><input placeholder="message your bot, paste the id it replies with" value={kv.tgc||''} onChange={e=>setKv({...kv,tgc:e.target.value})} style={inp}/></F>
            <F label="Phone notifications" hint="Mute works both ways: this switch and the bot’s /mute · /unmute flip the same setting."><Check k="mute" label="Mute phone notifications" note="tick when you’re at the charts"/></F>
            <div style={{...v2.k,fontSize:10.5,letterSpacing:'.08em',textTransform:'uppercase',paddingTop:16}}>Broker live feed (Tradovate)</div>
            <F label="Live feed"><Check k="tv" label="Enable live feed" note="only if your firm permits API access"/></F>
            <F label="Environment"><Sel val={sv.env} set={v=>setSv({...sv,env:v})} opts={[['demo','demo'],['live','live']]}/></F>
            <F label="Username"><input placeholder="your Tradovate login" value={kv.tvName||''} onChange={e=>setKv({...kv,tvName:e.target.value})} style={inp}/></F>
            <F label="Password"><Key id="pw" ph="" val={kv.tvPass} set={v=>setKv({...kv,tvPass:v})}/></F>
            <F label="App ID"><input placeholder="PayoutPartner" value={kv.tvApp||''} onChange={e=>setKv({...kv,tvApp:e.target.value})} style={inp}/></F>
            <F label="API key (CID) / secret"><div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}><input placeholder="cid" value={kv.tvCid||''} onChange={e=>setKv({...kv,tvCid:e.target.value})} style={inp}/><input type="password" placeholder="secret" value={kv.tvSec||''} onChange={e=>setKv({...kv,tvSec:e.target.value})} style={inp}/></div></F>
            <F label="Connection" hint={st.tv||'Not tested. Confirm your firm allows API access before enabling.'}><button onClick={()=>{setSt({...st,tv:'Testing…'});if(window.PP_LIVE&&window.PPLiveAct){window.PPLiveAct.tradovateTest().then(function(r){var ok=r&&r.ok!==false;setSt({...st,tv:ok?'Connected — see the result in the chat/log.':'Failed: '+((r&&r.error)||'no reason')});}).catch(function(e){setSt({...st,tv:'Failed: '+e.message});});}else setSt({...st,tv:'Needs the live server.'});}} style={{...v2.chip,height:34}}>Test connection</button></F>
          </>}
          {pane==='diagnostics'&&<>
            <F label="TypeSafe" hint={diag}><div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
              <button onClick={()=>{setDiag('Running one real TypeSafe call…');if(window.PP_LIVE&&window.PPLiveAct){window.PPLiveAct.testTypesafe().then(r=>{const d=r&&r.data||{};setDiag(d.ok===false?('Test call failed: '+(d.error||'no reason')):('Test call ok'+(d.ms?' · '+d.ms+' ms':'')));}).catch(e=>setDiag('Test call failed: '+e.message));}else setDiag('Needs the live server.');}} style={{...v2.chip,height:34}}>Send one test call</button>
              <button onClick={()=>{setDiag('Running the rubric-stability sweep…');if(window.PP_LIVE&&window.PPLiveAct){window.PPLiveAct.checkConsistency().then(r=>setDiag('Rubric sweep: '+(r&&r.data&&r.data.summary?r.data.summary:'done'))).catch(e=>setDiag('Consistency check failed: '+e.message));}else setDiag('Needs the live server.');}} style={{...v2.chip,height:34}}>Check rubric stability</button>
              <button onClick={()=>{setDiag('Re-scoring stored answers…');if(window.PP_LIVE&&window.PPLiveAct){window.PPLiveAct.answerSweep().then(r=>{const d=r&&r.data||{};setDiag(d.count!=null?('Re-scored '+d.count+' stored answers.'):'Sweep done');}).catch(e=>setDiag('Sweep failed: '+e.message));}else setDiag('Needs the live server.');}} style={{...v2.chip,height:34}}>Replay stored answers</button>
              <button onClick={()=>setDiag(window.PP_LIVE?'No diagnostics have been run from this screen.':'Last call 19:12 IST · 412 ms · ok. Rubric stability 8/8 last run.')} style={{...v2.chip,height:34}}>Refresh</button>
            </div></F>
            <div style={{...v2.k,padding:'12px 0'}}>These run tests and measurements. They change nothing; they are tools, not settings.</div>
          </>}
          {pane==='appearance'&&<>
            <F label="Mode"><VSeg options={['light','dark']} value={mode} onChange={setMode}/></F>
          </>}
        </div></div>
      <div style={{display:'flex',justifyContent:'flex-end',gap:8,padding:'12px 24px',borderTop:v2.line,background:'var(--panel)'}}><button onClick={onClose} style={{...v2.chip,height:36}}>Cancel</button><button onClick={doSave} style={{...v2.chip,height:36,background:'var(--accent)',color:'var(--accent-active-text)',border:'none',fontWeight:600,padding:'0 16px'}}>Save</button></div>
    </div></div>;}
function V2Recap({onClose,today}){return <V2Sheet title="Day recap · 24/10/2026" onClose={onClose} width={560}><div style={{display:'grid',gridTemplateColumns:'auto 1fr',gap:20,alignItems:'center'}}><Maru pnl={today.pnl} peak={today.peak} trough={today.trough} height={120}/><div><div style={v2.k}>Today’s one fix</div><div style={{fontSize:17,fontWeight:600,lineHeight:1.35,margin:'4px 0 8px'}}>Take the first target at 1R.</div><div style={{fontSize:13,color:'var(--text-mid)',lineHeight:1.55}}>Body day: inside size, no chase, gave back {fmt(Math.max(0,today.peak-today.pnl))} of {fmt(today.peak)}. {today.n} trades, net <b style={{...v2.mono,color:pc(today.pnl)}}>{fmtS(today.pnl)}</b>.</div></div></div></V2Sheet>;}

function V2Jessi({msgs,onSend,modes,setModes,onLogTrade}){const [open,setOpen]=React.useState(innerHeight>=700);const [focus,setFocus]=React.useState(false);const [v,setV]=React.useState('');const [log,setLog]=React.useState(false);const ref=React.useRef(null);
  React.useEffect(()=>{if(ref.current)ref.current.scrollTop=1e6;},[msgs,open]);
  const last=[...msgs].reverse().find(m=>m.role!=='user');const send=t=>{const x=(t??v).trim();if(!x)return;onSend(x);setV('');setOpen(true);};
  const mb=(k,l,ic,on)=><button key={k} title={l} onClick={()=>setModes({...modes,[k]:!modes[k]})} style={{fontFamily:'inherit',fontSize:11.5,padding:'3px 8px',borderRadius:'var(--radius-chip)',border:'1px solid '+(on?'var(--accent)':'var(--border)'),background:on?'var(--accent-dim)':'transparent',color:on?'var(--text)':'var(--text-dim)',cursor:'pointer',whiteSpace:'nowrap'}}>{ic} {l}</button>;
  const tiny={width:64,background:'var(--surface2)',border:v2.line,borderRadius:'var(--radius-tile)',padding:'4px 8px',color:'var(--text)',fontFamily:'inherit',fontSize:11.5};
  return <div style={{flex:'none',borderTop:v2.line,background:'var(--panel)'}}>
    {open&&<div ref={ref} style={{maxHeight:'min(240px,22vh)',overflow:'auto',padding:'12px 24px 4px',display:'flex',flexDirection:'column',gap:12}}>{msgs.slice(-3).map((m,i)=><JessiMsg key={msgs.length+i} m={m} onSend={send}/>)}</div>}
    <div data-tour="jessi" style={{display:'flex',alignItems:'center',gap:8,padding:'8px 16px 4px',flexWrap:'wrap'}}>
      <button onClick={()=>setOpen(!open)} style={{background:'none',border:'none',padding:0,cursor:'pointer',display:'flex',alignItems:'center',gap:8,color:'var(--text)',fontFamily:'inherit',flex:'none'}}><VDot c={JT[last.type||'coach']}/><b style={{fontWeight:600,fontSize:13}}>Jessi</b><span style={{color:'var(--text-dim)',fontSize:11}}>{open?'▾':'▸'}</span></button>
      {mb('debate','Debate','⚖',modes.debate)}{mb('scalper','Scalper','⚡',modes.scalper)}<button title="Refresh price + read" style={{...v2.link,textDecoration:'none'}} onClick={()=>onSend('Refresh')}>↻</button>
      {!open&&<span style={{fontSize:12.5,color:'var(--text-mid)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',minWidth:0,flex:'1 1 200px'}}>{last.text}</span>}
    </div>
    {focus&&<div style={{display:'flex',gap:4,padding:'4px 16px',flexWrap:'wrap'}}>{['pre-session','analyze','4H bias','1H engulf','set alert','log trade'].map(h=><button key={h} onMouseDown={e=>{e.preventDefault();send(h);}} style={{fontFamily:'inherit',fontSize:11.5,padding:'3px 8px',borderRadius:'var(--radius-chip)',border:v2.line,background:'transparent',color:'var(--text-dim)',cursor:'pointer'}}>{h}</button>)}</div>}
    <div style={{display:'flex',alignItems:'center',gap:8,padding:'4px 16px 8px'}}>
      <button data-tour="hud" onClick={()=>setLog(!log)} title="Guardrail HUD — click for breakdown" style={{...v2.mono,fontSize:11,color:'var(--green)',background:'none',border:'none',padding:0,cursor:'pointer',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',maxWidth:'38%',flex:'0 1 auto'}}>● {PP.hud}</button>
      {log&&<span style={{display:'flex',gap:4,flex:'none'}}><input placeholder="size" style={tiny}/><input placeholder="P&L $" style={tiny}/><button onClick={()=>{onLogTrade();setLog(false);}} style={{...v2.chip,height:26,fontSize:11.5}}>Log trade</button></span>}
      <input value={v} onFocus={()=>setFocus(true)} onBlur={()=>setFocus(false)} onChange={e=>setV(e.target.value)} onKeyDown={e=>e.key==='Enter'&&send()} placeholder="Ask Jessi…" style={{flex:1,minWidth:0,background:'transparent',border:'none',outline:'none',color:'var(--text)',fontFamily:'inherit',fontSize:13,height:30}}/>
      <div style={{flex:1,minWidth:180,display:'flex',alignItems:'center',gap:4,background:'var(--surface2)',borderRadius:'var(--radius-bubble)',padding:'3px 3px 3px 12px'}}>
        <button onClick={()=>setModes({...modes,voice:!modes.voice})} aria-label="Voice" title="Voice in / voice out" style={{width:30,height:30,borderRadius:'var(--radius-btn)',border:'none',background:modes.voice?'var(--accent-dim)':'transparent',color:modes.voice?'var(--accent)':'var(--text-dim)',cursor:'pointer'}}>🎙</button>
        <button onClick={()=>send()} aria-label="Send" style={{width:30,height:30,borderRadius:'var(--radius-btn)',border:'none',background:'var(--accent)',color:'var(--accent-active-text)',cursor:'pointer'}}>↑</button></div></div>
  </div>;}
// Feedback (Anoop, 2026-11-19): it reaches the founder, and the trader is told it landed, with the date and time.
// Until this it was a stub that answered "Feedback not wired yet" and was hidden on a live desk altogether.
// `at` is the SERVER's timestamp, so what the trader reads and what the admin list shows name the same moment;
// a failure says so and KEEPS what they wrote, so nothing a trader typed is lost to a dropped connection.
function V2Feedback({onClose,notify,screen}){const [kind,setKind]=React.useState('idea');const [sent,setSent]=React.useState(null);const [txt,setTxt]=React.useState('');
  const [busy,setBusy]=React.useState(false),[err,setErr]=React.useState(null);
  const kinds=[['idea','💡 Idea'],['bug','🐞 Bug'],['love','❤️ Love it'],['confused','😕 Confusing']];
  const inp={width:'100%',boxSizing:'border-box',background:'var(--surface2)',border:v2.line,borderRadius:'var(--radius-tile)',padding:'8px 12px',color:'var(--text)',fontFamily:'inherit',fontSize:13};
  const stamp=iso=>{const d=new Date(iso);return isNaN(d)?'just now':d.toLocaleString(undefined,{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});};
  const send=()=>{
    const body=txt.trim();
    if(!body){setErr('Write something first.');return;}
    if(!(window.PPLiveAct&&window.PPLiveAct.sendFeedback)){setErr('This desk cannot send feedback.');return;}
    setBusy(true);setErr(null);
    window.PPLiveAct.sendFeedback(kind,body,screen||null)
      .then(r=>{setSent(r&&r.at?r.at:new Date().toISOString());notify&&notify('✓ Feedback sent — thank you.');})
      .catch(e=>setErr(e.message||'It did not send. Your note is still here — try again.'))
      .then(()=>setBusy(false));
  };
  return <div style={{position:'absolute',right:16,bottom:76,zIndex:85,width:320,background:'var(--surface)',border:'1px solid var(--border2)',borderRadius:'var(--radius-card)',boxShadow:'var(--shadow-3)',padding:16,animation:'rf-fly-in .14s ease-out'}}>
    <div style={{display:'flex',alignItems:'center',marginBottom:8}}><span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:16,flex:1}}>{sent?'Thank you 🙏':'Send feedback'}</span><button onClick={onClose} aria-label="Close" style={{background:'none',border:'none',color:'var(--text-dim)',fontSize:18,cursor:'pointer'}}>×</button></div>
    {sent?<>
      <div style={{fontSize:13,color:'var(--text-mid)',lineHeight:1.55}}>Sent to the PayoutPartner team on <b style={{color:'var(--text)'}}>{stamp(sent)}</b>. A person reads every note.</div>
      <button onClick={onClose} style={{width:'100%',height:34,marginTop:12,borderRadius:'var(--radius-btn)',border:'1px solid var(--border)',background:'transparent',color:'var(--text)',fontFamily:'inherit',fontSize:13,cursor:'pointer'}}>Close</button>
    </>:<>
      <div style={{...v2.k,marginBottom:4}}>Tell us anything — it goes straight to the team</div>
      <div style={{display:'flex',gap:4,flexWrap:'wrap',marginBottom:8}}>{kinds.map(([k,l])=><button key={k} onClick={()=>setKind(k)} style={{fontFamily:'inherit',fontSize:12,padding:'4px 8px',borderRadius:'var(--radius-chip)',border:'1px solid '+(kind===k?'var(--accent)':'var(--border)'),background:kind===k?'var(--accent-dim)':'transparent',color:'var(--text)',cursor:'pointer'}}>{l}</button>)}</div>
      <textarea value={txt} onChange={e=>setTxt(e.target.value)} rows="4" placeholder={kind==='bug'?'What happened? What did you expect?':'Tell us what you think…'} style={{...inp,resize:'vertical'}}></textarea>
      {err&&<div style={{fontSize:12,color:'var(--red)',lineHeight:1.45,margin:'8px 0'}}>⚠ {err}</div>}
      <button onClick={send} disabled={busy} style={{width:'100%',height:38,marginTop:8,borderRadius:'var(--radius-btn)',border:'none',background:'var(--accent)',color:'var(--accent-active-text)',fontFamily:'inherit',fontWeight:600,fontSize:13,cursor:busy?'default':'pointer',opacity:busy?.6:1}}>{busy?'Sending…':'Send to the team'}</button>
    </>}
  </div>;}
Object.assign(window,{v2,vstate,VDot,Fold,DeskItem,PPDeskCtx,VToggle,VSeg,VMenu,V2TopBar,V2Alarms,V2Toasts,V2Sheet,V2Settings,V2Recap,V2Jessi,V2Feedback});

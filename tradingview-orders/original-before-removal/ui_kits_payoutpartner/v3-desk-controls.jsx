// ── Desk Controls (2026-11-05, V3 By Question plan §2b) ──────────────────────
// Search (Ctrl+K) over the tabs' blocks, your rules and your trades, and a clock
// that can show every time in IST, ET, CT, London or UTC. The choice is kept in
// pp-v3-prefs on this computer. Reading and moving only; nothing here changes an
// alert, a sound or an order. Design-system tokens only.
const PP_TZS=[['IST','Asia/Kolkata'],['ET','America/New_York'],['CT · exchange','America/Chicago'],['London','Europe/London'],['UTC','UTC']];
function ppPrefs(){try{return JSON.parse(localStorage.getItem('pp-v3-prefs')||'{}')||{};}catch(e){return {};}}
function ppSetPref(k,v){try{const p=ppPrefs();p[k]=v;localStorage.setItem('pp-v3-prefs',JSON.stringify(p));}catch(e){}}
const ppTzTime=(tz,ms)=>new Date(ms).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:tz});
// The clock: the time in the zone you picked, the session under it, and every zone in the menu.
function PPClockMenu(){const [now,setNow]=React.useState(Date.now());React.useEffect(()=>{const i=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(i);},[]);
  const [tz,setTz]=React.useState(()=>{const p=ppPrefs().tz;return PP_TZS.some(z=>z[0]===p)?p:'IST';});
  const cur=PP_TZS.find(z=>z[0]===tz)||PP_TZS[0];
  return <span data-tour="clock"><VMenu label={<span style={{...v2.mono,fontSize:11,color:'var(--text-dim)',lineHeight:1.25,textAlign:'right'}}>{ppTzTime(cur[1],now)} {cur[0].split(' ')[0]}<br/>{ppSessionNow()}</span>} style={{border:'none',background:'none',padding:'0 4px'}}
    items={[{head:'Show all times in'},...PP_TZS.map(([n,z])=>({icon:n===tz?'✓':'',label:n,hint:ppTzTime(z,now).slice(0,5),keep:true,onClick:()=>{setTz(n);ppSetPref('tz',n);}})),'-',{node:<span style={v2.k}>Session windows and trade times inside the app stay in IST.</span>}]}/></span>;}
// What search can open: each block of the five tabs, by the title it shows.
const PP_SEARCH_BLOCKS=[
  ['money',['When do you get paid?','Today\'s trades','Calendar and equity','Race to payout','Performance','Journal','Every trade']],
  ['process',['Pre-flight','Today against your rules','Rules as enforced','You vs Rules-you','Lessons and watches','Alignment','Why your red days happen','Survival math','Insights & patterns','Scorecard','Week tools','Expectancy by tag','Counterfactuals','Pattern memory','Past reviews','Odds calibration','Forensics','Past sessions','Week KPIs','Day by day','Money × process','Where the losses came from','Notes & commitment']],
  ['market',['Market brief','Gold brief','Framework now','Levels','Since your last exit','Trades','Before this trade','Trade ticket','Offer a ticket','Signals this session','Monitors','Daily note','Note for the day coach']],
  ['setup',['Active firm rules','Your Rulebook','Your funded hard stop','Size ladder','Trading mode','Playbooks','Prop-firm basics','Firm directory']],
  ['accounts',['Asset class','Recovery','Family','Costs and payouts','Start a new account','Lifetime detail','Journey','Connection recovery','Lifetime record']],
];
// Open a tab, then bring the block into view once the tab has drawn.
function ppSearchOpen(setTab,tab,title){setTab(tab);if(!title)return;setTimeout(()=>{const want=title.toLowerCase();const el=[...document.querySelectorAll('main [aria-expanded], main section[aria-label], main .pp-cell')].find(e=>((e.getAttribute('aria-label')||e.innerText||'').split('\n')[0]).toLowerCase().includes(want));if(el)el.scrollIntoView({block:'start',behavior:'smooth'});},600);}
function ppSearch(q){q=q.trim().toLowerCase();if(q.length<2)return [];const out=[];
  PP_SEARCH_BLOCKS.forEach(([tab,list])=>list.filter(t=>!(window.PP_CLOUD&&(t==='Trade ticket'||t==='Offer a ticket'))).forEach(t=>{if(t.toLowerCase().includes(q))out.push({kind:'Block',label:t,sub:PP_TAB_MAP[tab].label,tab,title:t});}));
  ((window.PP&&PP.rules)||[]).forEach(r=>{const s=(r[0]+' '+r[1]).toLowerCase();if(s.includes(q))out.push({kind:'Rule',label:r[0]+' · '+r[1],sub:'Process',tab:'process',title:'Rules as enforced'});});
  ((window.PP&&PP.journalTrades)||[]).filter(t=>[t.date,t.side,t.sym,t.mistake,t.pb].join(' ').toLowerCase().includes(q)).slice(0,8).forEach(t=>out.push({kind:'Trade',label:t.date+' '+t.time+' · '+t.side+' '+t.qty+' '+t.sym+' · '+(t.pnl<0?'−$':'+$')+Math.abs(t.pnl),sub:t.mistake!=='—'?t.mistake:'Money',tab:'money',title:'Every trade'}));
  return out.slice(0,14);}
function PPSearch({setTab}){const [q,setQ]=React.useState('');const [open,setOpen]=React.useState(false);const inp=React.useRef(null);const [pos,setPos]=React.useState(null);
  React.useEffect(()=>{const k=e=>{if((e.ctrlKey||e.metaKey)&&String(e.key).toLowerCase()==='k'){e.preventDefault();inp.current&&inp.current.focus();}};document.addEventListener('keydown',k);return()=>document.removeEventListener('keydown',k);},[]);
  const show=()=>{if(inp.current){const r=inp.current.getBoundingClientRect();setPos({top:r.bottom+6,left:Math.min(r.left,innerWidth-380)});}setOpen(true);};
  const res=ppSearch(q);const go=r=>{ppSearchOpen(setTab,r.tab,r.title);setOpen(false);setQ('');inp.current&&inp.current.blur();};
  return <div data-tour="search" style={{position:'relative',flex:'none'}}>
    <input ref={inp} value={q} onChange={e=>{setQ(e.target.value);show();}} onFocus={show} onBlur={()=>setTimeout(()=>setOpen(false),200)} onKeyDown={e=>{if(e.key==='Escape'){setOpen(false);e.currentTarget.blur();}if(e.key==='Enter'&&res[0])go(res[0]);}}
      placeholder="⌕ Search" title="Search blocks, rules and trades · Ctrl+K" aria-label="Search blocks, rules and trades" style={{width:104,height:28,boxSizing:'border-box',padding:'0 var(--sp-5)',border:'1px solid var(--border)',borderRadius:'var(--radius-btn)',background:'var(--surface)',color:'var(--text)',fontFamily:'inherit',fontSize:12}}/>
    {open&&pos&&q.trim().length>=2&&ReactDOM.createPortal(<div role="listbox" aria-label="Search results" style={{position:'fixed',top:pos.top,left:pos.left,zIndex:200,width:360,maxHeight:'60vh',overflow:'auto',background:'var(--surface)',border:'1px solid var(--border2)',borderRadius:'var(--radius-card)',boxShadow:'var(--shadow-3)',padding:'var(--sp-3)',fontFamily:'var(--font-ui)',color:'var(--text)'}}>
      {!res.length&&<div style={{...v2.k,padding:'var(--sp-5)'}}>Nothing found for "{q.trim()}".</div>}
      {res.map((r,i)=><div key={i} role="option" aria-selected={i===0} style={{display:'flex',alignItems:'center',gap:'var(--sp-4)',padding:'var(--sp-4) var(--sp-5)',borderRadius:'var(--radius-tile)'}}>
        <span style={{...v2.k,fontSize:'var(--fs-micro)',fontWeight:700,letterSpacing:'.06em',textTransform:'uppercase',width:42,flex:'none'}}>{r.kind}</span>
        <span style={{flex:1,minWidth:0}}><span style={{display:'block',fontSize:13,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{r.label}</span><span style={{...v2.k,fontSize:'var(--fs-micro)'}}>{r.sub}</span></span>
        <button onMouseDown={e=>e.preventDefault()} onClick={()=>go(r)} style={{...v2.chip,height:26}}>Open</button></div>)}
      <div style={{...v2.k,fontSize:'var(--fs-micro)',padding:'var(--sp-3) var(--sp-5)'}}>Enter opens the first result · Esc closes</div></div>,document.body)}
  </div>;}
Object.assign(window,{PPClockMenu,PPSearch,ppSearch,ppPrefs,ppSetPref,PP_TZS});

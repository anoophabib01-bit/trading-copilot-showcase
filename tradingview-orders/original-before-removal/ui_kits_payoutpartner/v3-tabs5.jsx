// ── The five tabs (2026-11-04, V3 By Question) ───────────────────────────────
// Money · Process · Market · Setup · Accounts. Every block is a live block moved
// from the old seven tabs; nothing here computes a new number. Each tab answers
// its own question in the tab bar, opens with a verdict card, and the tab the
// trader needs right now carries NOW (before NY: Process, in a trade: Market,
// on a break or done: Money), with that moment's cards first. NOW only points;
// it never switches the tab. Design-system tokens only.
const PP_TAB_MAP={
  money:{label:'Money',q:'making it?'},
  process:{label:'Process',q:'following rules?'},
  market:{label:'Market',q:'price now'},
  setup:{label:'Setup',q:'settings'},
  accounts:{label:'Accounts',q:'cost and family'},
};
// Old tab names still land: links, the Status Rail, chat chips and saved URLs use them.
const PP_TAB_ALIAS={overview:'money',journal:'money',today:'market',checklist:'process',review:'process',rules:'setup'};
// The old tabs each block came from, so a section keeps the hide key it had before the move.
const PP_TAB_SCOPES={money:['overview','journal','today'],process:['checklist','review','rules','today'],market:['today'],setup:['rules','today'],accounts:['accounts']};
const PP_PHASE_TAB={before:'process',during:'market',after:'money'};
function ppTabOf(t){return PP_TAB_MAP[t]?t:(PP_TAB_ALIAS[t]||t);}

// ── The answers ──
const PP_MISS_LABEL={size:'Size over cap',stop:'No stop',addedToLoser:'Added to a loser',dayStop:'Past day stop',perTradeStop:'Past per-trade stop',window:'Out of window',tradesDay:'Over trades a day',tradesSession:'Over session limit',break:'Short break',hold:'Held too long'};
const ppLeft=s=>s>=3600?Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m':Math.max(1,Math.ceil(s/60))+'m';
const ppMmss=s=>Math.floor(s/60)+':'+String(Math.max(0,s)%60).padStart(2,'0');
// {short, tone, line, sub}: short goes in the tab bar, line and sub in the verdict card. tone: green, amber, red or dim.
function ppTabAnswer(id,now){
  if(!window.PP_LIVE)return null;
  if(id==='money'){const c=PP.clock;if(!c)return {short:'—',tone:'dim',line:'Not enough data yet.',sub:'The payout estimate fills in after your first logged sessions.'};
    const Y=c.you;return {short:ppClockDays(Y),tone:Y.days==null?'red':'green',
      line:Y.days===0?'Yes: target reached.':Y.days==null?'Not at this pace: your record doesn’t reach payout yet.':'Yes, at this pace: about '+Y.days+' trading days to payout.',
      sub:'Rules-you, same trades without rule breaks: '+ppClockDays(c.rules)+'.'+(c.goal?' '+c.goal+'.':'')};}
  if(id==='process'){const list=window.PP_RECEIPTS||[];
    if(!list.length){const done=!!window.PP_CK_DONE,n=window.PP_CK_N||0;return {short:done?'checklist done':'checklist '+n+'/12',tone:done?'green':'amber',
      line:done?'Ready: checklist done, no trades yet today.':'Not yet: today’s checklist is '+n+' of 12.',sub:'Today’s gate is below. A reminder, not a lock.'};}
    const miss={};list.forEach(r=>(r.checks||[]).forEach(c=>{if(c.ok===false)miss[c.id]=(miss[c.id]||0)+1;}));
    const n=Object.values(miss).reduce((a,b)=>a+b,0),t=list.length,g=window.PPScorecardFacts?window.PPScorecardFacts.dayGrades(list):'';
    return {short:g+(n?' · '+n+' missed':' · all kept'),tone:n?(n>=3?'red':'amber'):'green',
      line:n?'Not fully: '+n+' rule'+(n===1?'':'s')+' missed in '+t+' trade'+(t===1?'':'s')+'.':'Yes: every rule kept in '+t+' trade'+(t===1?'':'s')+'.',
      sub:n?Object.entries(miss).sort((a,b)=>b[1]-a[1]).map(([k,v])=>(PP_MISS_LABEL[k]||k)+' ×'+v).join(' · '):'Grades today: '+g};}
  if(id==='market'){const it=window.PP_IN_TRADE;
    if(it){const p=it.openPnl,sd=String(it.side||'').charAt(0).toUpperCase()+String(it.side||'').slice(1).toLowerCase(),root=String(it.symbol||'').replace(/^.*:/,'').replace(/[A-Z]\d{1,2}!?$|1!$/,'');
      return {short:sd+' '+(it.size||'')+(p!=null?' '+fmtS(Math.round(p)):''),tone:p==null?'dim':p<0?'red':'green',line:'In a trade: '+sd+' '+(it.size||'')+' '+root+(p!=null?' · '+fmtS(Math.round(p)):'')+'.',sub:'The Trade Cockpit in the strip has the stop, target and hold timer.'};}
    const brk=ppCooldownLeft(now);if(brk>0)return {short:'break '+ppMmss(brk),tone:'amber',line:'On a break: '+ppMmss(brk)+' before your next entry.',sub:'Your rule is a break after each exit. A reminder, not a lock.'};
    const w=ppSessionWindow(now);if(w)return {short:w.name+' · '+ppLeft(w.left)+' left',tone:'green',line:w.name+' session open: '+ppLeft(w.left)+' left.',sub:'Levels, the brief and your trades are below.'};
    const nx=ppNextSession(now);return {short:nx?'next '+nx:'no session',tone:'dim',line:nx?'No session now. Next: '+nx+' IST.':'No session windows set.',sub:'Read the brief and mark your levels before it opens.'};}
  if(id==='setup'){const R=PP.activeRules,F=ppRulesFit();
    if(!R)return {short:'no firm rules',tone:'red',line:'No firm rules chosen.',sub:'Warnings use the defaults until you pick your firm’s rules below.'};
    if(F&&!F.ok)return {short:'rules mismatch',tone:'red',line:'Account and firm rules don’t match.',sub:F.A.name+' is set to '+R.product+' rules. Warnings may be wrong until fixed.'};
    return {short:'rules match',tone:'green',line:'Set: '+R.firm+' · '+R.product+'.',sub:'Your limits, ladder and switches are below.'};}
  if(id==='accounts'){const r=recovery();if(!r.fees)return {short:'—',tone:'dim',line:'No fees logged yet.',sub:'Add an eval fee to start recovery.'};
    return {short:'recovery '+r.pct+'%',tone:r.pct>=100?'green':'dim',line:r.pct>=100?'Fees repaid: $'+r.pay.toLocaleString('en-US')+' back.':'Recovery '+r.pct+'%: $'+r.pay.toLocaleString('en-US')+' back of $'+r.fees.toLocaleString('en-US')+' spent.',sub:'Payouts received ÷ fees spent, across every account.'};}
  return null;
}
const ppToneC=t=>t==='green'?'var(--green)':t==='amber'?'var(--amber)':t==='red'?'var(--red)':'var(--text-dim)';
function usePPTick(ms){const [,t]=React.useState(0);React.useEffect(()=>{const i=setInterval(()=>t(x=>x+1),ms);const f=()=>t(x=>x+1);window.addEventListener('pp-receipt',f);return()=>{clearInterval(i);window.removeEventListener('pp-receipt',f);};},[ms]);}
const ppNowChip={fontSize:'var(--fs-micro)',fontWeight:700,letterSpacing:'.06em',color:'var(--accent-active-text, #fff)',background:'var(--accent)',borderRadius:999,padding:'1px 4px'};

// The tab bar label: the tab name, NOW when it's the tab for this moment, and the live answer.
function PPTabLabel({id}){usePPTick(1000);const ph=usePPPhase();const M=PP_TAB_MAP[id];const a=ppTabAnswer(id,Date.now());const now=PP_PHASE_TAB[ph]===id;
  return <span style={{display:'flex',flexDirection:'column',alignItems:'flex-start',lineHeight:1.25}}>
    <span style={{display:'flex',alignItems:'center',gap:'var(--sp-3)'}}>{M.label}{now&&<span style={ppNowChip}>NOW</span>}</span>
    <span style={{...v2.mono,fontSize:'var(--fs-micro)',fontWeight:500,color:a?ppToneC(a.tone):'var(--text-dim)',maxWidth:170,overflow:'hidden',textOverflow:'ellipsis'}}>{a?'● '+a.short:M.q}</span></span>;}
const PP_TABS5=Object.keys(PP_TAB_MAP).map(k=>({value:k,label:<PPTabLabel id={k}/>,hint:PP_TAB_MAP[k].label+' · '+PP_TAB_MAP[k].q}));
// The process answer needs today's receipts before its tab is ever opened.
function PPReceiptsLoader(){usePPReceipts();return null;}

// ── Grid and cards ──
const PP_GRID_CSS='@media (max-width:1100px){.pp-cell{grid-column:1/-1!important;grid-row:auto!important}}.pp-clip>[data-desk-item]:last-child,.pp-clip>div:last-child{border-bottom:none}';
function PPGrid({children}){return <div style={{display:'grid',gridTemplateColumns:'repeat(12,minmax(0,1fr))',gridAutoFlow:'dense',gap:'var(--sp-6)',alignItems:'start',padding:'var(--sp-8) 0 var(--sp-8)'}}><style>{PP_GRID_CSS}</style>{children}</div>;}
// span = columns of 12. bare = the block draws its own card. pin = this moment's card: first, with the 3px accent edge.
// A card taller than PP_CLIP shows its top with Show all (2026-11-04: less scrolling). NOW cards and full ones never clip.
const PP_CLIP=400;
function PPCell({span=12,rows,bare,pin,full,tour,children}){
  const ref=React.useRef(null);const [empty,setEmpty]=React.useState(false);const [tall,setTall]=React.useState(false);const [open,setOpen]=React.useState(false);
  React.useLayoutEffect(()=>{const e=!!ref.current&&ref.current.childElementCount===0&&!ref.current.textContent;if(e!==empty)setEmpty(e);});
  React.useEffect(()=>{if(full||!ref.current||typeof ResizeObserver==='undefined')return;const el=ref.current;const ro=new ResizeObserver(()=>setTall(el.scrollHeight>PP_CLIP+40));ro.observe(el);return()=>ro.disconnect();},[full]);
  const clip=tall&&!pin&&!full&&!open;
  const st={gridColumn:'span '+span,gridRow:rows?'span '+rows:undefined,alignSelf:rows?'stretch':undefined,order:pin?-1:undefined,minWidth:0,display:empty?'none':'block'};
  const body=<div ref={ref} className="pp-clip" style={clip?{maxHeight:PP_CLIP,overflow:'hidden',WebkitMaskImage:'linear-gradient(#000 82%,transparent)',maskImage:'linear-gradient(#000 82%,transparent)'}:undefined}>{children}</div>;
  const more=tall&&!pin&&!full&&<button onClick={()=>setOpen(o=>!o)} aria-expanded={open} style={{...v2.chip,height:28,margin:'var(--sp-3) 0 var(--sp-5)'}}>{open?'Show less ↑':'Show all ↓'}</button>;
  if(bare)return <div className="pp-cell" data-tour={tour} style={{...st,...(pin?{borderLeft:'3px solid var(--accent)',paddingLeft:'var(--sp-4)'}:null)}}>{body}{more}</div>;
  return <div className="pp-cell" data-tour={tour} style={{...st,background:'var(--surface)',border:'1px solid var(--border)',borderLeft:pin?'3px solid var(--accent)':'1px solid var(--border)',borderRadius:'var(--radius-card)',padding:'0 var(--sp-7)'}}>{body}{more}</div>;}
// A column of cards that stack with no gaps between them; pin brings the column first.
function PPCol({span=6,pin,children}){return <div className="pp-cell" style={{gridColumn:'span '+span,order:pin?-1:undefined,display:'flex',flexDirection:'column',gap:'var(--sp-6)',minWidth:0}}>{children}</div>;}
// The verdict: the tab's answer in one sentence. The cards below are the evidence.
function PPVerdict({id}){usePPTick(1000);const a=ppTabAnswer(id,Date.now());const M=PP_TAB_MAP[id];if(!a)return null;const c=ppToneC(a.tone);
  return <div className="pp-cell" role="status" aria-label={M.label+' verdict'} style={{gridColumn:'1/-1',order:-2,display:'flex',alignItems:'center',gap:'var(--sp-7)',background:'var(--surface)',border:'1px solid var(--border)',borderLeft:'3px solid '+c,borderRadius:'var(--radius-card)',padding:'var(--pad-card)'}}>
    <div style={{flex:1,minWidth:0}}>
      <div style={{fontSize:'var(--fs-micro)',fontWeight:700,letterSpacing:'.08em',textTransform:'uppercase',color:'var(--text-dim)'}}>{M.label} · {M.q}</div>
      <div style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',fontSize:17,margin:'2px 0'}}>{a.line}</div>
      <div style={v2.k}>{a.sub}</div></div>
    <div style={{...v2.mono,fontSize:'var(--fs-kpi)',fontWeight:600,color:c,whiteSpace:'nowrap'}}>{a.short}</div></div>;}
const ppScoped=(tab,el)=><PPDeskScope tab={tab}>{el}</PPDeskScope>;
function ppPin(tab){return PP_PHASE_TAB[usePPPhase()]===tab;}

// ── MONEY: making it? ──
function PPMoneyTab({notify,acct}){const L=!!window.PP_LIVE;const pin=ppPin('money');
  return <PPGrid>
    <PPVerdict id="money"/>
    {L&&window.PPLastSession&&<PPCell full><PPLastSession/></PPCell>}
    {L&&<PPCell bare full>{ppScoped('overview',<PPPayoutClock/>)}</PPCell>}
    {L&&<PPCell bare pin={pin} tour="receipts">{ppScoped('overview',<DeskItem id="scorecards" title="Today's trades"><PPScorecards notify={notify}/></DeskItem>)}</PPCell>}
    <PPCell full>{ppScoped('journal',<DeskItem id="performance-views" title="Calendar and equity"><Journal2 notify={notify} acct={acct} part="perf"/></DeskItem>)}</PPCell>
    <PPCell>{ppScoped('today',<PPPerformance/>)}</PPCell>
    <PPCell tour="journal" full>{ppScoped('journal',<DeskItem id="journal" title="Journal"><div style={{padding:'var(--sp-4) 0'}}><Journal2 notify={notify} acct={acct} part="main"/></div></DeskItem>)}</PPCell>
  </PPGrid>;}

// ── PROCESS: following rules? ── A Month / Week switch picks which review cards show.
function PPProcessTab({notify,today}){const L=!!window.PP_LIVE;const [view,setView]=React.useState('month');const pin=ppPin('process');const M=view==='month',W=PP.week;
  return <PPGrid>
    <PPVerdict id="process"/>
    {L&&<PPCell span={8} bare>{ppScoped('review',<DeskItem id="summary" title="Summary"><PPSummary/></DeskItem>)}</PPCell>}
    <PPCell span={L?4:12}><div style={{padding:'var(--sp-6) 0',display:'flex',flexDirection:'column',gap:'var(--sp-4)'}}><span style={{fontSize:'var(--fs-micro)',fontWeight:700,letterSpacing:'.08em',textTransform:'uppercase',color:'var(--text-dim)'}}>Review view</span><VSeg options={[{value:'month',label:'Month'},{value:'week',label:'Week'}]} value={view} onChange={setView}/><span style={v2.k}>{M?'Survival, red days, Rules-you and insights.':'Verdict, KPIs, days, money × process, losses and commitment.'}</span></div></PPCell>
    {!M&&<div className="pp-cell" style={{gridColumn:'1/-1',padding:'var(--sp-5) var(--sp-6)',borderLeft:'3px solid var(--amber)',background:'var(--amber-dim)',fontSize:13.5,fontWeight:600}}>{W.verdict}</div>}
    {!M&&<PPCell>{ppScoped('review',<PPReviewWeekKPIs/>)}</PPCell>}
    {!M&&<PPCell>{ppScoped('review',<PPReviewDayByDay/>)}</PPCell>}
    <PPCol span={5} pin={pin}>
      <PPCell span={5} pin={pin} tour="checklist">{L?<div style={{padding:'var(--sp-4) 0'}}>{ppScoped('checklist',<PPPreflight notify={notify}/>)}</div>:ppScoped('checklist',<Checklist2 notify={notify}/>)}</PPCell>
      {L&&M&&<PPCell span={5}>{ppScoped('review',<PPRedDays/>)}</PPCell>}
      {L&&<PPCell span={4}>{ppScoped('review',<PPScorecard/>)}</PPCell>}
      {M&&<PPCell span={8}>{ppScoped('review',<PPReviewInsights/>)}</PPCell>}
    </PPCol>
    <PPCol span={7} pin={pin}>
      <PPCell span={7} pin={pin}>{ppScoped('rules',<>{L&&<DeskItem id="today-sheet" title="Today against your rules"><PPRuleSheet today={today}/></DeskItem>}<PPRulesEnforced/></>)}</PPCell>
      {L&&M&&<PPCell span={7}>{ppScoped('review',<PPShadowLedger/>)}</PPCell>}
      {!M&&<PPCell span={7}>{ppScoped('review',<PPReviewQuadrants/>)}</PPCell>}
      <PPCell span={7}>{ppScoped('rules',<>{L&&<PPLessons notify={notify}/>}<PPRulesAlignment notify={notify}/></>)}</PPCell>
      {L&&M&&<PPCell span={7}>{ppScoped('review',<PPSurvival/>)}</PPCell>}
    </PPCol>
    {!M&&<PPCell>{ppScoped('review',<PPReviewLossParts/>)}</PPCell>}
    {!M&&<PPCell>{ppScoped('review',<PPReviewCommit/>)}</PPCell>}
    {L&&<PPCell span={12}>{ppScoped('review',<PPWeekTools notify={notify}/>)}</PPCell>}
    <PPCell><div style={{fontSize:'var(--fs-micro)',fontWeight:700,letterSpacing:'.08em',textTransform:'uppercase',color:'var(--text-dim)',padding:'var(--sp-6) 0 0'}}>Dig deeper · each loads when you open it</div>
      {ppScoped('review',<>{L&&<><PPForensicsDepth/><PPPatternMemory/><PPPastReviews/></>}<OddsCalibration/><PPReviewForensics/></>)}{L&&ppScoped('today',<PPSessions/>)}</PPCell>
  </PPGrid>;}

// ── MARKET: price now ── The Armed setup banner stays on top, exactly as it was on Today.
function PPMarketTab({notify}){const L=!!window.PP_LIVE;const H=L?ppLiveHead():null;const pin=ppPin('market');
  return <PPGrid>
    {L&&<div className="pp-cell" style={{gridColumn:'1/-1',order:-3}}><PPArmedSetup notify={notify}/></div>}
    <PPVerdict id="market"/>
    <PPCell tour="today"><div style={{display:'flex',alignItems:'center',gap:'var(--sp-6)',padding:'var(--sp-6) 0'}}><div style={{flex:1,minWidth:0}}><div style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:16}}>{L?H.date:'Friday 24/10/2026'}</div><div style={v2.k}>{L?H.sub:'NY session open · 19:00–21:00 IST'}</div></div>
      <button onClick={()=>{if(window.PP_LIVE&&window.PPLiveChatSend){window.PPLiveChatSend(window.PP_CLOUD?'Full analysis: read 4H, 1H and 15M structure — the bias and key levels.':'Full analysis: read 4H, 1H and 15M structure — give me the setup, bias and key levels.');}else notify('🔒 Full analysis not wired.');}} style={v2.chip}>◎ Full analysis</button></div></PPCell>
    <PPCol span={7}>
      <PPCell span={7}>{ppScoped('today',<>{L&&<PPMarketBrief notify={notify}/>}{L&&<DeskItem id="side-band" title="Which side"><PPSideBand/></DeskItem>}{L&&<PPGoldBrief/>}</>)}</PPCell>
      <PPCell span={7}>{ppScoped('today',<>{L&&<PPLastExit/>}<PPTodayTrades notify={notify}/></>)}</PPCell>
      <PPCell span={6}>{ppScoped('today',<>{L&&<PPSignals/>}<PPTodayMonitors notify={notify}/></>)}</PPCell>
    </PPCol>
    <PPCol span={5} pin={pin}>
      <PPCell span={5} pin={pin}>{ppScoped('today',<PPFrameworkNow/>)}</PPCell>
      {L&&<PPCell span={5} bare pin={pin}>{ppScoped('today',<DeskItem id="levels" title="Levels"><PPLevelsLadder/></DeskItem>)}</PPCell>}
      <PPCell span={5}>{ppScoped('today',<>{L&&<Fold title="Before this trade" sub="Setup checks, then the ticket"><PPBeforeTrade notify={notify}/></Fold>}<PPTodayTicket/>{L&&<PPOfferTicket notify={notify}/>}</>)}</PPCell>
      <PPCell span={6}>{ppScoped('today',<>{L&&<PPDailyNote notify={notify}/>}{L&&<PPCoachNote notify={notify}/>}</>)}</PPCell>
    </PPCol>
  </PPGrid>;}

// ── SETUP: settings ──
function PPSetupTab({notify}){const L=!!window.PP_LIVE;
  return <PPGrid>
    <PPVerdict id="setup"/>
    {L&&<PPCell bare tour="rules">{ppScoped('rules',<DeskItem id="firm-rules" title="Firm rules"><PPActiveRules notify={notify}/></DeskItem>)}</PPCell>}
    {L&&window.PPRulebookLive&&<PPCell>{ppScoped('rules',<DeskItem id="rulebook" title="Your Rulebook"><PPRulebookLive notify={notify}/></DeskItem>)}</PPCell>}
    {L&&!window.PP_CLOUD&&<PPCell span={4}>{ppScoped('rules',<PPHardStop notify={notify}/>)}</PPCell>}
    {L&&<PPCell span={8}>{ppScoped('rules',<PPLadder notify={notify}/>)}</PPCell>}
    <PPCell span={6}>{ppScoped('today',<>{L&&<PPTradingMode notify={notify}/>}<PPTodayPlaybooks notify={notify}/></>)}</PPCell>
    <PPCell span={6}>{ppScoped('rules',<><PPRulesBasics/><PPFirmDirectory/>{L&&<PPRulebookDocs/>}</>)}</PPCell>
  </PPGrid>;}

// ── ACCOUNTS: cost and family ── The live Accounts design, unchanged, inside the desk.
function PPAccountsTab({state,notify}){
  return <PPGrid>
    <PPVerdict id="accounts"/>
    <PPCell bare full>{ppScoped('accounts',<Accounts2 state={state} notify={notify}/>)}</PPCell>
  </PPGrid>;}

Object.assign(window,{PP_TAB_MAP,PP_TAB_ALIAS,PP_TAB_SCOPES,PP_PHASE_TAB,PP_TABS5,ppTabOf,ppTabAnswer,PPTabLabel,PPReceiptsLoader,PPGrid,PPCell,PPCol,PPVerdict,PPMoneyTab,PPProcessTab,PPMarketTab,PPSetupTab,PPAccountsTab});

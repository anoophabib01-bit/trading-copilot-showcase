// Guided tour: spotlight + Next. Each step names where a function lives so nothing is hidden.
const TOUR=[
  {sel:'tabs',tab:'money',t:'Five tabs, one question each',b:'Money: are you making it? Process: are you following your rules? Market: what is price doing now? Setup: your firm’s rules and your settings. Accounts: costs, payouts and your account family. NOW marks the tab you need at this moment. The logo on the left always takes you back to the chat.'},
  {sel:'left',tab:'money',t:'Left panel: account health',b:'Cushion to floor is the one number to protect: how far your balance sits above the firm’s drawdown line. Below it: Since your last exit, today’s trades, then two rows that unfold in place: Account (balances, breach and payout status) and No-trade windows for the week.'},
  {sel:'level-watch',tab:'money',t:'Status rail: what to do now',b:'One line, one state: CHECK, READY, AT LEVEL, IN TRADE, BREAK or DONE, with the next right action beside it and the nearest key levels on the right. Click the coloured state to act on it.'},
  {sel:'guards',tab:'money',t:'Guards and Feed',b:'Each Guards dot is one protection: size, per-trade stop and the daily loss line. Green means armed; red pulsing means the desk cannot see your account and cannot protect you. Feed, next to it, shows the '+window.SizeWords.platformName()+' add-on and the data behind the desk. When it drops, warnings pause and a bar at the top says so. Re-run the self-test from the Feed menu.'},
  {sel:'account',tab:'money',t:'Your account',b:'Practice, evaluation or funded, with its size. Click to switch accounts or add one. Every rule, number and warning on the desk follows the account you pick here.'},
  {sel:'checklist',tab:'process',t:'Process: your rules against today',b:'Start each day here. Today’s checklist, your rules measured against today’s trades, what each rule break cost you, red days, survival math and the week or month review.'},
  {sel:'today',tab:'market',t:'Market: price now',b:'The session and its brief, which side the framework favours, the key levels, your trades and last exit, and a ticket sized from your stop. Signals, monitors and notes live below.'},
  {sel:'rules',tab:'setup',t:'Setup: your firm’s rules',b:'The drawdown, daily loss and size limits of your firm, the Rulebook, the funded hard stop, the size ladder, your trading mode and playbook switches. Set this once and the desk enforces it.'},
  {sel:'accounts',tab:'accounts',t:'Accounts, and where to find help',b:'Recovery, your family of accounts, costs and payouts, and your lifetime record. Search (Ctrl+K) jumps to any block on any tab, the bell lists your alerts, and More holds Full screen and Settings. Press ? Tour in the top bar to see this tour again.'}
];
function Tour({step,setStep,setTab,onClose}){
  const s=TOUR[step];const [r,setR]=React.useState(null);
  React.useEffect(()=>{setTab(s.tab);const f=()=>{const el=document.querySelector('[data-tour="'+s.sel+'"]');setR(el?el.getBoundingClientRect():null);};const t=setTimeout(f,60);addEventListener('resize',f);return()=>{clearTimeout(t);removeEventListener('resize',f);};},[step]);
  const pad=6,W=innerWidth,H=innerHeight;
  const box=r?{x:r.left-pad,y:r.top-pad,w:r.width+pad*2,h:Math.min(r.height+pad*2,H-r.top+pad-8)}:null;
  const cardW=340;let cx=box?Math.min(Math.max(12,box.x),W-cardW-12):W/2-cardW/2,cy=box?(box.y+box.h+12+190<H?box.y+box.h+12:Math.max(12,box.y-200)):H/2-90;
  if(box&&box.h>H*0.6){cx=Math.min(box.x+box.w+12,W-cardW-12);cy=Math.max(12,Math.min(box.y+20,H-220));if(box.x+box.w+cardW+24>W)cx=Math.max(12,box.x+box.w-cardW-16);}
  return <div style={{position:'absolute',inset:0,zIndex:90}}>
    <svg width={W} height={H} style={{position:'absolute',inset:0}}><defs><mask id="tm"><rect width={W} height={H} fill="#fff"/>{box&&<rect x={box.x} y={box.y} width={box.w} height={box.h} rx="8" fill="#000"/>}</mask></defs><rect width={W} height={H} fill="rgba(0,0,0,.55)" mask="url(#tm)"/>{box&&<rect x={box.x} y={box.y} width={box.w} height={box.h} rx="8" fill="none" stroke="var(--accent)" strokeWidth="2"/>}</svg>
    <div role="dialog" aria-label="Tour" style={{position:'absolute',left:cx,top:cy,width:cardW,background:'var(--surface)',border:'1px solid var(--border2)',borderRadius:'var(--radius-card)',boxShadow:'var(--shadow-3)',padding:'16px 16px'}}>
      <div style={{...v2.k,fontSize:10.5,letterSpacing:'.08em',textTransform:'uppercase'}}>Step {step+1} of {TOUR.length}</div>
      <div style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:16,margin:'4px 0 4px'}}>{s.t}</div>
      <div style={{fontSize:12.5,lineHeight:1.55,color:'var(--text-mid)'}}>{s.b}</div>
      <div style={{display:'flex',gap:8,marginTop:12,alignItems:'center'}}><button onClick={onClose} style={v2.link}>Skip</button><span style={{flex:1}}></span>{step>0&&<button onClick={()=>setStep(step-1)} style={v2.chip}>Back</button>}<button onClick={()=>step<TOUR.length-1?setStep(step+1):onClose()} style={{...v2.chip,background:'var(--accent)',color:'var(--accent-active-text)',border:'none',fontWeight:600}}>{step<TOUR.length-1?'Next →':'Done'}</button></div>
    </div></div>;}
Object.assign(window,{Tour,TOUR});
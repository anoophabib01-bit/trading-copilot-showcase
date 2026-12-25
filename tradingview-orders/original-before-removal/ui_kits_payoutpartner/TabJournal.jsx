function Radar({vals}){const keys=Object.keys(vals),n=keys.length,R=70,c=90;
  const pt=(i,r)=>{const a=-Math.PI/2+i*2*Math.PI/n;return [c+Math.cos(a)*r,c+Math.sin(a)*r];};
  return <svg width="180" height="180" viewBox="0 0 180 180">{[.33,.66,1].map(k=><polygon key={k} points={keys.map((_,i)=>pt(i,R*k).join(',')).join(' ')} fill="none" stroke="var(--border)"/>)}
  <polygon points={keys.map((k,i)=>pt(i,R*vals[k]/100).join(',')).join(' ')} fill="color-mix(in srgb,var(--accent) 22%,transparent)" stroke="var(--accent)" strokeWidth="1.5"/>
  {keys.map((k,i)=>{const [x,y]=pt(i,R+12);return <text key={k} x={x} y={y} fontSize="10" textAnchor="middle" dominantBaseline="middle" fill="var(--text-mid)" fontFamily="var(--font-ui)">{k}</text>;})}</svg>;}
function Equity({days}){let s=0;const pts=days.map(d=>s+=d.pnl);const mx=Math.max(...pts,0),mn=Math.min(...pts,0),W=560,Hh=110;
  const xy=pts.map((v,i)=>[i/(pts.length-1)*W,6+(mx-v)/(mx-mn||1)*(Hh-12)]);
  return <svg viewBox={'0 0 '+W+' '+Hh} style={{width:'100%',height:Hh,display:'block'}} preserveAspectRatio="none"><line x1="0" x2={W} y1={6+mx/(mx-mn)*(Hh-12)} y2={6+mx/(mx-mn)*(Hh-12)} stroke="var(--border2)" strokeDasharray="3 4"/><polyline points={xy.map(p=>p.join(',')).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke"/></svg>;}
// compact: the small calendar beside the Journal stats (2026-11-04).
// sel/onPick (2026-11-05): the day picked here is the day shown on Race to payout.
function Calendar({days,compact,sel,onPick}){
  const live=window.PP_LIVE&&days.length&&days[0].iso;
  const months=live?[...new Set(days.map(d=>d.iso.slice(0,7)))].sort():[];
  const [ym,setYm]=React.useState(live?months[months.length-1]:null);
  const shown=live?days.filter(d=>d.iso.slice(0,7)===ym):days;
  const map={};shown.forEach(d=>{map[+d.d.split('/')[0]]=d;});
  const lead=live?((new Date(ym+'-01T12:00:00Z').getUTCDay()+6)%7):3, dim=live?new Date(Date.UTC(+ym.slice(0,4),+ym.slice(5,7),0)).getUTCDate():31;
  const cells=[];for(let i=0;i<lead;i++)cells.push(null);for(let i=1;i<=dim;i++)cells.push(i);while(cells.length%7)cells.push(null);
  const mi=months.indexOf(ym);const nb={background:'none',border:'1px solid var(--border)',borderRadius:'var(--radius-btn)',color:'var(--text)',cursor:'pointer',padding:'2px 8px'};
  const nav=live?<div style={{display:'flex',alignItems:'center',gap:8,marginBottom:8,fontSize:12.5}}><button disabled={mi<=0} onClick={()=>setYm(months[mi-1])} style={nb}>‹</button><b>{new Date(ym+'-01T12:00:00Z').toLocaleString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'})}</b><button disabled={mi>=months.length-1} onClick={()=>setYm(months[mi+1])} style={nb}>›</button><span style={{color:'var(--text-dim)'}}>{shown.length} sessions</span></div>:null;
  const weeks=[];for(let i=0;i<cells.length;i+=7)weeks.push(cells.slice(i,i+7));
  return <><>{nav}</><div style={{display:'grid',gridTemplateColumns:'repeat(7,1fr) '+(compact?'54px':'64px'),gap:compact?3:4,maxWidth:compact?560:undefined}}>
    {['Mo','Tu','We','Th','Fr','Sa','Su','Week'].map(h=><div key={h} style={{fontSize:9.5,fontWeight:700,letterSpacing:'.06em',textTransform:'uppercase',color:'var(--text-dim)',padding:'0 2px'}}>{h}</div>)}
    {weeks.map((w,wi)=>[...w.map((c,ci)=>{const d=c&&map[c];const on=!!(d&&sel&&d.iso===sel);return <div key={wi+'-'+ci} onClick={d&&onPick?()=>onPick(d.iso):undefined} aria-pressed={d&&onPick?on:undefined} style={{cursor:d&&onPick?'pointer':undefined,outline:on?'2px solid var(--accent)':undefined,outlineOffset:1,minHeight:compact?36:50,borderRadius:'var(--radius-tile)',padding:compact?'2px 4px':'4px 5px',border:'1px solid '+(d?(d.pnl>=0?'color-mix(in srgb,var(--green) 40%,transparent)':'color-mix(in srgb,var(--red) 40%,transparent)'):'var(--border)'),background:d?(d.pnl>=0?'var(--green-tint)':'var(--red-tint)'):'transparent',opacity:c?1:.3}}>
      <div style={{fontSize:9,color:'var(--text-dim)'}}>{c||''}</div>{d&&<><div style={{fontFamily:'var(--font-mono)',fontSize:11.5,fontWeight:700,color:d.pnl>=0?'var(--green)':'var(--red)'}}>{fmtS(d.pnl)}</div><div style={{fontSize:9,color:'var(--text-dim)'}}>{d.n}t</div></>}</div>;}),
      <div key={wi+'w'} style={{alignSelf:'center',fontFamily:'var(--font-mono)',fontSize:11,fontWeight:700,textAlign:'right',color:'var(--text-mid)'}}>{(()=>{const t=w.reduce((a,c)=>a+((c&&map[c])?map[c].pnl:0),0);return t?fmtS(t):'·';})()}</div>])}
  </div></>;}
function JournalEntry({d,open,onToggle}){
  const sel={background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:'var(--radius-tile)',color:'var(--text)',fontFamily:'inherit',fontSize:12,padding:'4px 8px',width:'100%'};
  const lbl={fontSize:9.5,fontWeight:700,letterSpacing:'.06em',textTransform:'uppercase',color:'var(--text-dim)',marginBottom:3};
  const f=maruForm(d);
  return <div style={{borderBottom:'1px solid var(--border)'}}>
    <button onClick={onToggle} style={{display:'flex',alignItems:'center',gap:8,width:'100%',padding:'8px 4px',background:'none',border:'none',color:'var(--text)',fontFamily:'inherit',cursor:'pointer',textAlign:'left'}}>
      <span style={{color:'var(--text-dim)',width:10}}>{open?'▾':'▸'}</span><Maru pnl={d.pnl} peak={d.peak} trough={d.trough} height={26} eyes={false}/>
      <span style={{fontSize:13,fontWeight:600,width:120}}>{d.dow} {d.d}</span><span style={{fontFamily:'var(--font-mono)',fontWeight:700,color:d.pnl>=0?'var(--green)':'var(--red)',width:70}}>{fmtS(d.pnl)}</span><FormTag form={f}/>
      <span style={{flex:1}}></span><span style={{fontSize:11,color:'var(--text-dim)'}}>note · 2 📷</span></button>
    {open&&<div style={{padding:'4px 4px 16px 24px',display:'grid',gap:12}}>
      <div style={{display:'flex',gap:16,flexWrap:'wrap',fontSize:12,color:'var(--text-mid)'}}>{[['Trades',d.n],['Winners',Math.ceil(d.n/2)],['Losers',Math.floor(d.n/2)],['Gross',fmtS(d.pnl+8*d.n)],['Comm.','−$'+8*d.n],['Win%',Math.round(Math.ceil(d.n/2)/d.n*100)+'%'],['Giveback',fmt(d.giveback)],['Max size',d.maxSize]].map(([k,v])=><span key={k}>{k} <b style={{fontFamily:'var(--font-mono)',color:'var(--text)'}}>{v}</b></span>)}</div>
      <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8}}>
        <label><div style={lbl}>State of mind</div><select style={sel} defaultValue={d.disc>80?'focused':'rushed'}>{['calm','focused','rushed','frustrated','revenge','fearful','overconfident'].map(o=><option key={o}>{o}</option>)}</select></label>
        <label><div style={lbl}>Followed plan</div><select style={sel} defaultValue={d.disc>80?'yes':'partly'}>{['yes','partly','no'].map(o=><option key={o}>{o}</option>)}</select></label>
        <label><div style={lbl}>Main mistake</div><select style={sel} defaultValue={d.over?'oversized':d.revenge?'revenge re-entry':'cut winner early'}>{['overtraded','revenge re-entry','oversized','moved stop','cut winner early','held loser','traded both sides','no pre-marked zone','traded outside session','chased entry'].map(o=><option key={o}>{o}</option>)}</select></label></div>
      <textarea placeholder="free notes …" rows="2" style={{...sel,resize:'vertical'}}></textarea>
      <label><div style={lbl}>Lesson</div><input placeholder="one line" style={sel}/></label>
    </div>}
  </div>;}
function JournalTab({state}){
  const {KpiTile,Card}=window.PayoutPartnerDS;
  const [open,setOpen]=React.useState(0);
  if(state==='empty') return <EmptyState title="No trades yet" body="Your calendar, stats and Marus start with the first logged session. Jessi will run your pre-session check when you’re ready."/>;
  const days=PP.days;const wins=days.filter(d=>d.pnl>0),loss=days.filter(d=>d.pnl<0);
  const net=days.reduce((a,d)=>a+d.pnl,0),gw=wins.reduce((a,d)=>a+d.pnl,0),gl=-loss.reduce((a,d)=>a+d.pnl,0);
  const rev=[...days].reverse();
  return <div style={{display:'flex',flexDirection:'column',gap:12}}>
    <div style={{display:'grid',gridTemplateColumns:'repeat(6,1fr)',gap:4}}><KpiTile label="Net P&L" value={fmtS(net)} tone={net>=0?'green':'red'}/><KpiTile label="Win rate" value={Math.round(wins.length/days.length*100)+'%'}/><KpiTile label="Profit factor" value={(gw/gl).toFixed(2)}/><KpiTile label="Avg W / L" value={'$'+Math.round(gw/wins.length)+' / $'+Math.round(gl/loss.length)}/><KpiTile label="Expectancy" value={fmtS(Math.round(net/days.length))}/><KpiTile label="Green days" value={wins.length+'/'+days.length}/></div>
    <div style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) 220px',gap:12}}>
      <Card title={<>P&L calendar <span style={{color:'var(--text)',letterSpacing:0,textTransform:'none',fontWeight:600}}>‹ Oct 2026 ›</span></>}><Calendar days={days}/></Card>
      <Card title="Discipline radar"><div style={{display:'grid',placeItems:'center'}}><Radar vals={{Rules:82,Risk:74,Edge:58,Process:79,Consistency:66}}/></div></Card></div>
    <Card title="Equity curve"><Equity days={days}/></Card>
    <Card title="This month as Marus"><div style={{display:'flex',alignItems:'flex-end',gap:4,overflowX:'auto',paddingBottom:4}}>{days.map((d,i)=><div key={i} title={d.d+' '+fmtS(d.pnl)} style={{textAlign:'center'}}><Maru pnl={d.pnl} peak={d.peak} trough={d.trough} height={70} eyes={false}/><div style={{fontSize:8.5,color:'var(--text-dim)',marginTop:2}}>{d.d.split('/')[0]}</div></div>)}</div></Card>
    <Card title="Daily journal">{rev.slice(0,6).map((d,i)=><JournalEntry key={d.d} d={d} open={open===i} onToggle={()=>setOpen(open===i?-1:i)}/>)}</Card>
  </div>;}
function EmptyState({title,body}){return <div style={{display:'grid',placeItems:'center',padding:'60px 20px',textAlign:'center',gap:8}}><Maru pnl={0} peak={0} trough={0} height={80} elder/><H size={18}>{title}</H><div style={{fontSize:13,color:'var(--text-mid)',maxWidth:'44ch',lineHeight:1.55}}>{body}</div></div>;}
function Loading(){return <div style={{display:'grid',gap:8}}>{[60,180,110,220].map((h,i)=><div key={i} style={{height:h,borderRadius:'var(--radius-card)',background:'var(--surface2)',border:'1px solid var(--border)',animation:'rf-pulse 1.4s ease-in-out infinite'}}></div>)}</div>;}
Object.assign(window,{JournalTab,EmptyState,Loading,Calendar,Equity,Radar,JournalEntry});
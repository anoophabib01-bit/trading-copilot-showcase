// ── Race to payout (2026-11-05) ──────────────────────────────────────────────
// The equity view on Money: the balance between the target (top) and the floor
// that trails the best close (bottom), the Rules-you path, one dot per day in its
// grade colour, and the day picked on the calendar or the curve. Numbers come from
// PPRaceMath over logged days and journal trades. Design-system tokens only.
const ppRaceMoney=n=>n==null?'—':(n<0?'−$':'$')+Math.abs(Math.round(n)).toLocaleString('en-US');
const ppRaceSigned=n=>n==null?'—':(n>0?'+':n<0?'−':'')+'$'+Math.abs(Math.round(n)).toLocaleString('en-US');
const ppRaceGradeC=g=>g==='A'||g==='B'?'var(--green)':g==='C'?'var(--amber)':g==='D'?'var(--red)':'var(--text-dim)';
const ppRaceDay=iso=>new Date(iso+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
// The inputs for the active account, read from the same places the left panel reads.
function ppRaceInputs(from){const P=window.PP||{};const a=(typeof ppActiveAccount==='function'&&ppActiveAccount())||(P.accounts||[]).find(x=>x.active)||{};const t=(P.terms||{})[a.size]||{};
  return {days:(P.days||[]).filter(d=>d.iso),trades:P.journalTrades||[],start:a.start!=null?a.start:t.start,target:t.target!=null?t.target:null,floorNow:a.floor!=null?a.floor:null,balanceNow:a.balance!=null?a.balance:null,from:from||null};}
function PPRaceToPayout({from,sel,onSel}){
  const r=window.PPRaceMath?window.PPRaceMath.race(ppRaceInputs(from)):null;
  if(!r||!r.points.length)return <div style={{...v2.k,padding:'var(--sp-8) 0'}}>Not enough data yet. This fills in after your first logged session.</div>;
  const P=r.points,W=600,H=230,L=8,Rt=8,T=26,B=26;
  const vals=[...P.map(p=>p.bal),...P.map(p=>p.rules),r.openBal];P.forEach(p=>{if(p.floor!=null)vals.push(p.floor);});if(r.floorStart!=null)vals.push(r.floorStart);if(r.target!=null)vals.push(r.target);
  const lo=Math.min(...vals),hi=Math.max(...vals),pad=(hi-lo||1)*0.06,y0=lo-pad,y1=hi+pad;
  const y=v=>T+(y1-v)/(y1-y0)*(H-T-B);const x=i=>P.length===1?W/2:L+i/(P.length-1)*(W-L-Rt);
  const line=k=>P.map((p,i)=>x(i)+','+y(p[k])).join(' ');
  const hasFloor=P[0].floor!=null;const floorPts=P.map((p,i)=>x(i)+','+y(p.floor)).join(' ');
  const gap=P.map((p,i)=>x(i)+','+y(p.rules)).join(' ')+' '+P.slice().reverse().map((p,j)=>x(P.length-1-j)+','+y(p.bal)).join(' ');
  const pick=P.find(p=>p.iso===sel)||P[P.length-1];
  const C=(window.PP&&window.PP.insights&&window.PP.insights.consistency)||null;
  const tile=(k,v,c,sub)=><div style={{background:'var(--surface2)',borderRadius:'var(--radius-tile)',padding:'var(--sp-4) var(--sp-5)',minWidth:0}}><div style={{...v2.k,fontSize:'var(--fs-micro)'}}>{k}</div><div style={{...v2.mono,fontSize:15,fontWeight:600,color:c||'var(--text)'}}>{v}</div>{sub&&<div style={{...v2.k,fontSize:'var(--fs-micro)'}}>{sub}</div>}</div>;
  const lbl={fontSize:11,fontFamily:'var(--font-ui)'};
  return <div data-tour="race">
    <svg viewBox={'0 0 '+W+' '+H} style={{width:'100%',height:'auto',display:'block'}} role="img" aria-label="Your balance between the floor and the target">
      {r.target!=null&&<><rect x="0" y="0" width={W} height={Math.max(0,y(r.target))} fill="var(--green-tint)"/><line x1="0" x2={W} y1={y(r.target)} y2={y(r.target)} stroke="var(--green)"/>
        <text x={L} y={Math.max(12,y(r.target)-6)} style={{...lbl,fill:'var(--green)'}}>Target {ppRaceMoney(r.target)}{r.toTarget!=null?' · '+(r.toTarget<=0?'reached':ppRaceMoney(r.toTarget)+' to go'):''}</text></>}
      {hasFloor&&<><polygon points={floorPts+' '+x(P.length-1)+','+H+' '+x(0)+','+H} fill="var(--red-tint)"/><polyline points={floorPts} fill="none" stroke="var(--red)" strokeDasharray="4 3" vectorEffect="non-scaling-stroke"/>
        <text x={L} y={H-8} style={{...lbl,fill:'var(--red)'}}>Floor (trails your best close){r.cushion!=null?' · cushion '+ppRaceMoney(r.cushion):''}</text></>}
      {P.length>1&&<polygon points={gap} fill="color-mix(in srgb,var(--amber) 18%,transparent)"/>}
      {P.length>1&&<polyline points={line('rules')} fill="none" stroke="var(--green)" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke"/>}
      {P.length>1&&<polyline points={line('bal')} fill="none" stroke="var(--accent)" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>}
      {P.map((p,i)=><g key={p.iso} onClick={()=>onSel&&onSel(p.iso)} style={{cursor:'pointer'}}><circle cx={x(i)} cy={y(p.bal)} r="11" fill="transparent"/>
        <circle cx={x(i)} cy={y(p.bal)} r={p.iso===pick.iso?6.5:4.5} fill={ppRaceGradeC(p.grade)} stroke={p.iso===pick.iso?'var(--text)':'var(--surface)'} strokeWidth="2"><title>{ppRaceDay(p.iso)+' · '+ppRaceSigned(p.pnl)}</title></circle></g>)}
    </svg>
    <div style={{display:'flex',gap:'var(--sp-6)',flexWrap:'wrap',...v2.k,fontSize:'var(--fs-micro)',margin:'var(--sp-3) 0 var(--sp-5)'}}>
      <span><b style={{color:'var(--accent)'}}>━</b> You</span><span><b style={{color:'var(--green)'}}>╍</b> Rules-you: same trades, rule breaks left out</span><span>Dots: day grade</span></div>
    <div role="status" style={{display:'flex',alignItems:'baseline',gap:'var(--sp-5)',flexWrap:'wrap',padding:'var(--sp-4) var(--sp-5)',borderLeft:'3px solid '+ppRaceGradeC(pick.grade),background:'var(--surface2)',borderRadius:0,marginBottom:'var(--sp-5)'}}>
      <b style={{fontSize:13}}>{ppRaceDay(pick.iso)}</b>
      <span style={{...v2.mono,fontWeight:600,color:pick.pnl<0?'var(--red)':'var(--green)'}}>{ppRaceSigned(pick.pnl)}</span>
      <span style={v2.k}>{pick.n} trade{pick.n===1?'':'s'}{pick.grades.length?' · grades '+pick.grades.join(' '):' · no grades logged'}</span>
      <span style={{...v2.k,color:pick.cost>0?'var(--red)':pick.cost<0?'var(--amber)':'var(--text-dim)'}}>{pick.cost>0?'Rule breaks cost '+ppRaceMoney(pick.cost):pick.cost<0?'Rule-breaking trades made '+ppRaceMoney(-pick.cost)+' (luck, not edge)':'No rule-breaking trades'}</span></div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(120px,1fr))',gap:'var(--sp-4)'}}>
      {tile('To target',r.toTarget==null?'—':r.toTarget<=0?'Reached':ppRaceMoney(r.toTarget))}
      {tile('Cushion to floor',ppRaceMoney(r.cushion),r.cushion!=null&&r.cushion<500?'var(--amber)':null)}
      {tile('Best day vs '+(C&&C.limit?C.limit+'%':'limit'),C&&!C.noGreenDay&&C.pct!=null?C.pct+'%':'—',C&&C.pct!=null&&C.limit&&C.pct>C.limit?'var(--amber)':null,C&&C.best?'best day '+ppRaceMoney(C.best):null)}
      {tile('Rule breaks',r.cost>0?'−'+ppRaceMoney(r.cost):r.cost<0?'+'+ppRaceMoney(-r.cost):'$0',r.cost>0?'var(--red)':r.cost<0?'var(--amber)':null,r.cost>0?'cost you in this view':r.cost<0?'made money: luck, not edge':'none in this view')}
    </div>
    <div style={{...v2.k,fontSize:'var(--fs-micro)',marginTop:'var(--sp-4)'}}>The floor line is worked out from your logged days and your account's floor today. Click a dot or a calendar day to see that day.</div>
  </div>;}
Object.assign(window,{PPRaceToPayout,ppRaceInputs});

// 2026-11-19: no fees logged yet is every new trader's first day, and 0/0 printed "NaN%" with a full bar.
function recovery(){const fees=PP.cost.reduce((a,c)=>a+c.fee,0),pay=PP.payouts.reduce((a,p)=>a+p.amount,0);return {fees,pay,pct:fees>0?Math.round(pay/fees*100):0};}
function repaidIds(){let left=PP.payouts.reduce((a,p)=>a+p.amount,0);const s=new Set();for(const c of PP.cost){if(c.id==='resets')continue;if(left>=c.fee){s.add(c.id);left-=c.fee;}else break;}return s;}
function RecoveryBar({big}){const r=recovery();
  return <div><div style={{display:'flex',alignItems:'baseline',gap:8}}><span style={{fontFamily:'var(--font-display)',fontWeight:'var(--display-weight)',letterSpacing:'var(--display-tracking)',fontSize:big?44:28,lineHeight:1}}>{r.pct}%</span><span style={{fontSize:12,color:'var(--text-mid)'}}>Recovery · {fmt(r.pay)} payouts ÷ {fmt(r.fees)} fees spent</span></div>
  <div style={{position:'relative',height:10,background:'var(--surface3)',borderRadius:'var(--radius-chip)',overflow:'hidden',marginTop:8}}><div style={{width:Math.min(100,r.pct)+'%',height:'100%',background:'var(--accent)'}}></div></div>
  <div style={{display:'flex',justifyContent:'space-between',fontSize:10,color:'var(--text-dim)',marginTop:4,fontFamily:'var(--font-mono)'}}><span>0%</span><span>50%</span><span>100% · next account is free</span></div></div>;}
function PartnersShelf(){if(window.PP_LIVE)return null;const g=PP.gate;const open=recovery().pct>=100||g.bodyStreak>=g.need;
  return <div style={{marginTop:4,border:'1px solid var(--border)',borderRadius:'var(--radius-card)',background:'var(--surface)',padding:'12px 12px',opacity:open?1:.5,filter:open?'none':'grayscale(1)'}}>
    <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:8}}><Eyebrow style={{margin:0}}>Partner deals</Eyebrow><span style={{fontSize:9.5,fontWeight:700,letterSpacing:'.06em',textTransform:'uppercase',border:'1px solid var(--border2)',borderRadius:'var(--radius-chip)',padding:'1px 4px',color:'var(--text-mid)'}}>Affiliate</span><span style={{fontSize:11,color:'var(--text-dim)'}}>we may earn a commission</span><span style={{flex:1}}></span>{!open&&<span style={{fontSize:11.5,color:'var(--text-mid)'}}>Deals open when your next account is earned.</span>}</div>
    <div style={{overflow:'hidden'}}><div style={{display:'flex',gap:8,width:'max-content',animation:open?'pp-scroll 30s linear infinite':'none'}}>{[...PP.partners,...PP.partners].map((p,i)=><div key={i} style={{width:170,flex:'none',border:'1px dashed var(--border2)',borderRadius:'var(--radius-tile)',padding:8,background:'var(--surface2)'}}><div style={{height:44,display:'grid',placeItems:'center',fontSize:9,letterSpacing:'.1em',color:'var(--text-dim)',fontFamily:'var(--font-mono)'}}>PARTNER BANNER</div><div style={{fontSize:12,fontWeight:600}}>{p}</div><div style={{fontSize:10.5,color:'var(--text-dim)'}}>Code shown on click</div></div>)}</div></div></div>;}
function CostTab({state}){
  const {KpiTile,Card,Pill}=window.PayoutPartnerDS;
  const r=recovery();const rep=repaidIds();
  if(state==='loading') return <Loading/>;
  const st={blown:'nogo',funded:'go',active:'pending',passed:'go'};
  const sp=PP.split;const pay=r.pay;
  return <div style={{display:'flex',flexDirection:'column',gap:12}}>
    <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:4}}><KpiTile label="Spent on evals" value={fmt(r.fees)}/><KpiTile label="Payouts" value={fmt(r.pay)} tone="green"/><KpiTile label="Net recovery" value={fmtS(r.pay-r.fees)} tone="red"/><KpiTile label="Accounts bought" value={PP.cost.length-1+3}/></div>
    <Card><RecoveryBar/></Card>
    <Card title="Payout split · set once"><div style={{display:'flex',height:30,borderRadius:'var(--radius-tile)',overflow:'hidden',border:'1px solid var(--border)'}}>{[['Recover',sp.recover,'var(--accent)','repays Elders'],['Next',sp.next,'var(--green)','next account'],['You',sp.you,'var(--text-dim)','yours to keep']].map(([k,v,c,s])=><div key={k} style={{width:v+'%',background:'color-mix(in srgb,'+c+' 22%,transparent)',borderRight:'1px solid var(--border)',padding:'0 8px',display:'flex',alignItems:'center',justifyContent:'space-between',fontSize:11.5}}><b>{k} {v}%</b><span style={{fontFamily:'var(--font-mono)'}}>{fmt(pay*v/100)}</span></div>)}</div>
      <div style={{fontSize:11,color:'var(--text-dim)',marginTop:4}}>Payout #1 · 30/9/2026 · {fmt(pay)} from Lucid B. A Child can only be born from the Next pot.</div></Card>
    <Card title="Ledger · all accounts"><table style={{width:'100%',borderCollapse:'collapse',fontSize:12.5,fontVariantNumeric:'tabular-nums'}}><thead><tr>{['Date','Firm','Account','Size','Fee','Funded by','Status','Repaid'].map(h=><th key={h} style={{textAlign:'left',fontSize:9.5,fontWeight:700,letterSpacing:'.06em',textTransform:'uppercase',color:'var(--text-dim)',padding:'4px 4px',borderBottom:'1px solid var(--border)'}}>{h}</th>)}</tr></thead>
      <tbody>{PP.cost.map((c,i)=><tr key={i} style={{borderBottom:'1px solid var(--border)'}}><td style={{padding:'8px 4px',color:'var(--text-mid)'}}>{c.d}</td><td style={{padding:'8px 4px'}}>{c.firm}</td><td style={{padding:'8px 4px'}}>{c.acct}</td><td style={{padding:'8px 4px'}}>{c.size}</td><td style={{padding:'8px 4px',fontFamily:'var(--font-mono)'}}>{fmt(c.fee)}</td><td style={{padding:'8px 4px',fontSize:11.5,color:'var(--text-mid)'}}>{c.funded_by==='own'?'own cash':'payout · Lucid B'}</td><td style={{padding:'8px 4px'}}>{st[c.status]?<Pill tone={c.status==='blown'?'neutral':st[c.status]}>{c.status.toUpperCase()}</Pill>:'—'}</td><td style={{padding:'8px 4px',fontSize:11.5,color:rep.has(c.id)?'var(--green)':'var(--text-dim)'}}>{c.id==='resets'?'—':rep.has(c.id)?'● repaid':'○ open'}</td></tr>)}</tbody></table></Card>
    {state!=='breached'&&<PartnersShelf/>}
  </div>;}
function FamilyTab({state}){
  const {Card}=window.PayoutPartnerDS;
  const f=PP.family;const rep=repaidIds();const r=recovery();const g=PP.gate;
  const [sel,setSel]=React.useState(f.maru.id);
  const all=[...f.elders.map(e=>({...e,role:'Elder'})),{...f.maru,role:'Maru'},...f.children.map(c=>({...c,role:'Child'}))];
  const cur=all.find(a=>a.id===sel);
  const node=(a,h)=><button key={a.id} onClick={()=>setSel(a.id)} style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4,background:sel===a.id?'var(--surface2)':'transparent',border:'1px solid '+(sel===a.id?'var(--border2)':'transparent'),borderRadius:'var(--radius-tile)',padding:'8px 8px',cursor:'pointer',color:'var(--text)',fontFamily:'inherit'}}>
    <Maru pnl={a.best.pnl} peak={a.best.peak} trough={a.best.trough} height={h} elder={a.role==='Elder'} fill={rep.has(a.id)?'solid':'hollow'}/>
    <div style={{fontSize:12,fontWeight:600,color:a.role==='Elder'?'var(--text-dim)':'var(--text)'}}>{a.name}</div>
    <div style={{fontSize:9.5,letterSpacing:'.08em',textTransform:'uppercase',color:a.role==='Maru'?'var(--accent)':'var(--text-dim)'}}>{a.role==='Elder'?'Elder · '+a.breached:a.role==='Maru'?'Maru · live':'Child · '+a.stage}</div></button>;
  const line={width:1,background:'var(--border2)',alignSelf:'stretch',margin:'0 auto'};
  const gateOpen=r.pct>=100||g.bodyStreak>=g.need;
  return <div style={{display:'flex',flexDirection:'column',gap:12}}>
    <Card><RecoveryBar big/></Card>
    <Card title="The family tree">
      <div style={{display:'flex',flexDirection:'column',alignItems:'center'}}>
        <div style={{fontSize:10.5,letterSpacing:'.1em',textTransform:'uppercase',color:'var(--text-dim)',border:'1px solid var(--border)',borderRadius:'var(--radius-chip)',padding:'3px 8px'}}>Root · You · own cash</div>
        <div style={{...line,height:14}}></div>
        <div style={{display:'flex',gap:4,flexWrap:'wrap',justifyContent:'center',borderTop:'1px solid var(--border2)',paddingTop:4}}>{f.elders.map(e=>node({...e,role:'Elder'},70))}{node({...f.maru,role:'Maru'},104)}</div>
        <div style={{display:'flex',gap:4,alignItems:'flex-start',marginLeft:'auto',marginRight:'8%'}}>
          <div style={{display:'flex',flexDirection:'column',alignItems:'center'}}><div style={{...line,height:16}}></div><div style={{fontSize:9.5,color:'var(--text-dim)',marginBottom:2}}>paid by payout</div>
            <div style={{display:'flex',gap:4}}>{f.children.map(c=>node({...c,role:'Child'},76))}
              <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:4,padding:'8px 8px',opacity:.9}}><Maru pnl={120} peak={140} trough={-10} height={76} fill="dashed"/><div style={{fontSize:12,color:'var(--text-dim)'}}>Next child</div><div style={{fontSize:9.5,letterSpacing:'.08em',textTransform:'uppercase',color:'var(--text-dim)'}}>not born yet</div></div></div></div></div>
      </div>
      <div style={{display:'flex',gap:12,flexWrap:'wrap',fontSize:10.5,color:'var(--text-dim)',marginTop:8,borderTop:'1px solid var(--border)',paddingTop:8}}><span>Portrait = cleanest day</span><span>● solid = repaid by payouts</span><span>○ hollow = fee not yet repaid</span><span>┄ dashed = not born yet</span><span>Elders are grey, never red</span></div>
    </Card>
    {cur&&<Card title={cur.role+' · '+cur.name} edge={cur.role==='Maru'?'focus':undefined}><div style={{display:'grid',gridTemplateColumns:'auto 1fr',gap:16,alignItems:'center'}}><Maru pnl={cur.best.pnl} peak={cur.best.peak} trough={cur.best.trough} height={84} elder={cur.role==='Elder'} fill={rep.has(cur.id)?'solid':'hollow'}/>
      <div style={{fontSize:13,lineHeight:1.55}}><div>Best day <b style={{fontFamily:'var(--font-mono)'}}>{fmtS(cur.best.pnl)}</b> · {cur.size} · {rep.has(cur.id)?'fee repaid':'fee not yet repaid'}</div>
      {cur.lesson&&<div style={{marginTop:4,color:'var(--text-mid)'}}>Lesson it paid for: <b style={{color:'var(--text)',fontWeight:600}}>{cur.lesson}</b></div>}
      {cur.role==='Child'&&<div style={{marginTop:4,color:'var(--text-mid)'}}>Born from {cur.paidBy}. Starts with all {f.elders.length} Elder lessons; Jessi checks the first five sessions against them.</div>}
      {cur.role==='Maru'&&<div style={{marginTop:4,color:'var(--text-mid)'}}>Funded since {cur.since} · {cur.payouts} payout. In the cockpit he is today’s candle.</div>}</div></div></Card>}
    <Card title="Next account" edge={gateOpen?'go':undefined}>
      {gateOpen?<div style={{fontSize:13}}>Earned. Recovery covers it. Suggested size: 50K (same or smaller than the last breach).</div>:
      <div style={{display:'grid',gap:8,fontSize:13}}><div style={{color:'var(--text-mid)'}}>Not earned yet. Either gate opens it:</div>
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}>
          <div style={{border:'1px solid var(--border)',borderRadius:'var(--radius-tile)',padding:8}}><div style={{fontSize:10,letterSpacing:'.08em',textTransform:'uppercase',color:'var(--text-dim)'}}>Recovery ≥ 100%</div><div style={{fontFamily:'var(--font-mono)',fontWeight:700,fontSize:16}}>{r.pct}% <span style={{fontSize:11,color:'var(--text-dim)',fontWeight:400}}>· {fmt(r.fees-r.pay)} to go</span></div></div>
          <div style={{border:'1px solid var(--border)',borderRadius:'var(--radius-tile)',padding:8}}><div style={{fontSize:10,letterSpacing:'.08em',textTransform:'uppercase',color:'var(--text-dim)'}}>10 sessions at Body or better</div><div style={{display:'flex',gap:3,marginTop:4}}>{Array.from({length:g.need}).map((_,i)=><span key={i} style={{width:14,height:14,borderRadius:2,background:i<g.bodyStreak?'var(--green)':'var(--surface3)'}}></span>)}</div></div></div>
        <div style={{fontSize:11.5,color:'var(--text-dim)'}}>No buy button until a gate opens. Fees to date {fmt(r.fees)} · pass record 1 of 6.</div></div>}
    </Card>
    {state!=='breached'&&<PartnersShelf/>}
  </div>;}
Object.assign(window,{CostTab,FamilyTab,RecoveryBar,PartnersShelf,recovery,repaidIds});
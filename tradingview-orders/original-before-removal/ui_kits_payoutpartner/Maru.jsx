// Maru is seen, Jessi is heard. Shape comes only from the data. Spec: references/maru-and-his-family.md
// Three forms, recalculated every session, never banked.
function maruForm(d){
  if(!d||!d.n) return null;
  const wick=d.giveback>0.5*Math.max(d.peak,0)||d.over>0||d.revenge>1;
  if(wick) return 'wick';
  if(d.disc>=85&&d.giveback===0&&d.revenge===0) return 'marubozu';
  return 'body';
}
const MARU_FORMS=[
  {id:'wick',name:'Wick',rule:'Any of',gate:'giveback > 0.5 × peak · over > 0 · revenge > 1',meaning:'You gave back most of what you had, or broke a rule. Profit doesn’t save a Wick day.',day:{pnl:-40,peak:200,trough:-60}},
  {id:'body',name:'Body',rule:'All of',gate:'over == 0 · revenge ≤ 1 · giveback ≤ 0.5 × peak',meaning:'Inside your size, didn’t chase, kept most of what the day gave. A small red day can be a Body.',day:{pnl:150,peak:185,trough:-25}},
  {id:'marubozu',name:'Marubozu',rule:'All of',gate:'Body · disc ≥ 85 · giveback == 0 · revenge == 0',meaning:'No wicks. Took what the session offered and returned none. The cleanest day, not the biggest.',day:{pnl:200,peak:200,trough:0}}
];
// fill: solid (repaid / normal) · hollow (fee not yet repaid) · dashed (not born yet)
function Maru({pnl=0,peak,trough,height=120,width,eyes=true,elder=false,fill='solid',live=false,title}){
  const hi=Math.max(peak??pnl,pnl,0), lo=Math.min(trough??Math.min(pnl,0),pnl,0);
  const range=Math.max(hi-lo,1);
  const W=width||Math.round(height*0.42), pad=6, H=height, inner=H-pad*2;
  const y=v=>pad+(hi-v)/range*inner;
  const top=y(Math.max(0,pnl)), bot=y(Math.min(0,pnl));
  const doji=Math.abs(pnl)<range*0.03;
  const col=elder?'var(--text-dim)':doji?'var(--text)':pnl>=0?'var(--green)':'var(--red)';
  const bw=W*0.62, bx=(W-bw)/2, cx=W/2, sw=Math.max(1.5,W*0.06);
  const bodyH=Math.max(doji?3:4,bot-top);
  const hollow=fill==='hollow',dashed=fill==='dashed';
  return <svg width={W} height={H} viewBox={'0 0 '+W+' '+H} role="img" aria-label={title||('Maru '+(pnl>=0?'+':'−')+'$'+Math.abs(pnl))} style={{display:'block',overflow:'visible'}}>
    <line x1={cx} x2={cx} y1={y(hi)} y2={y(lo)} stroke={col} strokeWidth={sw} strokeLinecap="round" strokeDasharray={dashed?'3 3':undefined} opacity={dashed?.6:1}/>
    <rect x={bx+(hollow||dashed?sw/2:0)} y={doji?top-1.5:top} width={bw-(hollow||dashed?sw:0)} height={bodyH} rx={Math.min(3,bw*0.08)} fill={hollow||dashed?'var(--surface)':col} stroke={hollow||dashed?col:'none'} strokeWidth={sw} strokeDasharray={dashed?'4 3':undefined} opacity={dashed?.6:1}/>
    {eyes&&!dashed&&bodyH>14&&<g fill={hollow?col:'var(--surface)'}><circle cx={cx-bw*0.18} cy={top+Math.min(10,bodyH*0.28)} r={Math.max(1.6,bw*0.07)}/><circle cx={cx+bw*0.18} cy={top+Math.min(10,bodyH*0.28)} r={Math.max(1.6,bw*0.07)}/></g>}
    {live&&<line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="var(--border2)" strokeDasharray="2 3"/>}
  </svg>;
}
function MaruMark({size=18}){return <svg width={size*0.5} height={size} viewBox="0 0 9 18" aria-hidden="true"><line x1="4.5" x2="4.5" y1="0.5" y2="17.5" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round"/><rect x="1" y="4" width="7" height="10" rx="1" fill="var(--accent)"/></svg>;}
function FormTag({form}){
  if(!form) return <span style={{fontSize:10,color:'var(--text-dim)'}}>—</span>;
  const c=form==='marubozu'?'var(--accent)':form==='body'?'var(--green)':'var(--text-dim)';
  return <span style={{fontSize:9.5,fontWeight:700,letterSpacing:'.08em',textTransform:'uppercase',color:c,border:'1px solid '+c,borderRadius:'var(--radius-chip)',padding:'1px 4px',whiteSpace:'nowrap'}}>{MARU_FORMS.find(f=>f.id===form).name}</span>;
}
Object.assign(window,{Maru,MaruMark,maruForm,MARU_FORMS,FormTag});
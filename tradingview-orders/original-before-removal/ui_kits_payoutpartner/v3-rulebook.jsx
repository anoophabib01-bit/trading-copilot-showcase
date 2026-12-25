// ── Rulebook (2026-11-03) ────────────────────────────────────────────────────
// Firm rules (locked, with live figures) and the trader's own rules for each
// style, with today's counts. The server is what decides which change is a
// loosening.
// 2026-11-18 one rulebook: this one component is the first-visit pop-up (asPopup), the top-bar button's pop-up and
// the Setup tab block. Edits are held here and sent together by "Save rulebook" (one rulebook-save message). An
// empty box is "not set": on a cloud desk that rule is off; the owner's own app keeps every rule set (the server
// refuses an empty box there) and a loosening there waits for the next trading day.
const RB_STYLES=[['standard','Standard','Jessi, Debate'],['scalper','Scalper','Scalper agent']];
const RB_ROWS=[['tradesPerSession','Trades per session'],['tradesPerDay','Trades per day'],['dayStopUsd','Day stop'],['perTradeStopUsd','Per-trade stop'],['breakMinutes','Break after a trade'],['maxHoldMinutes','Max time in a trade'],['lossesInARow','Stop after losses in a row']];
const RB_LABEL=Object.assign({sizeCap:'Max size per trade',giveback:'Give back from peak',breakAfterLossOnly:'Break only after a loss'},Object.fromEntries(RB_ROWS));
const rbMoney=n=>n==null?'—':(n<0?'−$':'$')+Math.abs(Math.round(n*100)/100).toLocaleString('en-US',{maximumFractionDigits:2});
const rbUnit=(f,v)=>v==null?'not set':f.unit==='usd'?rbMoney(v):f.unit==='minutes'?v+' min':f.unit==='bool'?(v?'yes':'no'):f.unit==='count'?(v===0?'off':String(v)):String(v);
const rbTimes=n=>n+(n===1?' time':' times');
// Server value -> what the box shows ('' = not set). On a cloud desk lossesInARow 0 is its off value.
const rbShown=(rb,field,v)=>v==null||(rb.cloud&&field==='lossesInARow'&&v===0)?'':String(v);
// Box text -> value to save. '' = null (not set). Junk throws here: NaN would reach JSON as null and clear the rule.
function rbNum(label,s){s=String(s==null?'':s).trim();if(s==='')return null;const n=Number(s);if(!Number.isFinite(n))throw new Error(label+': must be a number');return n;}

// The rulebook-save payload: only what changed. d = { sizeCap?, arm?, retrace?, scalperSame?, standard:{}, scalper:{} } (box text).
function rbPayload(rb,d){
  const out={};
  if(d.sizeCap!==undefined){const v=rbNum(RB_LABEL.sizeCap,d.sizeCap);const cur=rb.sizeCap&&rb.sizeCap.value!=null?rb.sizeCap.value:null;if(v!==cur)out.sizeCap=v;}
  if(d.arm!==undefined||d.retrace!==undefined){
    const g=rb.giveback&&rb.giveback.value||null;
    const a=rbNum(RB_LABEL.giveback,d.arm!==undefined?d.arm:(g?g.armAtProfit:''));const r=rbNum(RB_LABEL.giveback,d.retrace!==undefined?d.retrace:(g?g.retracePct:''));
    if((a==null)!==(r==null))throw new Error(RB_LABEL.giveback+': fill both boxes, or empty both to turn it off');
    const nv=a==null?null:{armAtProfit:a,retracePct:r};
    if(!(nv==null&&g==null)&&!(nv&&g&&nv.armAtProfit===g.armAtProfit&&nv.retracePct===g.retracePct))out.giveback=nv;
  }
  const sameNow=d.scalperSame!==undefined?d.scalperSame:!!rb.scalperSame;
  if(rb.cloud&&d.scalperSame!==undefined&&d.scalperSame!==!!rb.scalperSame)out.scalperSame=d.scalperSame;
  for(const s of ['standard','scalper']){
    if(s==='scalper'&&rb.cloud&&sameNow)continue; // the Scalper column is hidden: its edits are not sent
    const copyAll=s==='scalper'&&rb.cloud&&!!rb.scalperSame&&!sameNow; // just ticked: what the column shows is what is saved
    const edits=d[s]||{},o={};
    for(const f of ((rb.styles||{})[s]||{fields:[]}).fields){
      const has=edits[f.field]!==undefined;
      if(!has&&!copyAll)continue;
      const cur=f.unit==='bool'?!!f.value:(rbShown(rb,f.field,f.value)===''?null:f.value);
      const v=f.unit==='bool'?(has?!!edits[f.field]:cur):rbNum(RB_LABEL[f.field]||f.label,has?edits[f.field]:rbShown(rb,f.field,f.value));
      if(copyAll||v!==cur)o[f.field]=v;
    }
    if(Object.keys(o).length)out[s]=o;
  }
  return out;
}
function rbSavedLine(rb,r){
  const c=r.counts||{week:0,today:0};
  if(rb.cloud&&(r.loosened||[]).length)return 'Saved. You have loosened a rule '+rbTimes(c.week)+' this week ('+c.today+' today).';
  if(!rb.cloud&&(r.pending||[]).length)return 'Saved. Loosening a rule waits a day, so it applies from '+r.pending[0].effectiveDay+'.';
  return 'Saved. Applies now.';
}

// 2026-11-17 hints: each box shows its allowed range and an example, and a wrong number is marked in red as it is
// typed, so a new trader is not left guessing why Save refused. The ranges are the server's own (style-rules FIELDS,
// user-rulebook _validate); the server still has the last word.
const RB_EG={tradesPerSession:3,tradesPerDay:5,dayStopUsd:500,perTradeStopUsd:100,breakMinutes:15,maxHoldMinutes:60,lossesInARow:2};
const rbN=n=>Number(n).toLocaleString('en-US');
// Box text -> what is wrong with it ('' = fine). step 1 = whole numbers, 0.01 = lots.
function rbCheck(s,min,max,step,mustFill){
  s=String(s==null?'':s).trim();
  if(s==='')return mustFill?'cannot be empty':'';
  const n=Number(s);
  if(!Number.isFinite(n))return 'enter a number';
  if(n<min||n>max)return 'must be '+rbN(min)+' to '+rbN(max);
  if(step===0.01?Math.abs(n*100-Math.round(n*100))>1e-9:!Number.isInteger(n))return step===0.01?'steps of 0.01 only':'whole numbers only';
  return '';
}
const rbRed='var(--red, #c0392b)';
const RBHint=({err,children})=><span style={{fontSize:11,color:err?rbRed:'var(--text-dim)'}}>{err?err.charAt(0).toUpperCase()+err.slice(1):children}</span>;
const rbBox={width:70,padding:'3px 4px',border:'1px solid var(--border)',borderRadius:6,background:'var(--surface)',color:'var(--text)',fontFamily:'var(--font-mono)',fontSize:12.5};
const rbDim={fontSize:11.5,color:'var(--text-dim)'};
function RBNum({value,onChange,min,max,step,label,width,bad}){
  return <input type="number" aria-label={label} aria-invalid={bad?true:undefined} placeholder="not set" value={value} min={min} max={max} step={step||1} onChange={e=>onChange(e.target.value)} style={{...rbBox,width:width||70,...(bad?{borderColor:rbRed}:null)}}/>;
}
const RBPending=({p,f})=>p?<span style={{fontSize:11,color:'var(--amber, #b7791f)'}}>→ {rbUnit(f,p.value)} from {p.effectiveDay}</span>:null;

function RBCell({rb,style,f,lossOnly,draft,onEdit}){
  const shown=k=>draft[k.field]!==undefined?draft[k.field]:(k.unit==='bool'?!!k.value:rbShown(rb,k.field,k.value));
  const today=rb.styles[style].today||{};
  const live=f.value==null?null:f.field==='tradesPerSession'?today.sessionTrades+' of '+f.value+' this session':f.field==='tradesPerDay'?today.trades+' of '+f.value+' today':f.field==='dayStopUsd'?'used '+rbMoney(today.pnl<0?-today.pnl:0):null;
  const err=rbCheck(shown(f),f.min,f.max,1,!rb.cloud&&draft[f.field]!==undefined);
  return <div style={{display:'flex',flexDirection:'column',gap:2}}>
    <div style={{display:'flex',alignItems:'center',gap:4,flexWrap:'wrap'}}>
      {f.unit==='usd'&&<span style={{fontSize:12,color:'var(--text-dim)'}}>$</span>}
      <RBNum label={RB_LABEL[f.field]+' ('+style+')'} value={shown(f)} min={f.min} max={f.max} bad={!!err} onChange={v=>onEdit(style,f.field,v)}/>
      {f.unit==='minutes'&&<span style={rbDim}>min</span>}
      {lossOnly&&<label style={{...rbDim,display:'flex',alignItems:'center',gap:3,marginLeft:6}}><input type="checkbox" checked={!!shown(lossOnly)} onChange={e=>onEdit(style,lossOnly.field,e.target.checked)}/>only after a loss</label>}
    </div>
    <RBHint err={err}>{rbN(f.min)} to {rbN(f.max)} · {rb.hints&&rb.hints[f.field]
      ?'Suggested '+rbMoney(rb.hints[f.field].value)+' ('+rb.hints[f.field].why+')' /* RB2: shown only; the box stays empty until the trader types */
      :'e.g. '+RB_EG[f.field]}{f.field==='lossesInARow'&&!rb.cloud?' · 0 = off':''}{f.field==='maxHoldMinutes'&&f.max>480?' · '+rbN(f.max)+' = until the market closes':''}</RBHint>
    {live&&<span style={{fontSize:11,color:'var(--text-mid)',fontFamily:'var(--font-mono)'}}>{live}</span>}
    <RBPending p={f.pending} f={f}/>
    {lossOnly&&<RBPending p={lossOnly.pending} f={lossOnly}/>}
  </div>;
}

function RBCopyOffer({rb,notify,onDone}){
  const [busy,setBusy]=React.useState(false);const o=rb.copyOffer;const name=rb.account&&rb.account.name||'This account';
  const use=()=>{setBusy(true);window.PPLiveAct.copyRulebook(o.from).then(()=>{notify&&notify('Copied the rules of '+o.name+'. Change any of them below.');onDone();}).catch(e=>{setBusy(false);notify&&notify('Not copied: '+e.message,'warn');});};
  const no=()=>{window.PPLiveAct.declineRulebookCopy();setTimeout(onDone,300);};
  return <div aria-label="Copy rules" style={{borderLeft:'3px solid var(--accent)',background:'var(--surface2)',padding:'8px 12px',margin:'0 0 12px',fontSize:13,lineHeight:1.5}}>
    <div><b>{name} has no rules yet.</b> Use the same rules as <b>{o.name}</b>? You can change any of them afterwards.</div>
    <div style={{display:'flex',gap:8,marginTop:8}}><button disabled={busy} onClick={use} style={{...v2.chip,background:'var(--accent)',borderColor:'var(--accent)',color:'var(--accent-active-text, #fff)',fontWeight:600}}>{busy?'Copying…':'Use them'}</button><button disabled={busy} onClick={no} style={v2.chip}>Set different ones</button></div>
  </div>;
}
function PPRulebookLive({notify,asPopup,onClose}){
  const [rb,setRb]=React.useState(window.PP_RULEBOOK_LIVE||null);const [,force]=React.useState(0);
  const EMPTY={standard:{},scalper:{}};
  const [d,setD]=React.useState(EMPTY);const [busy,setBusy]=React.useState(false);
  const load=()=>window.PPLiveAct.getRulebook().then(x=>setRb(x)).catch(e=>notify&&notify('Rulebook: '+e.message));
  React.useEffect(()=>{load();const t=setInterval(()=>{if(window.PP_RULEBOOK_LIVE)setRb(window.PP_RULEBOOK_LIVE);force(x=>x+1);},5000);const t2=setInterval(load,60000);return()=>{clearInterval(t);clearInterval(t2);};},[]);
  const edit=(k,v)=>setD(x=>({...x,[k]:v}));
  const editF=(s,f,v)=>setD(x=>({...x,[s]:{...x[s],[f]:v}}));
  const save=errs=>{
    if(errs.length){notify&&notify('Not saved: '+errs[0]+(errs.length>1?' (and '+(errs.length-1)+' more marked in red)':'')+'. Nothing was changed.','warn');return;}
    let payload;try{payload=rbPayload(rb,d);}catch(e){notify&&notify('Not saved: '+e.message,'warn');return;}
    if(!Object.keys(payload).length){setD(EMPTY);if(asPopup){if(onClose)onClose();}else if(notify)notify('Nothing changed.');return;}
    setBusy(true);
    window.PPLiveAct.saveRulebook(payload)
      .then(r=>{setBusy(false);setD(EMPTY);notify&&notify(rbSavedLine(rb,r));load();if(asPopup&&onClose)onClose();})
      .catch(e=>{setBusy(false);notify&&notify('Not saved: '+e.message+'. Nothing was changed.','warn');});
  };
  const reset=style=>{if(!window.confirm('Reset your '+style+' rules to the app defaults? Any rule that gets looser applies from tomorrow.'))return;
    window.PPLiveAct.resetStyleRules(style).then(()=>{notify&&notify('Reset requested.');load();}).catch(e=>notify&&notify('Reset failed: '+e.message));};
  if(!rb)return <div style={{padding:16,color:'var(--text-dim)',fontSize:13}}>Loading your Rulebook…</div>;
  const k={fontSize:10.5,letterSpacing:'.08em',textTransform:'uppercase',color:'var(--text-dim)',fontWeight:600};
  const fieldsBy=s=>(rb.styles[s]||{fields:[]}).fields;
  const fOf=(s,field)=>fieldsBy(s).find(x=>x.field===field);
  // Scalper uses the Standard numbers until the trader ticks the box (cloud desk). The owner's app keeps two columns.
  const same=rb.cloud?(d.scalperSame!==undefined?d.scalperSame:!!rb.scalperSame):false;
  const cols=RB_STYLES.filter(([s])=>rb.styles[s]&&(s==='standard'||!same));
  const grid={display:'grid',gridTemplateColumns:'170px'+' 1fr'.repeat(cols.length),gap:12};
  const lots=rb.sizeUnit==='lots';
  const sc=rb.sizeCap||{value:null,pending:null},gb=rb.giveback||{value:null,pending:null};
  const sizeShown=d.sizeCap!==undefined?d.sizeCap:(sc.value==null?'':String(sc.value));
  const armShown=d.arm!==undefined?d.arm:(gb.value?String(gb.value.armAtProfit):'');
  const retShown=d.retrace!==undefined?d.retrace:(gb.value?String(gb.value.retracePct):'');
  const c=rb.counts||{week:0,today:0};
  // What is wrong right now, box by box (the same checks the boxes show in red). Save waits until this is empty.
  const sizeMin=lots?0.01:1,sizeStep=lots?0.01:1;
  const sizeErr=rbCheck(sizeShown,sizeMin,100,sizeStep,!rb.cloud&&d.sizeCap!==undefined);
  const armErr=rbCheck(armShown,10,100000,1,false),retErr=rbCheck(retShown,10,100,1,false);
  const gbHalf=(String(armShown).trim()==='')!==(String(retShown).trim()==='');
  const gbErr=gbHalf?'fill both boxes, or empty both to turn it off':(armErr?'the $ box '+armErr:retErr?'the % box '+retErr:'');
  const errs=[];
  if(sizeErr)errs.push(RB_LABEL.sizeCap+': '+sizeErr);
  if(gbErr)errs.push(RB_LABEL.giveback+': '+gbErr);
  cols.forEach(([s])=>RB_ROWS.forEach(([field,label])=>{const f=fOf(s,field);if(!f)return;const has=d[s][field]!==undefined;
    const e=rbCheck(has?d[s][field]:rbShown(rb,field,f.value),f.min,f.max,1,!rb.cloud&&has);if(e)errs.push(label+(cols.length>1?' ('+s+')':'')+': '+e);}));
  const gbA=Number(armShown),gbR=Number(retShown),gbOk=!gbErr&&String(armShown).trim()!=='';
  // Two columns (Different numbers when scalping): a line down between Standard and Scalper so the two sets read apart.
  const split=s=>s==='scalper'&&cols.length>1?{borderLeft:'2px solid var(--border-strong, var(--text-dim))',paddingLeft:12}:null;
  const row={...grid,padding:'8px 0',borderBottom:'1px solid var(--border)',alignItems:'start'};
  return <div data-tour={asPopup?undefined:'rulebook'} style={asPopup?null:{border:'1px solid var(--border)',borderRadius:12,padding:'12px 16px',marginBottom:12,background:'var(--surface)'}}>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'baseline',gap:12,marginBottom:8}}>
      {!asPopup&&<div style={{fontFamily:'var(--font-display)',fontSize:17,fontWeight:'var(--display-weight)'}}>Your Rulebook</div>}
      <div style={{fontSize:12,color:'var(--text-mid)'}}>{rb.account&&rb.account.name?<b style={{color:'var(--text)'}}>{rb.account.name} · </b>:null}{rb.firmName||'No firm selected'}{rb.session?' · '+rb.session.name+' session open':' · outside your trading windows'}</div>
    </div>
    {/* 2026-11-20 rulebook-carry.js: an account card with no rules of its own is offered the rules filled on another card. */}
    {rb.copyOffer&&<RBCopyOffer rb={rb} notify={notify} onDone={load}/>}
    <div style={k}>Firm rules · set by your firm 🔒</div>
    {rb.firm.length===0&&<div style={{fontSize:12.5,color:'var(--text-mid)',padding:'4px 0'}}>Choose your firm on the Accounts tab to see its rules here.</div>}
    {rb.firm.map(f=><div key={f.key} style={{display:'grid',gridTemplateColumns:'1fr auto auto',gap:12,padding:'4px 0',borderBottom:'1px solid var(--border)',alignItems:'baseline'}}>
      <span style={{fontSize:13}}>{f.label}</span>
      <span style={{fontFamily:'var(--font-mono)',fontSize:13}}>{f.unit==='usd'?rbMoney(f.value):f.unit==='pct'?f.value+'%':f.value}</span>
      <span style={{fontSize:12,color:'var(--text-mid)',minWidth:150,textAlign:'right'}}>{f.live==null?'':f.liveLabel+' '+(f.unit==='usd'?rbMoney(f.live):f.live)}</span>
    </div>)}
    {(rb.firmFacts||[]).length>0&&<details style={{marginTop:8}}>
      <summary style={{fontSize:12.5,cursor:'pointer',color:'var(--text-mid)'}}>How these rules work · checked {rb.firmFacts[0].checkedOn}</summary>
      {rb.firmFacts.map(f=><div key={f.topic} style={{padding:'8px 0',borderBottom:'1px solid var(--border)',fontSize:12.5,lineHeight:1.5}}>
        <div>{f.text}</div>
        {f.trap&&<div style={{color:'var(--amber)',marginTop:3}}>Watch out: {f.trap}</div>}
        <a href={f.source} target="_blank" rel="noreferrer" style={{fontSize:11.5,color:'var(--text-dim)'}}>Source</a>
      </div>)}
    </details>}
    <div style={{...k,marginTop:12}}>Your rules</div>
    <div style={{display:'grid',gridTemplateColumns:'170px 1fr',gap:12,padding:'8px 0',borderBottom:'1px solid var(--border)',alignItems:'start'}}>
      <span style={{fontSize:13,paddingTop:3}}>{RB_LABEL.sizeCap}</span>
      <div style={{display:'flex',flexDirection:'column',gap:2}}>
        <div style={{display:'flex',alignItems:'center',gap:4}}><RBNum label={RB_LABEL.sizeCap} value={sizeShown} min={sizeMin} max={100} step={sizeStep} bad={!!sizeErr} onChange={v=>edit('sizeCap',v)}/><span style={rbDim}>{rb.sizeUnit||'contracts'}</span></div>
        <RBHint err={sizeErr}>{sizeMin} to 100 · e.g. {lots?'0.5':'2'} · the biggest single trade you allow yourself</RBHint>
        <RBPending p={sc.pending} f={{unit:'size'}}/>
      </div>
    </div>
    <div style={{display:'grid',gridTemplateColumns:'170px 1fr',gap:12,padding:'8px 0',borderBottom:'1px solid var(--border)',alignItems:'start'}}>
      <span style={{fontSize:13,paddingTop:3}}>{RB_LABEL.giveback}</span>
      <div style={{display:'flex',flexDirection:'column',gap:2}}>
        <div style={{display:'flex',alignItems:'center',gap:4,flexWrap:'wrap',fontSize:12.5}}>
          <span style={rbDim}>after $</span><RBNum label={RB_LABEL.giveback+': after this much up ($)'} value={armShown} min={10} max={100000} width={80} bad={!!armErr||gbHalf&&String(armShown).trim()===''} onChange={v=>edit('arm',v)}/><span style={rbDim}>up, stop at</span>
          <RBNum label={RB_LABEL.giveback+': percent of the peak given back'} value={retShown} min={10} max={100} width={70} bad={!!retErr||gbHalf&&String(retShown).trim()===''} onChange={v=>edit('retrace',v)}/><span style={rbDim}>% given back</span>
        </div>
        <RBHint err={gbErr}>{gbOk
          ?'With your numbers: once you are up '+rbMoney(gbA)+', giving back '+gbR+'% means your profit has fallen to '+rbMoney(gbA*(1-gbR/100))+'.'
          :rb.hints&&rb.hints.givebackArm
            ?'Suggested: after '+rbMoney(rb.hints.givebackArm.value)+' up, 50% given back ('+rb.hints.givebackArm.why+')'
            :'$10 to 100,000 and 10% to 100% · e.g. after $200 up, 50% given back = profit has fallen from $200 to $100'}</RBHint>
        {gb.pending&&<span style={{fontSize:11,color:'var(--amber, #b7791f)'}}>→ {gb.pending.value?'after $'+gb.pending.value.armAtProfit+' up, '+gb.pending.value.retracePct+'%':'not set'} from {gb.pending.effectiveDay}</span>}
      </div>
    </div>
    {rb.cloud&&<label style={{display:'flex',alignItems:'center',gap:6,fontSize:12.5,padding:'8px 0'}}>
      <input type="checkbox" checked={!same} onChange={e=>edit('scalperSame',!e.target.checked)}/>Different numbers when scalping
    </label>}
    <div style={{...k,...grid,marginTop:rb.cloud?0:12}}>
      <span></span>
      {cols.map(([s,l,who])=><span key={s} style={split(s)}>{cols.length===1&&rb.cloud?'Standard and Scalper':l}{rb.activeStyle===s?' · active':''}<span style={{textTransform:'none',letterSpacing:0,fontWeight:400}}> ({cols.length===1&&rb.cloud?'Jessi, Debate, Scalper agent':who})</span></span>)}
    </div>
    {RB_ROWS.map(([field,label])=>fOf('standard',field)&&<div key={field} style={row}>
      <span style={{fontSize:13,paddingTop:3}}>{label}</span>
      {cols.map(([s])=>{const f=fOf(s,field);return f?<div key={s} style={split(s)}><RBCell rb={rb} style={s} f={f} lossOnly={field==='breakMinutes'?fOf(s,'breakAfterLossOnly'):null} draft={d[s]} onEdit={editF}/></div>:<span key={s} style={split(s)}/>;})}
    </div>)}
    {rb.combined&&<div style={{marginTop:8,fontSize:12.5,fontFamily:'var(--font-mono)'}}>Combined today: {rb.combined.trades} trade{rb.combined.trades===1?'':'s'} · {rbMoney(rb.combined.pnl)}{rb.combined.pnlUnknown?' (+'+rb.combined.pnlUnknown+' with P&L not read yet)':''} · biggest size {rb.combined.maxSize}</div>}
    <div style={{marginTop:6,fontSize:11.5,color:'var(--text-dim)',display:'flex',gap:12,flexWrap:'wrap'}}>
      <span>{rb.cloud?'Empty box = that rule is off. Changes apply now.':'Tighter rules apply now. Looser rules apply from the next trading day.'} Loosened {rbTimes(c.week)} this week, {c.today} today.</span>
      {!rb.cloud&&RB_STYLES.map(([s,l])=><a key={s} href="#" onClick={e=>{e.preventDefault();reset(s);}} style={{color:'var(--text-mid)'}}>Reset {l} to app defaults</a>)}
    </div>
    <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:8,marginTop:12}}>
      {errs.length>0&&<span role="alert" style={{fontSize:12,color:rbRed,marginRight:'auto'}}>Fix the {errs.length===1?'box':errs.length+' boxes'} marked in red to save.</span>}
      {asPopup&&<button onClick={()=>{setD(EMPTY);if(onClose)onClose();}} disabled={busy} style={{...v2.chip,height:34}}>Not now</button>}
      <button onClick={()=>save(errs)} disabled={busy} style={{...v2.chip,height:34,background:'var(--accent)',color:'var(--accent-active-text)',border:'none',fontWeight:600,padding:'0 16px'}}>{busy?'Saving…':'Save rulebook'}</button>
    </div>
  </div>;
}
Object.assign(window,{PPRulebookLive,rbPayload});

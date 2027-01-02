import { useEffect, useLayoutEffect, useState, useRef } from 'react'
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, ChartColumn, Check, ChevronDown, HandCoins, House, Pencil, Plus, Trash2, UserPlus, Users, WifiOff } from 'lucide-react'
import type { Account, Transaction } from './storage'
import { shareClient } from './cloudShares'
import SpaceEntry from './SpaceEntry'
import { useConfirm } from './useConfirm'
import SpaceDialog from './SpaceDialog'
import SpaceSkeleton, { ActionBones } from './SpaceSkeleton'
import Rolling from './Rolling'
import { useRowMotion } from './useRowMotion'
import SpaceMembers from './SpaceMembers'
import InviteDialog from './InviteDialog'
import type { Role } from './spaceRoles'
import SpaceArt from './SpaceArt'
import { displayTime } from './ledgerFormat'
import { money, personalAmount, personalCopy, today, type Entry } from './spaceLedger'

import { discard,flush,loadBoard,queued,scopeFor,type Board,type Client,type Queued } from './spaceCache'
import { Reports,Settlement } from './FinancePanels'
import { settlement } from './spaceFinance'
import { ChartPie, Wallet, ReceiptText } from 'lucide-react'
import './groupOverview.css'
import './familyOverview.css'

function FamilyLandscape(){
 return <svg className="family-scene" viewBox="0 0 500 166" aria-hidden="true">
   <circle cx="166" cy="55" r="46" fill="#90fff1" opacity=".09"/>
   <circle cx="166" cy="55" r="29" fill="#ffe3a5"/>
   <path fill="#549fb1" d="M0 165Q140 12 272 80T500 40V166Z"/>
   <path fill="#28778b" d="M0 166Q87 66 210 112T500 59V166Z"/>
   <path fill="#14546b" d="M0 166Q120 95 244 130T500 83V166Z"/>
   {[85,126,155,351,380,441,471].map((x,i)=><g key={x} transform={`translate(${x} 145) scale(${.7+i%3*.21})`}>
     <path fill={i%2?'#0c4359':'#216579'} d="M0-90 -18-44H-10L-28-10H28L10-44H18Z"/>
     <path stroke="#09364d" strokeWidth="4" d="M0-48V5"/>
   </g>)}
   <path fill="#66acb9" d="M202 83 248 38 294 83V144H202Z"/>
   <path fill="#32748e" d="M294 83H367V144H294Z"/>
   <path fill="#123652" d="M248 38H322L378 87H294Z"/>
   <path fill="#a9e2dc" d="M188 88 248 31 308 88H296L248 43 200 88Z"/>
   <path fill="#15465e" d="M232 144V114a16 16 0 0 1 32 0v30"/>
   <g fill="#ffdb90" stroke="#28516a" strokeWidth="3">
     <circle cx="248" cy="75" r="10"/>
     {[210,271,308,337].map(x=><rect key={x} x={x} y="101" width="16" height="22" rx="2"/>)}
   </g>
   <path fill="#0b374d" d="M0 166Q106 126 239 139L260 139Q340 140 500 112V166Z"/>
   <path fill="#5593a1" d="M240 139Q265 150 223 166H268Q297 152 256 139Z"/>
 </svg>
}

function GroupLandscape(){
 return <svg className="group-landscape" viewBox="0 0 600 150" aria-hidden="true">
   <circle cx="327" cy="79" r="54" fill="#87dcff" opacity=".12"/>
   <circle cx="327" cy="79" r="37" fill="#a6ebff" opacity=".6"/>
   <path fill="#4779ba" d="M0 150 105 96 125 101 206 39 304 107 374 74 402 81 470 46 600 119V150Z"/>
   <path fill="#c2eaff" opacity=".86" d="m165 70 41-31 54 37-40-15-8 8-12-12z"/>
   <path fill="#285793" d="m0 150 120-23 77-34 48 7 48-21 76 33 77-52 34 21 120-48v117Z"/>
   <path fill="#113965" d="M0 150Q75 116 169 126T351 120 600 89V150Z"/>
   <path d="M167 138C312 135 202 118 314 111S416 100 437 68" fill="none" stroke="#93e8ff" strokeWidth="2" strokeDasharray="4 6" strokeLinecap="round"/>
   <path d="M437 63V25" stroke="white" strokeWidth="2"/>
   <path d="M438 25q9-4 17 0t16 0v16q-9 4-17 0t-16 0Z" fill="#57f1ce"/>
 </svg>
}
type Props={spaceName?:string; kind?:'family'|'group'; personalIds:Set<string>; addPersonal:(tx:Transaction)=>Promise<void>; onName:(name:string)=>void; sid:string; uid:string; account:Account; select:(id:string)=>void}

const monthName=(m:string)=>new Date(m+'-01T00:00').toLocaleDateString('en-IN',{month:'short',year:'numeric'})
const dayName=(d:string)=>d===today()?'Today':new Date(d+'T00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',year:'numeric'})
const signed=(n:number)=>n>0?'positive':n<0?'negative':'neutral'
function Balance({value}:{value:number}){
 return <strong className={signed(value)}><small>{value<0?'Owes':value>0?'Gets back':'Settled'}</small><Rolling text={money(Math.abs(value))}/></strong>
}

// Grow a panel out of the button that opened it, or shrink it back.
function zoom(panel:HTMLElement|null,button:HTMLElement|null,closing=false){
 if(!panel||!button||matchMedia('(prefers-reduced-motion:reduce)').matches)return
 const from=button.getBoundingClientRect(),to=panel.getBoundingClientRect()
 panel.style.transformOrigin=(from.left+from.width/2-to.left)+'px '+(from.top+from.height/2-to.top)+'px'
 const frames=[{transform:'scale(.06)',opacity:0},{opacity:1,offset:.45},{transform:'none',opacity:1}]
 return panel.animate(frames,closing?{duration:220,easing:'cubic-bezier(.4,0,1,1)',direction:'reverse',fill:'forwards'}
   :{duration:380,easing:'cubic-bezier(.2,.8,.2,1)'})
}

export default function SpaceBoard({spaceName,kind,sid,uid,account,select,onName,personalIds,addPersonal}:Props){
 const [board,setBoard]=useState<Board>()
 useEffect(()=>{if(board)onName(board.name)},[board,onName])
 const loaded=!!board
 const [settled,setSettled]=useState(false)
 useEffect(()=>{
   if(!loaded)return
   // Entrance animations play once, on the first load of this space.
   const timer=setTimeout(()=>setSettled(true),900)
   return ()=>clearTimeout(timer)
 },[loaded])
 const [reload,setReload]=useState(0)
 const [busy,setBusy]=useState(true)
 const [error,setError]=useState('')
 const [notice,setNotice]=useState('')
 const [view,setView]=useState<'overview'|'settle'|'reports'|'members'>('overview')
 const [dialog,setDialog]=useState<'edit'|'delete'|'invite'>()
 const panel=useRef<HTMLDivElement>(null)
 const membersButton=useRef<HTMLButtonElement>(null)
 const reportsButton=useRef<HTMLButtonElement>(null)
 const settleButton=useRef<HTMLButtonElement>(null)
 const origin={members:membersButton,reports:reportsButton,settle:settleButton,overview:null}[view]
 const returnFocus=useRef<HTMLButtonElement|null>(null)
 const closing=useRef(false)
 const [question,ask]=useConfirm()
 const activity=useRef<HTMLDivElement>(null)
 const moveRows=useRowMotion(activity)
 useLayoutEffect(()=>{
   if(!origin){
     returnFocus.current?.focus({preventScroll:true})
     returnFocus.current=null
     return
   }
   panel.current?.querySelector<HTMLButtonElement>('.sb-view button')?.focus({preventScroll:true})
   const animation=zoom(panel.current,origin.current)
   return ()=>animation?.cancel()
 },[origin])
 async function back(){
   if(closing.current)return
   closing.current=true
   const animation=origin?zoom(panel.current,origin.current,true):undefined
   await animation?.finished.catch(()=>{})
   returnFocus.current=origin?.current??null
   setView('overview');closing.current=false
   animation?.cancel()
 }
 const [editing,setEditing]=useState<Entry|'new'>()
 const [month,setMonth]=useState('')
 useLayoutEffect(()=>moveRows(),[moveRows,board,month,view])
 const scope=scopeFor(account.id,uid)
 const [offline,setOffline]=useState(!navigator.onLine)
 const [outbox,setOutbox]=useState<Queued[]>([])
 const [incoming,setIncoming]=useState(false)
 const quiet=useRef(false)
 const refresh=()=>{setBusy(true);setReload(n=>n+1)}
 useEffect(()=>{
   const changed=(e:Event)=>{
     const detail=(e as CustomEvent).detail
     if(detail.uid===uid&&(!detail.sid||detail.sid===sid))setIncoming(true)
   }
   const online=()=>{setOffline(false);setBusy(true);setReload(n=>n+1)}
   // A new load cancels any request the lost connection interrupted.
   const lost=()=>{setOffline(true);setReload(n=>n+1)}
   const poll=()=>{if(navigator.onLine&&!document.hidden)setIncoming(true)}
   const timer=setInterval(poll,60000)
   window.addEventListener('online',online)
   window.addEventListener('offline',lost)
   window.addEventListener('tf-space-change',changed)
   document.addEventListener('visibilitychange',poll)
   return ()=>{
     clearInterval(timer)
     window.removeEventListener('online',online)
     window.removeEventListener('offline',lost)
     window.removeEventListener('tf-space-change',changed)
     document.removeEventListener('visibilitychange',poll)
   }
 },[sid,uid])
 // Background updates leave the controls usable. They wait while a form is open.
 useEffect(()=>{
   if(!incoming||busy||editing||dialog||offline)return
   quiet.current=true
   setIncoming(false);setReload(n=>n+1)
 },[incoming,busy,editing,dialog,offline])
 useEffect(()=>{
   let active=true
   const background=quiet.current
   quiet.current=false
   if(!navigator.onLine){setOffline(true);setBusy(false);return}
   async function load(){
     setIncoming(false)
     const client=await shareClient(account,uid)
     // Entries saved offline by earlier versions are still waiting on this device.
     const sent=await flush(client,scope,uid,sid)
     const data=await loadBoard(client,sid,uid)
     const waiting=(await queued(scope)).filter(q=>q.sid===sid)
     const drafts=waiting.filter(q=>!data.entries.some(e=>e.id===q.draft.id))
       .map(q=>({...q.draft,author_id:uid,revision:0}))
     if(!active)return
     setOutbox(waiting)
     setBoard({...data,entries:[...drafts,...data.entries]})
     setError(sent?'':'Some entries are still pending. Check membership and split participants.')
   }
   void load().catch(e=>{
     if(!active)return
     if(!navigator.onLine){setOffline(true);return}
     if(e.code==='PGRST116'||e.message==='Access lost'){
       setBoard(undefined)
       setError('You no longer have access to this space, or it was deleted.')
     }else setError('We could not get the latest updates. Trying again automatically.')
   }).finally(()=>{if(active&&!background)setBusy(false)})
   return ()=>{active=false}
 },[account,uid,sid,reload,scope])
 const blocked=busy||!!outbox.length||incoming

 async function write(action:(client:Client)=>Promise<unknown>,exit=false){
   if(!navigator.onLine)return 'You’re offline. Your details are still here. Reconnect and save again.'
   if(busy)return 'Still loading. Please try again in a moment.'
   setBusy(true);setError('')
   try {
     await action(await shareClient(account,uid))
     if(exit){select('');return}
     refresh()
   } catch(e){
     const {message,code}=e as {message:string;code?:string}
     const problem=code==='PGRST204' ? 'The shared database needs its latest update before entries can be saved.'
       : message==='Recipient unavailable' || code==='23505'
       ? 'Check the account, existing invitations and saved entries before retrying.'
       : 'Could not confirm the change. Check your connection and the latest entries, then try again.'
     setError(problem);setBusy(false)
     return problem
   }
 }
 // The dialog stays open with its values when saving fails, so it shows the reason itself.
 async function copyToPersonal(entry:Queued['draft']){
   setNotice('')
   try{
     await addPersonal(personalCopy(entry,!!board?.group,uid))
     setNotice('Added to your personal transactions.')
   }catch{setNotice('Could not add this entry to Personal. Open it in Activity and try Add to Personal again.')}
 }
 async function saveEntry(draft:Queued['draft'],copy:boolean){
   setNotice('')
   const entry=editing
   const problem=await write(async c=>{
     if(entry==='new'||!entry)return c.from('space_transactions').insert({...draft,space_id:sid}).throwOnError()
     const {id,...changes}=draft
     return c.from('space_transactions').update(changes).eq('space_id',sid).eq('id',id)
       .eq('revision',entry.revision).select('id').single().throwOnError()
   })
   if(problem){setError('');throw Error(problem)}
   // The shared entry is already saved, so a failed copy is reported without retrying it.
   if(copy)await copyToPersonal(draft)
 }
 function manage(op:string,target='',level_name='member'){
   return write(async c=>c.rpc('space_manage',{sid,op,target,level_name}).throwOnError(),op==='leave'||op==='delete')
 }
 const entries=board?.entries.filter(e=>e.occurred_on.startsWith(month))??[]
 const group=board?board.group:kind==='group'
 const waiting=!board&&busy&&!offline
 const owner=board?.role==='owner'
 const manager=owner||board?.role==='admin'
 const person=(id:string)=>board?.people.find(p=>p.id===id)?.email??'Former member · '+id.slice(0,8)
 const shortName=(id:string)=>id===uid?'You':person(id).split('@')[0]
 const stats=new Map<string,{income:number;expense:number}>()
 function add(id:string,kind:'income'|'expense',n:number){
   const row=stats.get(id)??{income:0,expense:0}
   row[kind]+=n;stats.set(id,row)
 }
 for(const p of board?.people??[])add(p.id,'expense',0)
 let income=0,expense=0
 const categories=new Map<string,number>()
 for(const e of entries){
   if(e.kind==='income')income+=e.amount_paise
   else {
     expense+=e.amount_paise
     categories.set(e.category,(categories.get(e.category)??0)+e.amount_paise)
   }
   if(group){
     for(const [id,n] of Object.entries(e.paid))add(id,'income',n)
     for(const [id,n] of Object.entries(e.portions))add(id,'expense',n)
   }else add(e.author_id,e.kind,e.amount_paise)
 }
 const awaiting=board?.pending.filter(i=>i.approved===false)??[]
 const thisMonth=today().slice(0,7)
 const otherMonths=[...new Set(board?.entries.map(e=>e.occurred_on.slice(0,7)))].filter(m=>m!==thisMonth).sort().reverse()
 const days=new Map<string,Entry[]>()
 for(const e of entries)days.set(e.occurred_on,[...days.get(e.occurred_on)??[],e])
 const mine=stats.get(uid)??{income:0,expense:0}
 let outstanding:Map<string,number>|undefined
 if(board?.group && view==='overview' && !month){
   try { outstanding=settlement(board.entries,board.payments).balances }
   catch { /* The settlement panel handles unsupported balances. */ }
 }
 const net=outstanding ? outstanding.get(uid)??0 : mine.income-mine.expense
 const canAdd=!!board&&board.role!=='viewer'
 const spentShare=income?Math.round(expense/income*100):0
 const roles:Role[]=owner?['member','viewer','admin']:['member','viewer']
 return <>
   <section className={'sb '+(group?'group-board':'family-board')+(loaded&&!settled?' arriving':'')}>
    <div className="sb-head">
     <div className={'sb-identity '+(group?'group':'family')}>
      {(board||kind) && <span className="sp-icon" aria-hidden="true">{group?<Users/>:<House/>}</span>}
      <div><h2>{board?.name||spaceName||'Shared space'}</h2>
       <small>{board ? <>{group?'Group':'Family'} · <span className="capitalize">{board.role}</span>{offline?' · Offline':''}</> : offline?'Offline':kind?(group?'Group':'Family'):'Shared ledger'}</small></div>
      {board && !offline && <div className="sb-tools">
       {owner && <><button aria-label="Edit space" title="Edit space" disabled={busy} onClick={()=>setDialog('edit')}><Pencil size={17}/></button>
       <button aria-label="Delete space" title="Delete space" className="negative" disabled={busy} onClick={()=>setDialog('delete')}><Trash2 size={17}/></button></>}
       <button ref={membersButton} aria-label={(canAdd?'Add or view members':'View members')+(manager&&awaiting.length?', '+awaiting.length+' waiting for approval':'')}
         title={canAdd?'Add or view members':'View members'} aria-pressed={view==='members'} onClick={()=>view==='members'?void back():setView('members')}>
         {canAdd?<UserPlus size={18}/>:<Users size={18}/>}{manager&&awaiting.length>0&&<span className="sb-count" aria-hidden="true">{awaiting.length}</span>}</button>
      </div>}
     </div>
     {waiting && <ActionBones group={group}/>}
     {board && !offline && view!=='members' && <div className="sb-actions" inert={view!=='overview'}>
      {canAdd && <button className="sb-primary" disabled={busy} onClick={()=>setEditing('new')}>
       <Plus size={17}/>{group?'Add expense':'Add entry'}</button>}
      {group && <button ref={settleButton} onClick={()=>setView('settle')}><HandCoins size={17}/>Settle up</button>}
      <button ref={reportsButton} onClick={()=>setView('reports')}><ChartColumn size={17}/>Reports</button>
     </div>}
    </div>
    {error && !offline && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {offline && <div className="sb-card sb-empty" role="status">
      <WifiOff size={30} aria-hidden="true"/>
      <strong>You’re offline</strong>
      <p>Shared spaces need an internet connection so everyone sees the same entries. This space will open again as soon as you reconnect.</p>
      <p>Your Personal transactions still work offline.</p>
      <button onClick={()=>select('')}>Open Personal</button>
    </div>}
    {waiting && <SpaceSkeleton group={group} art={group?<GroupLandscape/>:<FamilyLandscape/>}/>}
    {!offline && !board && !busy && <div className="sb-retry"><button onClick={refresh}>Try again</button><button onClick={()=>select('')}>Open Personal</button></div>}
    {!offline && !!outbox.length && <details className="sb-card"><summary>{outbox.length} pending · Review offline entries</summary>
      {outbox.map(q=><div className="sb-line" key={q.draft.id}><span>{q.draft.note||q.draft.category} · {money(q.draft.amount_paise)}</span>
       <button disabled={busy} onClick={()=>ask({title:'Discard draft?',text:'It is removed from this device only. Shared entries are not deleted.',action:'Discard',
         run:async()=>{await discard(q);refresh()}})}>Discard draft</button></div>)}</details>}
    {board && !offline && <div className="sb-panel" ref={panel} key={view}>
     {view!=='overview' && <div className="sb-view">
       <button aria-label="Back to overview" title="Back to overview" onClick={()=>void back()}><ArrowLeft size={18}/></button>
       <h3>{view==='members'?'Members':view==='reports'?'Reports':'Settle up'}</h3>
     </div>}
     {view==='members' ? <SpaceMembers board={board} uid={uid} roles={roles} disabled={busy||!!outbox.length} add={()=>setDialog('invite')} manage={manage}/> : view==='settle' && group ? <Settlement people={board.people} entries={board.entries} person={person} uid={uid}
         disabled={blocked} viewer={board.role==='viewer'} payments={board.payments}
         respond={(pid,action,payee,amount)=>write(async c=>c.rpc('space_payment',{sid,pid,action,payee,amount}).throwOnError())}/>
     : view==='reports' ? <Reports group={board.group} manager={manager} entries={board.entries} person={person}
         budgets={board.budgets} disabled={busy}
         save={(month_start,amount)=>write(async c=>c.rpc('space_budget',{sid,month_start,amount}).throwOnError())}/>
     : <>
       <div className="sb-summary">
         {group ? <GroupLandscape/> : <FamilyLandscape/>}
         <div className="sb-total"><span><Wallet size={17}/>{group?'Total spent':'Net savings'}</span><strong><Rolling text={money(group?expense:income-expense)}/></strong></div>
         <div className="sb-period" role="group" aria-label="Period">
           <button aria-pressed={!month} onClick={()=>setMonth('')}>All time</button>
           <button aria-pressed={month===thisMonth} onClick={()=>setMonth(thisMonth)}>This month</button>
           {otherMonths.length>0 && <select aria-label="Filter month" className={month&&month!==thisMonth?'chosen':''} value={month===thisMonth?'':month} onChange={e=>setMonth(e.target.value)}>
             <option value="">Other</option>
             {otherMonths.map(m=><option key={m} value={m}>{monthName(m)}</option>)}
           </select>}
         </div>
         <dl>
           <div><dt>{group?'You paid':<><ArrowDownLeft size={16}/>Income</>}</dt><dd><Rolling text={money(group?mine.income:income)}/></dd></div>
           <div><dt>{group?'Your share':<><ArrowUpRight size={16}/>Expenses</>}</dt><dd><Rolling text={money(group?mine.expense:expense)}/></dd></div>
           {group && <div><dt>{outstanding ? net<0?'You owe':net>0?'You get back':'Settled' : 'Paid − share'}</dt>
             <dd className={net<0?'due':'credit'}><Rolling text={money(outstanding?Math.abs(net):net)}/></dd></div>}
           {!group && income>0 && <div className="sb-ratio">
             <dt>{spentShare}% of income spent</dt>
             <dd aria-hidden="true"><i style={{width:Math.min(spentShare,100)+'%'}}/></dd>
           </div>}
         </dl>
       </div>
       <div className="sb-columns">
         <div className="sb-card sb-activity"><div className="sb-card-head"><h3><ReceiptText size={18}/>Activity</h3>
             {entries.length>0 && <small>{entries.length} {entries.length===1?'entry':'entries'}</small>}</div>
           {!entries.length && <div className="sb-empty">
             <SpaceArt type={group?'group':'family'}/>
             <strong>{board.entries.length?'Nothing in '+monthName(month):'No entries yet'}</strong>
             <p>{board.entries.length?'Choose another period to see earlier activity.':canAdd
               ?(group?'Add a shared expense and the split is worked out for you.':'Add household income or a bill to start this ledger.')+' Your personal transactions stay separate.'
               :'Entries added by members will appear here.'}</p>
             {board.entries.length?<button onClick={()=>setMonth('')}>Show all time</button>
               :canAdd && <button disabled={busy} onClick={()=>setEditing('new')}>Add the first {group?'expense':'entry'}</button>}
           </div>}
           <div className="sb-days" ref={activity}>{[...days].sort(([a],[b])=>b.localeCompare(a)).map(([day,list])=><div className="sb-day" key={day}>
             <h4 data-row={day}><time dateTime={day}>{dayName(day)}</time>
               <span>{group?'Spent':'Net'} <b>{money(list.reduce((sum,e)=>sum+(group||e.kind==='income'?1:-1)*e.amount_paise,0))}</b></span>
             </h4>
             {list.map(e=><details key={e.id} data-row={e.id} onToggle={()=>moveRows(false)}>
               <summary className="sb-line">
                 <i className={'sb-direction '+(e.kind==='income'?'positive':'negative')}>{e.kind==='income'?<ArrowDownLeft size={19}/>:<ArrowUpRight size={19}/>}</i>
                 <span>{e.note||e.counterparty||e.category}<small>{e.note||e.counterparty?e.category+' · ':''}{shortName(e.author_id)}
                   {e.occurred_time && <time> · {displayTime(e.occurred_time)}</time>}
                   {!e.revision && <em>Pending sync</em>}</small></span>
                 <strong className={e.kind==='income'?'positive':'negative'}>{e.kind==='income'?'+':'−'}{money(e.amount_paise)}</strong>
                 <ChevronDown size={16} className="sb-chevron"/>
               </summary>
               <div className="sb-detail">
                 <dl>
                   <dt>Added by</dt><dd>{person(e.author_id)}</dd>
                   {e.counterparty && <><dt>{e.kind==='income'?'Received from':'Paid to'}</dt><dd>{e.counterparty}</dd></>}
                   {e.payment_mode && <><dt>Payment</dt><dd className="first-letter:uppercase">{e.payment_mode}</dd></>}
                   {e.reference_id && <><dt>Reference ID</dt><dd>{e.reference_id}</dd></>}
                   {group && <><dt>Split</dt><dd className="first-letter:uppercase">{e.method}</dd></>}
                 </dl>
                 {group && <div className="activity-split">
                   <strong>Member</strong><strong>Paid</strong><strong>Share</strong>
                   {Array.from(new Set([...Object.keys(e.paid),...Object.keys(e.portions)])).map(id=>
                     <div key={id}><span>{person(id)}</span><span>{money(e.paid[id]??0)}</span><span>{money(e.portions[id]??0)}</span></div>)}
                 </div>}
                 <div className="sb-row-actions">
                   {personalIds.has(e.id) ? <small className="sb-copied"><Check size={15}/>In Personal</small>
                     : personalAmount(e,group??false,uid)>0 && <button className="activity-copy" onClick={()=>copyToPersonal(e)}><Plus size={16}/>Add {group?'my share ':''}to Personal</button>}
                   {(manager||board.role==='member'&&e.author_id===uid) && <><button disabled={busy||!e.revision} onClick={()=>setEditing(e)}><Pencil size={15}/>Edit</button>
                   <button disabled={busy||!e.revision} className="negative" onClick={()=>ask({title:'Delete entry?',text:(e.note||e.counterparty||e.category)+' · '+money(e.amount_paise)+' will be deleted for everyone.',action:'Delete',busy:'Deleting…',
                     run:()=>write(async c=>
                       c.from('space_transactions').delete().eq('space_id',sid).eq('id',e.id).eq('revision',e.revision).select('id').single().throwOnError())})}><Trash2 size={15}/>Delete</button></>}</div>
               </div>
             </details>)}
           </div>)}</div>
         </div>
         <div className="sb-side">
           <div className="sb-card"><div className="sb-card-head"><h3><Users size={18}/>{group?(outstanding?'Member balances':'Paid and share'):'By member'}</h3>{!group && <small>Net savings</small>}</div>
             {group && !outstanding && <p>Paid minus share, before settlements.</p>}
             {[...stats].map(([id,v])=><div className="sb-line" key={id}>
               <i className="sb-avatar" aria-hidden="true">{person(id)[0]}</i>
               <span><b title={person(id)}>{person(id)}</b><small>{v.income||v.expense
                 ?(group?'Paid ':'Income ')+money(v.income)+' · '+(group?'Share ':'Spent ')+money(v.expense)
                 :'No activity'}</small></span>
               {outstanding ? <Balance value={outstanding.get(id)??0}/> :
                 <strong className={signed(v.income-v.expense)}><Rolling text={money(v.income-v.expense)}/></strong>}
             </div>)}
           </div>
           {categories.size>0 && <div className="sb-card"><div className="sb-card-head"><h3><ChartPie size={18}/>Spending by category</h3></div>
             {[...categories].sort((a,b)=>b[1]-a[1]).map(([category,n])=>
               <div className="sb-category" key={category}>
                 <div><span>{category}</span><small>{Math.round(n/expense*100)}%</small><strong><Rolling text={money(n)}/></strong></div>
                 <span className="sb-bar" role="meter" aria-label={category} aria-valuemin={0} aria-valuenow={n} aria-valuemax={expense}><i style={{width:n/expense*100+'%'}}/></span>
               </div>)}
           </div>}
         </div>
       </div>
     </>}
    </div>}
   </section>
   {question}
   {board && dialog==='invite' && !offline && <InviteDialog roles={roles} manager={manager} close={()=>setDialog(undefined)}
     invite={async(address,role)=>{
       setNotice('')
       const problem=await manage('invite',address,role)
       if(problem)setError('')
       else setNotice(manager?'Invitation sent to '+address+'.':'Request sent. '+address+' will be invited once the owner or an admin approves.')
       return problem
     }}/>}
   {board && (dialog==='edit'||dialog==='delete') && !offline && <SpaceDialog mode={dialog} name={board.name} close={()=>setDialog(undefined)}
     rename={async name=>{
       const problem=await write(async c=>c.from('spaces').update({name}).eq('id',sid).select('id').single().throwOnError())
       if(problem)setError('')
       return problem
     }}
     remove={async()=>{
       const problem=await manage('delete',board.name)
       if(problem)setError('')
       return problem
     }}/>}
   {board && editing && <SpaceEntry group={board.group} people={board.people} uid={uid} entry={editing==='new'?undefined:editing}
     spaceName={board.name} counterparties={board.entries.map(e=>e.counterparty??'')} categories={board.entries.map(e=>e.category)} inPersonal={editing!=='new'&&personalIds.has(editing.id)} close={()=>setEditing(undefined)} save={saveEntry}/>}
 </>
}

import { useEffect, useState, useRef } from 'react'
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, ChartColumn, Check, ChevronDown, HandCoins, House, Pencil, Plus, Trash2, UserPlus, Users, WifiOff } from 'lucide-react'
import type { Account, Transaction } from './storage'
import { shareClient } from './cloudShares'
import SpaceEntry from './SpaceEntry'
import SpaceDialog from './SpaceDialog'
import SpaceArt from './SpaceArt'
import { displayTime } from './ledgerFormat'
import { money, personalAmount, personalCopy, today, type Entry } from './spaceLedger'

import { discard,flush,loadBoard,queued,scopeFor,type Board,type Client,type Queued } from './spaceCache'
import { Reports,Settlement } from './FinancePanels'
type Props={spaceName?:string; personalIds:Set<string>; addPersonal:(tx:Transaction)=>Promise<void>; onName:(name:string)=>void; sid:string; uid:string; account:Account; select:(id:string)=>void}

const monthName=(m:string)=>new Date(m+'-01T00:00').toLocaleDateString('en-IN',{month:'short',year:'numeric'})
const dayName=(d:string)=>d===today()?'Today':new Date(d+'T00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',year:'numeric'})
const signed=(n:number)=>n>0?'positive':n<0?'negative':'neutral'

export default function SpaceBoard({spaceName,sid,uid,account,select,onName,personalIds,addPersonal}:Props){
 const [board,setBoard]=useState<Board>()
 useEffect(()=>{if(board)onName(board.name)},[board,onName])
 const [reload,setReload]=useState(0)
 const [busy,setBusy]=useState(true)
 const [error,setError]=useState('')
 const [notice,setNotice]=useState('')
 const [view,setView]=useState<'overview'|'settle'|'reports'|'members'>('overview')
 const [dialog,setDialog]=useState<'edit'|'delete'>()
 const [editing,setEditing]=useState<Entry|'new'>()
 const [month,setMonth]=useState('')
 const [email,setEmail]=useState('')
 const [role,setRole]=useState('member')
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
     setEmail('');refresh()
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
 const group=board?.group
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
 const canAdd=!!board&&board.role!=='viewer'
 const spentShare=income?Math.round(expense/income*100):0
 const roles= <><option value="member">Member</option><option value="viewer">Viewer</option>{owner&&<option value="admin">Admin</option>}</>
 return <>
   <section className="sb">
    <div className="sb-head">
     <div className={'sb-identity '+(group?'group':'family')}>
      {board && <span className="sp-icon" aria-hidden="true">{group?<Users/>:<House/>}</span>}
      <div><h2>{board?.name||spaceName||'Shared space'}</h2>
       <small>{board ? <>{group?'Group':'Family'} · <span className="capitalize">{board.role}</span> · {offline?'Offline':'Updates automatically'}</> : offline?'Offline':'Shared ledger'}</small></div>
      {board && !offline && <div className="sb-tools">
       {owner && <><button aria-label="Edit space" title="Edit space" disabled={busy} onClick={()=>setDialog('edit')}><Pencil size={17}/></button>
       <button aria-label="Delete space" title="Delete space" className="negative" disabled={busy} onClick={()=>setDialog('delete')}><Trash2 size={17}/></button></>}
       <button aria-label={(canAdd?'Add or view members':'View members')+(manager&&awaiting.length?', '+awaiting.length+' waiting for approval':'')}
         title={canAdd?'Add or view members':'View members'} aria-pressed={view==='members'} onClick={()=>setView(view==='members'?'overview':'members')}>
         {canAdd?<UserPlus size={18}/>:<Users size={18}/>}{manager&&awaiting.length>0&&<span className="sb-count" aria-hidden="true">{awaiting.length}</span>}</button>
      </div>}
     </div>
     {board && !offline && view==='overview' && <div className="sb-actions">
      {canAdd && <button className="sb-primary" disabled={busy} onClick={()=>setEditing('new')}>
       <Plus size={17}/>{group?'Add expense':'Add entry'}</button>}
      {group && <button onClick={()=>setView('settle')}><HandCoins size={17}/>Settle up</button>}
      <button onClick={()=>setView('reports')}><ChartColumn size={17}/>Reports</button>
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
    {!offline && !board && busy && <p role="status">Loading space…</p>}
    {!offline && !board && !busy && <div className="sb-retry"><button onClick={refresh}>Try again</button><button onClick={()=>select('')}>Open Personal</button></div>}
    {!offline && !!outbox.length && <details className="sb-card"><summary>{outbox.length} pending · Review offline entries</summary>
      {outbox.map(q=><div className="sb-line" key={q.draft.id}><span>{q.draft.note||q.draft.category} · {money(q.draft.amount_paise)}</span>
       <button disabled={busy} onClick={async()=>{
         if(confirm('Discard this local draft? This does not delete cloud entries.')){await discard(q);refresh()}
       }}>Discard draft</button></div>)}</details>}
    {board && !offline && <>
     {view!=='overview' && <div className="sb-view">
       <button aria-label="Back to overview" title="Back to overview" onClick={()=>setView('overview')}><ArrowLeft size={18}/></button>
       <h3>{view==='members'?'Members':view==='reports'?'Reports':'Settle up'}</h3>
     </div>}
     {view==='members' ? <fieldset disabled={busy||!!outbox.length} className="sb-columns">
       <div className="sb-card">
         <h3>{board.people.length} {board.people.length===1?'member':'members'}</h3>
         {board.people.map(p=><div className="sb-line" key={p.id}>
          <span>{p.email}{p.id===uid?' (you)':''}</span>
          {manager && p.role!=='owner' && (owner||p.role!=='admin') ? <>
            <select aria-label={'Role for '+p.email} value={p.role} onChange={e=>manage('role',p.id,e.target.value)}>{roles}</select>
            <button className="negative" onClick={()=>confirm('Remove '+p.email+'? Past entries will stay.')&&manage('remove',p.id)}>Remove</button>
          </>:<small>{p.role}</small>}
         </div>)}
         {!owner && <button className="negative" onClick={()=>confirm('Leave this space? You will lose access.')&&manage('leave')}>Leave space</button>}
       </div>
       {canAdd && <div className="sb-side">
        {manager && awaiting.length>0 && <div className="sb-card">
          <h3>Waiting for your approval</h3>
          {awaiting.map(i=><div className="sb-line" key={i.id}><span>{i.email}<small>Suggested by {i.inviter} · {i.role}</small></span>
            <button className="sb-primary" aria-label={'Approve '+i.email} onClick={()=>manage('approve',i.id)}>Approve</button>
            <button aria-label={'Decline '+i.email} onClick={()=>confirm('Decline the request to invite '+i.email+'?')&&manage('cancel',i.id)}>Decline</button></div>)}
        </div>}
        <div className="sb-card">
         <h3>Invite a member</h3>
         <p>{manager?'Invitations appear in Spaces for verified accounts.':'The owner or an admin approves your request before the invitation is sent.'} Members can see each other’s emails and the entire shared history.</p>
         <form onSubmit={async e=>{
           e.preventDefault();setNotice('')
           const address=email.trim()
           if(!await manage('invite',address,role))setNotice(manager?'Invitation sent to '+address+'.':'Request sent. '+address+' will be invited once the owner or an admin approves.')
         }}>
           <label>Account email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
           <div className="sb-between"><select aria-label="Invitation role" value={role} onChange={e=>setRole(e.target.value)}>{roles}</select>
             <button className="sb-primary">{manager?'Invite':'Request invite'}</button></div>
           <small>{role==='admin'?'Can edit all entries and manage members.':role==='viewer'?'Can view shared data only.':'Can add entries and edit their own.'}</small>
         </form>
         {board.pending.filter(i=>!manager||i.approved!==false).map(i=><div className="sb-line" key={i.id}><span>{i.email}<small>{i.approved===false?'Waiting for approval':'Invited'} · {i.role}</small></span>
           <button onClick={()=>manage('cancel',i.id)}>{i.approved===false?'Withdraw':'Revoke'}</button></div>)}
        </div>
       </div>}
 </fieldset> : view==='settle' && group ? <Settlement people={board.people} entries={board.entries} person={person} uid={uid}
         disabled={blocked} viewer={board.role==='viewer'} payments={board.payments}
         respond={(pid,action,payee,amount)=>write(async c=>c.rpc('space_payment',{sid,pid,action,payee,amount}).throwOnError())}/>
     : view==='reports' ? <Reports group={board.group} manager={manager} entries={board.entries} person={person}
         budgets={board.budgets} disabled={busy}
         save={(month_start,amount)=>write(async c=>c.rpc('space_budget',{sid,month_start,amount}).throwOnError())}/>
     : <>
       <div className="sb-summary">
         <div className="sb-total"><span>{group?'Total spent':'Net savings'}</span><strong>{money(group?expense:income-expense)}</strong></div>
         <div className="sb-period" role="group" aria-label="Period">
           <button aria-pressed={!month} onClick={()=>setMonth('')}>All time</button>
           <button aria-pressed={month===thisMonth} onClick={()=>setMonth(thisMonth)}>This month</button>
           {otherMonths.length>0 && <select aria-label="Filter month" className={month&&month!==thisMonth?'chosen':''} value={month===thisMonth?'':month} onChange={e=>setMonth(e.target.value)}>
             <option value="">Other</option>
             {otherMonths.map(m=><option key={m} value={m}>{monthName(m)}</option>)}
           </select>}
         </div>
         <dl>
           <div><dt>{group?'You paid':'Income'}</dt><dd>{money(group?mine.income:income)}</dd></div>
           <div><dt>{group?'Your share':'Expenses'}</dt><dd>{money(group?mine.expense:expense)}</dd></div>
           {!group && income>0 && <div className="sb-ratio">
             <dt>{spentShare}% of income spent</dt>
             <dd aria-hidden="true"><i style={{width:Math.min(spentShare,100)+'%'}}/></dd>
           </div>}
         </dl>
       </div>
       <div className="sb-columns">
         <div className="sb-card"><div className="sb-card-head"><h3>Activity</h3>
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
           {[...days].sort(([a],[b])=>b.localeCompare(a)).map(([day,list])=><div className="sb-day" key={day}>
             <h4>{dayName(day)}</h4>
             {list.map(e=><details key={e.id}>
               <summary className="sb-line">
                 <i className={'sb-direction '+(e.kind==='income'?'positive':'neutral')}>{e.kind==='income'?<ArrowDownLeft size={17}/>:<ArrowUpRight size={17}/>}</i>
                 <span>{e.note||e.counterparty||e.category}<small>{e.note||e.counterparty?e.category+' · ':''}{shortName(e.author_id)}{e.revision?'':' · Pending sync'}</small></span>
                 <strong className={e.kind==='income'?'positive':undefined}>{e.kind==='income'?'+':'−'}{money(e.amount_paise)}</strong>
                 <ChevronDown size={16} className="sb-chevron"/>
               </summary>
               <div className="sb-detail">
                 <p>{e.category}{group?' · '+e.method+' split':''} · Added by {person(e.author_id)}</p>
                   {e.counterparty && <p>{e.kind==='income'?'Received from':'Paid to'} {e.counterparty}</p>}
                   {(e.occurred_time||e.payment_mode) && <p className="first-letter:uppercase">{[e.occurred_time&&displayTime(e.occurred_time),e.payment_mode].filter(Boolean).join(' · ')}</p>}
                   {e.reference_id && <p>Reference ID {e.reference_id}</p>}
                 {group && Object.entries(e.paid).map(([id,v])=><p key={id}>{person(id)} paid {money(v)}</p>)}
                 {group && Object.entries(e.portions).map(([id,v])=><p key={id}>{person(id)} · Share {money(v)}</p>)}
                 <div className="sb-row-actions">
                   {personalIds.has(e.id) ? <small className="sb-copied"><Check size={15}/>In Personal</small>
                     : personalAmount(e,group??false,uid)>0 && <button onClick={()=>copyToPersonal(e)}>Add {group?'my share ':''}to Personal</button>}
                   {(manager||board.role==='member'&&e.author_id===uid) && <><button disabled={busy||!e.revision} onClick={()=>setEditing(e)}>Edit</button>
                   <button disabled={busy||!e.revision} className="negative" onClick={()=>confirm('Delete this shared entry for everyone?')&&write(async c=>
                     c.from('space_transactions').delete().eq('space_id',sid).eq('id',e.id).eq('revision',e.revision).select('id').single().throwOnError()
                   )}>Delete</button></>}</div>
               </div>
             </details>)}
           </div>)}
         </div>
         <div className="sb-side">
           <div className="sb-card"><div className="sb-card-head"><h3>{group?'Paid and share':'By member'}</h3></div>
             {group && <p>Positive balances are due back. Negative balances are owed.</p>}
             {[...stats].map(([id,v])=><div className="sb-line" key={id}>
               <i className="sb-avatar" aria-hidden="true">{person(id)[0]}</i>
               <span><b title={person(id)}>{person(id)}</b><small>{v.income||v.expense
                 ?(group?'Paid ':'Income ')+money(v.income)+' · '+(group?'Share ':'Spent ')+money(v.expense)
                 :'No activity'}</small></span>
               <strong className={signed(v.income-v.expense)}>{money(v.income-v.expense)}</strong>
             </div>)}
           </div>
           {categories.size>0 && <div className="sb-card"><div className="sb-card-head"><h3>Spending by category</h3></div>
             {[...categories].sort((a,b)=>b[1]-a[1]).map(([category,n])=>
               <div className="sb-category" key={category}>
                 <div><span>{category}</span><strong>{money(n)}</strong></div>
                 <progress aria-label={category} value={n} max={expense}/>
               </div>)}
           </div>}
         </div>
       </div>
     </>}
    </>}
   </section>
   {board && dialog && !offline && <SpaceDialog mode={dialog} name={board.name} close={()=>setDialog(undefined)}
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

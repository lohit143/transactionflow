import { useEffect, useState, useRef } from 'react'
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, ChevronDown, House, Plus, RefreshCw, Users } from 'lucide-react'
import type { Account } from './storage'
import { shareClient } from './cloudShares'
import SpaceEntry from './SpaceEntry'
import SpaceArt from './SpaceArt'
import { money, today, type Entry } from './spaceLedger'

import { autoSpace,cacheBoard,discard,enqueue,flush,forgetBoard,loadBoard,queued,scopeFor,snapshots,type Board,type Client,type Queued } from './spaceCache'
import { Reports,Settlement } from './FinancePanels'
type Props={onName:(name:string)=>void; sid:string; uid:string; account:Account; select:(id:string)=>void}

const monthName=(m:string)=>new Date(m+'-01T00:00').toLocaleDateString('en-IN',{month:'short',year:'numeric'})
const dayName=(d:string)=>d===today()?'Today':new Date(d+'T00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',year:'numeric'})
const signed=(n:number)=>n>0?'positive':n<0?'negative':'neutral'

export default function SpaceBoard({sid,uid,account,select,onName}:Props){
 const [board,setBoard]=useState<Board>()
 useEffect(()=>{if(board)onName(board.name)},[board,onName])
 const [reload,setReload]=useState(0)
 const [busy,setBusy]=useState(true)
 const [error,setError]=useState('')
 const [members,setMembers]=useState(false)
 const [editing,setEditing]=useState<Entry|'new'>()
 const [month,setMonth]=useState('')
 const [email,setEmail]=useState('')
 const [role,setRole]=useState('member')
 const [name,setName]=useState('')
 const scope=scopeFor(account.id,uid)
 const [auto,setAuto]=useState(()=>autoSpace(scope))
 const [tab,setTab]=useState('overview')
 const [offline,setOffline]=useState(!navigator.onLine)
 const [outbox,setOutbox]=useState<Queued[]>([])
 const [incoming,setIncoming]=useState(false)
 const sending=useRef(false)
 const refresh=()=>{setBusy(true);setReload(n=>n+1)}
 useEffect(()=>{
   const changed=(e:Event)=>{
     const detail=(e as CustomEvent).detail
     if(detail.uid===uid&&(!detail.sid||detail.sid===sid))setIncoming(true)
   }
   const online=()=>{setOffline(false);setIncoming(true)}
   // Replace any request the lost connection interrupted with the saved copy.
   const lost=()=>{setOffline(true);setBusy(true);setReload(n=>n+1)}
   const poll=()=>{if(auto&&navigator.onLine&&!document.hidden)setIncoming(true)}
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
 },[auto,sid,uid])
 useEffect(()=>{
   if(!auto||!incoming||busy||editing||offline||members)return
   setIncoming(false);setBusy(true);setReload(n=>n+1)
 },[auto,incoming,busy,editing,offline,members])
 useEffect(()=>{
   let active=true
   async function load(){
     setIncoming(false)
     const local=async()=> (await queued(scope)).filter(q=>q.sid===sid)
     let data:Board
     let warning=''
     if(!navigator.onLine){
       const saved=(await snapshots(scope)).find(s=>s.sid===sid)
       if(!saved)throw Error('No offline copy')
       data=saved.data
     }else{
       const client=await shareClient(account,uid)
       if(sending.current||autoSpace(scope)){
         if(!await flush(client,scope,uid,sid))warning='Some entries are still pending. Check membership and split participants.'
       }
       data=await loadBoard(client,sid,uid)
       if(active)await cacheBoard(scope,sid,data)
     }
     const waiting=await local()
     const drafts=waiting.filter(q=>!data.entries.some(e=>e.id===q.draft.id))
       .map(q=>({...q.draft,author_id:uid,revision:0}))
     if(!active)return
     setOutbox(waiting)
     setBoard({...data,entries:[...drafts,...data.entries]})
     setName(data.name);setError(warning)
   }
   void load().catch(async e=>{
     if(!active)return
     if(e.code==='PGRST116'||e.message==='Access lost')await forgetBoard(scope,sid)
     if(active){setBoard(undefined);setError('Cannot open this space. Check your connection and membership. Sign in online to reconnect.')}
   }).finally(()=>{if(active){setBusy(false);sending.current=false}})
   return ()=>{active=false}
 },[account,uid,sid,reload,scope])
 async function saveOffline(draft:Queued['draft']){
   setBusy(true)
   try{
     await enqueue({scope,sid,draft})
     setEditing(undefined);refresh()
   }catch{setBusy(false);setError('Could not save this entry offline. Check device storage.')}
 }
 const blocked=busy||offline||!!outbox.length||incoming

 async function write(action:(client:Client)=>Promise<unknown>,exit=false){
   if(busy)return
   setBusy(true);setError('')
   try {
     await action(await shareClient(account,uid))
     if(exit){await forgetBoard(scope,sid);select('');return}
     setEditing(undefined);setEmail('');refresh()
   } catch(e){
     const message=(e as Error).message
     setError(message==='Recipient unavailable' || (e as {code:string}).code==='23505'
       ? 'Check the account, existing invitations and saved entries before retrying.'
       : 'Could not confirm the change. Refresh to check access and the latest entries.')
     setBusy(false)
   }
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
    <button className="sb-back" onClick={()=>select('')}><ArrowLeft size={15}/>Personal</button>
    <div className="sb-head">
     <div className={'sb-identity '+(group?'group':'family')}>
      <span className="sp-icon" aria-hidden="true">{group?<Users/>:<House/>}</span>
      <div><h2>{board?.name??'Shared space'}</h2>
       <small>{board ? <>{group?'Group':'Family'} · <span className="capitalize">{board.role}</span>{offline?' · Offline copy':' · Shared ledger'}</> : 'Shared ledger'}</small></div>
     </div>
     <div className="sb-actions">
      <div className="sb-sync">
       <button disabled={busy||!!editing||offline} title="Sync space" onClick={()=>{sending.current=true;refresh()}}>
        <RefreshCw size={16} className={busy?'sb-spin':undefined}/><span>{busy?'Loading…':'Sync space'}</span>{incoming&&<i className="space-dot"/>}</button>
       <label title="Sync all spaces automatically"><span aria-hidden="true">Auto</span><input type="checkbox" role="switch" aria-label="Auto sync spaces" checked={auto} onChange={e=>{
         localStorage.setItem('tf.space.auto.'+scope,e.target.checked?'on':'off')
         setAuto(e.target.checked);if(e.target.checked)setIncoming(true)
       }}/></label>
      </div>
      {canAdd && !editing && !members && tab==='overview' && <button className="sb-primary" disabled={busy} onClick={()=>setEditing('new')}>
       <Plus size={17}/>{group?'Add expense':'Add entry'}</button>}
     </div>
    </div>
    {error && <p role="alert">{error}</p>}
    {incoming && !auto && <p role="status">Space updates available. Sync to see the latest balances.</p>}
    {offline && <p role="status">New entries stay on this device until synced. Go online to edit shared records or manage members.</p>}
    {!!outbox.length && <details className="sb-card"><summary>{outbox.length} pending · Review offline entries</summary>
      {outbox.map(q=><div className="sb-line" key={q.draft.id}><span>{q.draft.note||q.draft.category} · {money(q.draft.amount_paise)}</span>
       <button disabled={busy} onClick={async()=>{
         if(confirm('Discard this local draft? This does not delete cloud entries.')){await discard(q);refresh()}
       }}>Discard draft</button></div>)}</details>}
    {board && <>
     {!editing && <nav className="sb-nav" aria-label="Space sections">
       <button aria-pressed={!members&&tab==='overview'} onClick={()=>{setMembers(false);setTab('overview')}}>Overview</button>
       {group&&<button aria-pressed={!members&&tab==='settle'} onClick={()=>{setMembers(false);setTab('settle')}}>Settle up</button>}
       <button aria-pressed={!members&&tab==='reports'} onClick={()=>{setMembers(false);setTab('reports')}}>Reports</button>
       <button aria-pressed={members} onClick={()=>setMembers(true)}>Members ({board.people.length})</button>
     </nav>}
     {members ? <fieldset disabled={busy||offline||!!outbox.length} className="sb-columns">
       <div className="sb-card">
         <h3>Members</h3>
         {board.people.map(p=><div className="sb-line" key={p.id}>
          <span>{p.email}{p.id===uid?' (you)':''}</span>
          {manager && p.role!=='owner' && (owner||p.role!=='admin') ? <>
            <select aria-label={'Role for '+p.email} value={p.role} onChange={e=>manage('role',p.id,e.target.value)}>{roles}</select>
            <button className="negative" onClick={()=>confirm('Remove '+p.email+'? Past entries will stay.')&&manage('remove',p.id)}>Remove</button>
          </>:<small>{p.role}</small>}
         </div>)}
         {!owner && <button className="negative" onClick={()=>confirm('Leave this space? You will lose access.')&&manage('leave')}>Leave space</button>}
       </div>
       {manager && <div className="sb-card">
         <h3>Invite a member</h3>
         <p>Invitations appear in Spaces for verified accounts. Members can see each other’s emails and the entire shared history.</p>
         <form onSubmit={e=>{e.preventDefault();void manage('invite',email.trim(),role)}}>
           <label>Account email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
           <div className="sb-between"><select aria-label="Invitation role" value={role} onChange={e=>setRole(e.target.value)}>{roles}</select>
             <button className="sb-primary">Invite</button></div>
           <small>{role==='admin'?'Can edit all entries and manage members.':role==='viewer'?'Can view shared data only.':'Can add entries and edit their own.'}</small>
         </form>
         {board.pending.map(i=><div className="sb-line" key={i.id}><span>{i.email}<small>Pending · {i.role}</small></span>
           <button onClick={()=>manage('cancel',i.id)}>Revoke</button></div>)}
         {owner && <>
           <form onSubmit={e=>{e.preventDefault();void write(async c=>c.from('spaces').update({name:name.trim()}).eq('id',sid).select('id').single().throwOnError())}}>
            <label>Space name<input value={name} maxLength={60} onChange={e=>setName(e.target.value)}/></label>
            <button disabled={!name.trim()||name.trim()===board.name}>Rename</button>
           </form>
           <button className="negative" onClick={()=>{
             if(prompt('Permanently delete this space and all its shared entries for everyone? Type the space name to confirm.')===board.name)
               void manage('delete',board.name)
           }}>Delete space</button>
         </>}
       </div>}
     </fieldset> : editing ?
       <SpaceEntry group={board.group} people={board.people} uid={uid} entry={editing==='new'?undefined:editing}
        busy={busy} close={()=>{setEditing(undefined);setError('')}} save={draft=>editing==='new'&&!navigator.onLine?saveOffline(draft):write(async c=>{
          if(editing==='new')return c.from('space_transactions').insert({...draft,space_id:sid}).throwOnError()
          const {id,...changes}=draft
          return c.from('space_transactions').update(changes).eq('space_id',sid).eq('id',id)
           .eq('revision',editing.revision).select('id').single().throwOnError()
        })}/>
     : tab==='settle' && group ? <Settlement people={board.people} entries={board.entries} person={person} uid={uid}
         disabled={blocked} viewer={board.role==='viewer'} payments={board.payments}
         respond={(pid,action,payee,amount)=>write(async c=>c.rpc('space_payment',{sid,pid,action,payee,amount}).throwOnError())}/>
     : tab==='reports' ? <Reports group={board.group} manager={manager} entries={board.entries} person={person}
         budgets={board.budgets} disabled={busy||offline}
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
                 <span>{e.note||e.category}<small>{e.note?e.category+' · ':''}{shortName(e.author_id)}{e.revision?'':' · Pending sync'}</small></span>
                 <strong className={e.kind==='income'?'positive':undefined}>{e.kind==='income'?'+':'−'}{money(e.amount_paise)}</strong>
                 <ChevronDown size={16} className="sb-chevron"/>
               </summary>
               <div className="sb-detail">
                 <p>{e.category}{group?' · '+e.method+' split':''} · Added by {person(e.author_id)}</p>
                 {group && Object.entries(e.paid).map(([id,v])=><p key={id}>{person(id)} paid {money(v)}</p>)}
                 {group && Object.entries(e.portions).map(([id,v])=><p key={id}>{person(id)} · Share {money(v)}</p>)}
                 {(manager||board.role==='member'&&e.author_id===uid) && <div className="sb-row-actions">
                   <button disabled={busy||offline||!e.revision} onClick={()=>setEditing(e)}>Edit</button>
                   <button disabled={busy||offline||!e.revision} className="negative" onClick={()=>confirm('Delete this shared entry for everyone?')&&write(async c=>
                     c.from('space_transactions').delete().eq('space_id',sid).eq('id',e.id).eq('revision',e.revision).select('id').single().throwOnError()
                   )}>Delete</button></div>}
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
 </>
}

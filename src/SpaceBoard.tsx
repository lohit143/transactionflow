import { useEffect, useState, useRef } from 'react'
import { ArrowDownLeft, ArrowUpRight, Plus, RefreshCw, Users, Wallet } from 'lucide-react'
import type { Account } from './storage'
import { shareClient } from './cloudShares'
import Spaces from './Spaces'
import SpaceEntry from './SpaceEntry'
import { money, today, type Entry } from './spaceLedger'

import { autoSpace,cacheBoard,discard,enqueue,flush,forgetBoard,loadBoard,queued,scopeFor,snapshots,type Board,type Client,type Queued } from './spaceCache'
import { Reports,Settlement } from './FinancePanels'
type Props={sid:string; uid:string; account:Account; select:(id:string)=>void}

export default function SpaceBoard({sid,uid,account,select}:Props){
 const [board,setBoard]=useState<Board>()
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
   const lost=()=>setOffline(true)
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
 const roles= <><option value="member">Member</option><option value="viewer">Viewer</option>{owner&&<option value="admin">Admin</option>}</>
 return <>
   <div className="page-title">
     <div className="ledger-title"><h2>{board?.name??'Shared space'}</h2>
       <Spaces account={account} uid={uid} current={sid} select={select}/></div>
     <button onClick={()=>select('')}>Personal</button>
   </div>
   <section className="sb">
    {error && <p role="alert">{error}</p>}
    <div className="sb-between">
     <small>{board ? (group?'Group':'Family')+' · '+board.role+(offline?' · Offline copy':' · Shared ledger') : 'Shared ledger'}</small>
     <label className="sb-auto"><input type="checkbox" checked={auto} onChange={e=>{
       localStorage.setItem('tf.space.auto.'+scope,e.target.checked?'on':'off')
       setAuto(e.target.checked);if(e.target.checked)setIncoming(true)
     }}/>Auto sync spaces</label>
     <button disabled={busy||!!editing||offline} onClick={()=>{sending.current=true;refresh()}}>{incoming&&<span className="space-dot"/>}<RefreshCw size={15}/>{busy?'Loading…':'Sync space'}</button>
    </div>
    {incoming && !auto && <p role="status">Space updates available. Sync to see the latest balances.</p>}
    {offline && <p role="status">New entries stay on this device until synced. Go online to edit shared records or manage members.</p>}
    {!!outbox.length && <details className="sb-card"><summary>{outbox.length} pending · Review offline entries</summary>
      {outbox.map(q=><div className="sb-line" key={q.draft.id}><span>{q.draft.note||q.draft.category} · {money(q.draft.amount_paise)}</span>
       <button disabled={busy} onClick={async()=>{
         if(confirm('Discard this local draft? This does not delete cloud entries.')){await discard(q);refresh()}
       }}>Discard draft</button></div>)}</details>}
    {board && <>
     {!editing && <div className="sb-between">
       <div className="sb-tabs">
         <button aria-pressed={!members&&tab==='overview'} onClick={()=>{setMembers(false);setTab('overview')}}><Wallet size={16}/>Overview</button>
         {group&&<button aria-pressed={!members&&tab==='settle'} onClick={()=>{setMembers(false);setTab('settle')}}>Settle up</button>}
         <button aria-pressed={!members&&tab==='reports'} onClick={()=>{setMembers(false);setTab('reports')}}>Reports</button>
         <button aria-pressed={members} onClick={()=>setMembers(true)}><Users size={16}/>Members ({board.people.length})</button>
       </div>
       {!members && tab==='overview' && board.role!=='viewer' && <button className="sb-primary" disabled={busy} onClick={()=>setEditing('new')}>
         <Plus size={16}/>{group?'Add expense':'Add entry'}</button>}
     </div>}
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
       <div className="sb-between">
         <div className="sb-tabs">
           <button aria-pressed={!month} onClick={()=>setMonth('')}>All time</button>
           <button aria-pressed={month===today().slice(0,7)} onClick={()=>setMonth(today().slice(0,7))}>This month</button>
         </div>
         <input aria-label="Filter month" type="month" value={month} onChange={e=>setMonth(e.target.value)}/>
       </div>
       <div className="sb-summary">
         <div><span>{group?'Total spent':'Net savings'}</span><strong>{money(group?expense:income-expense)}</strong></div>
         <div><span>{group?'Expenses':'Income'}</span><strong>{group?entries.length:money(income)}</strong></div>
         <div><span>{group?'Members':'Expenses'}</span><strong>{group?board.people.length:money(expense)}</strong></div>
       </div>
       <div className="sb-columns">
         <div className="sb-card"><h3>Activity</h3>
           {!entries.length && <p>No entries for this period. Personal transactions stay separate.</p>}
           {entries.map(e=><details key={e.id}>
             <summary className="sb-line">
               {e.kind==='income'?<ArrowDownLeft className="positive"/>:<ArrowUpRight className="negative"/>}
               <span>{e.note||e.category}<small>{e.occurred_on} · {person(e.author_id)}</small></span>
               <strong className={e.kind==='income'?'positive':'negative'}>{e.kind==='income'?'+':'−'}{money(e.amount_paise)}</strong>
             </summary>
             <p>{e.category}{group?' · '+e.method+' split':''}</p>
             {group && Object.entries(e.paid).map(([id,v])=><p key={id}>{person(id)} paid {money(v)}</p>)}
             {group && Object.entries(e.portions).map(([id,v])=><p key={id}>{person(id)} · Share {money(v)}</p>)}
             {(manager||board.role==='member'&&e.author_id===uid) && <div className="flex">
               <button disabled={busy||offline||!e.revision} onClick={()=>setEditing(e)}>Edit</button>
               <button disabled={busy||offline||!e.revision} className="negative" onClick={()=>confirm('Delete this shared entry for everyone?')&&write(async c=>
                 c.from('space_transactions').delete().eq('space_id',sid).eq('id',e.id).eq('revision',e.revision).select('id').single().throwOnError()
               )}>Delete</button></div>}
           </details>)}
         </div>
         <div className="sb-card"><h3>{group?'Paid and share':'By member'}</h3>
           {group && <p>Positive balances are due back. Negative balances are owed.</p>}
           {[...stats].map(([id,v])=><div className="sb-line" key={id}>
             <span>{person(id)}<small>{group?'Paid':'Income'} {money(v.income)} · {group?'Share':'Spent'} {money(v.expense)}</small></span>
             <strong className={v.income>=v.expense?'positive':'negative'}>{money(v.income-v.expense)}</strong>
           </div>)}
           {categories.size>0 && <><h3 className="mt-4">Spending by category</h3>
             {[...categories].sort((a,b)=>b[1]-a[1]).map(([category,n])=>
               <div className="mt-3" key={category}>
                 <div className="sb-between"><span>{category}</span><strong>{money(n)}</strong></div>
                 <progress aria-label={category} className="w-full h-2 accent-blue-600" value={n} max={expense}/>
               </div>)}
           </>}
         </div>
       </div>
     </>}
    </>}
   </section>
 </>
}

import type { Entry,Person } from './spaceLedger'
import type { Budget,Payment } from './spaceFinance'
import type { shareClient } from './cloudShares'

export type Invite=Person&{approved?:boolean;inviter?:string}
export type Board={name:string;group:boolean;role:string;people:Person[];pending:Invite[];entries:Entry[];payments:Payment[];budgets:Budget[]}
export type Client=Awaited<ReturnType<typeof shareClient>>
type Draft=Omit<Entry,'author_id'|'revision'>
export type Queued={scope:string;sid:string;draft:Draft}
export const scopeFor=(account:string,uid:string)=>JSON.stringify([account,uid])

// Dedicated stores keep shared rows out of personal backups and ledger sync.
let connection:Promise<IDBDatabase>|undefined
function database(){
 return connection??=new Promise<IDBDatabase>((resolve,reject)=>{
   const req=indexedDB.open('transaction-flow-spaces',1)
   req.onupgradeneeded=()=>{
     for(const name of ['snapshots','queue'])
       req.result.createObjectStore(name).createIndex('scope','scope')
   }
   req.onsuccess=()=>{
     // Spaces are online only. Drop the shared copies earlier versions kept here,
     // but keep the queue until its entries reach the server.
     req.result.transaction('snapshots','readwrite').objectStore('snapshots').clear()
     resolve(req.result)
   }
   req.onerror=()=>reject(req.error)
 })
}
async function access<T>(store:string,write:boolean,request:(s:IDBObjectStore)=>IDBRequest){
 const db=await database()
 return new Promise<T>((resolve,reject)=>{
   const tx=db.transaction(store,write?'readwrite':'readonly')
   const req=request(tx.objectStore(store))
   tx.oncomplete=()=>resolve(req.result)
   tx.onabort=()=>reject(tx.error)
 })
}
export const queued=(scope:string)=>access<Queued[]>('queue',false,s=>s.index('scope').getAll(scope))
export const discard=(item:Queued)=>access('queue',true,s=>s.delete([item.scope,item.sid,item.draft.id]))

export async function flush(client:Client,scope:string,uid:string,sid?:string){
 if(navigator.locks)return navigator.locks.request('tf-space-'+scope,()=>send(client,scope,uid,sid))
 return send(client,scope,uid,sid)
}
async function send(client:Client,scope:string,uid:string,sid?:string){
 let failed=false
 for(const item of await queued(scope)){
   if(sid && item.sid!==sid)continue
   const {draft}=item
   const {error}=await client.from('space_transactions').insert({...draft,space_id:item.sid})
   if(error){
     if(error.code!=='23505'){ failed=true; continue }
     // An earlier request may have committed while the device lost its connection.
     const {data}=await client.from('space_transactions').select('author_id')
       .eq('space_id',item.sid).eq('id',draft.id).single()
     if(data?.author_id!==uid){failed=true;continue}
   }
   await discard(item)
 }
 return !failed
}

export async function loadBoard(client:Client,sid:string,uid:string):Promise<Board>{
 const space=await client.from('spaces').select('name,kind').eq('id',sid).single().throwOnError()
 const people:Person[]=(await client.rpc('space_people',{sid}).throwOnError()).data
 const role=people.find(p=>p.id===uid)?.role
 if(!role) throw Error('Access lost')
 const pending:Invite[]=role!=='viewer'?(await client.rpc('space_pending',{sid}).throwOnError()).data:[]
 async function pages<T>(table:string,order:string){
   const rows:T[]=[]
   for(;;){
     let query=client.from(table).select('*').eq('space_id',sid).order(order,{ascending:false})
     if(table!=='space_budgets')query=query.order('id')
     const {data}=await query.range(rows.length,rows.length+99).throwOnError()
     rows.push(...data as T[])
     if(data.length<100)return rows
   }
 }
 const [entries,payments,budgets]=await Promise.all([
   pages<Entry>('space_transactions','occurred_on'),
   space.data.kind==='group'?pages<Payment>('space_payments','created_at'):[],
   pages<Budget>('space_budgets','period')
 ])
 return {people,pending,role,entries,payments,budgets,group:space.data.kind==='group',name:space.data.name}
}

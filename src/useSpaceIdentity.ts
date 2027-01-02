import { useEffect,useState } from 'react'
import { forAccount,type Account } from './storage'
import { autoSpace,flush,queued,scopeFor } from './spaceCache'
import { shareClient } from './cloudShares'

export function useSpaceIdentity(account:Account|undefined,uid:string){
 const [cached,setCached]=useState<{owner:string;uid:string}>()
 useEffect(()=>{
   let active=true
   setCached(undefined)
   if(account&&!uid&&!navigator.onLine){
     void forAccount(account).identity().then(id=>{
       if(active&&typeof id==='string')setCached({owner:account.id,uid:id})
     }).catch(()=>{})
   }
   if(!account||!uid)return ()=>{active=false}
   const scope=scopeFor(account.id,uid)
   const owner=account
   let running=false
   async function resume(){
     if(running||!navigator.onLine||!autoSpace(scope))return
     running=true
     try{
       if(!(await queued(scope)).length||!active)return
       const client=await shareClient(owner,uid)
       if(!active)return
       await flush(client,scope,uid)
       if(active)window.dispatchEvent(new CustomEvent('tf-space-change',{detail:{uid}}))
     }catch{ /* queued items remain available for retry */ }
     finally{running=false}
   }
   void resume()
   window.addEventListener('online',resume)
   return ()=>{active=false;window.removeEventListener('online',resume)}
 },[account,uid])
 return uid||(cached && cached.owner===account?.id?cached.uid:'')
}

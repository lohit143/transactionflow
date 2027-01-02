import type {Entry} from './spaceLedger'

export type Payment={
 id:string; payer:string; recipient:string; amount_paise:number
 status:'pending'|'confirmed'|'declined'|'cancelled'; created_at:string; responded_at?:string
}
export type Budget={period:string;amount_paise:number}

export function settlement(entries:Entry[],payments:Payment[]) {
 const balances=new Map<string,number>()
 const add=(id:string,value:number)=>{
   const next=(balances.get(id)??0)+value
   if(!Number.isSafeInteger(next)) throw Error('Balance outside supported range')
   balances.set(id,next)
 }
 for(const e of entries){
   for(const [id,n] of Object.entries(e.paid))add(id,n)
   for(const [id,n] of Object.entries(e.portions))add(id,-n)
 }
 for(const p of payments){
   if(p.status!=='confirmed') continue
   add(p.payer,p.amount_paise)
   add(p.recipient,-p.amount_paise)
 }
 const order=(direction:number)=>Array.from(balances,([id,n])=>({id,n:n*direction}))
  .filter(x=>x.n>0).sort((a,b)=>b.n-a.n||a.id.localeCompare(b.id))
 const creditors=order(1)
 const transfers:{from:string;to:string;amount:number}[]=[]
 // Match exact pairs first, then clear at least one balance on every transfer.
 for(const d of order(-1)){
   while(d.n>0){
     const c=creditors.find(c=>c.n===d.n)??creditors.find(c=>c.n>0)
     if(!c)throw Error('Unbalanced expense')
     const amount=Math.min(c.n,d.n)
     transfers.push({from:d.id,to:c.id,amount})
     c.n-=amount;d.n-=amount
   }
 }
 if(creditors.some(c=>c.n))throw Error('Unbalanced expense')
 return {balances,transfers}
}

export function byMonth(entries:Entry[]){
 const result=new Map<string,{income:number;expense:number}>()
 for(const entry of entries){
   const key=entry.occurred_on.slice(0,7)
   const row=result.get(key)??{income:0,expense:0}
   row[entry.kind]+=entry.amount_paise
   result.set(key,row)
 }
 return [...result].sort(([a],[b])=>b.localeCompare(a))
}

export function exportReport(name:string,rows:(string|number)[][]){
 const quote=(v:string|number)=>{
   const safe=typeof v==='string' && /^\s*[=+@-]/.test(v)?"'"+v:String(v)
   return '"'+safe.replaceAll('"','""')+'"'
 }
 const csv=rows.map(r=>r.map(quote).join(',')).join('\r\n')
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}))
 a.download=name+'.csv'; a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

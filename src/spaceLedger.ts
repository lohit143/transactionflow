export type Person = { id:string; email:string; role:string }
export type Values = Record<string,number>
export type Method = 'equal'|'percent'|'shares'|'exact'
export type Entry = {
 id:string; author_id:string; kind:'income'|'expense'; note:string; category:string
 occurred_on:string; amount_paise:number; paid:Values; portions:Values; method:Method; revision:number
}
export const money = (n:number) => (n/100).toLocaleString('en-IN',{style:'currency',currency:'INR'})
export const today = () => {
 const now=new Date()
 return new Date(+now-now.getTimezoneOffset()*60000).toISOString().slice(0,10)
}
export function paise(text:string) {
 if (!/^\d{1,10}(\.\d{1,2})?$/.test(text)) return 0
 const [whole,fraction='']=text.split('.')
 return Number(whole)*100+Number(fraction.padEnd(2,'0'))
}

// Largest remainder rounding with a stable tie break independent of roster order.
export function allocate(total:number, method:Method, weights:Values):Values {
 const ids=Object.keys(weights).sort()
 if (!Number.isSafeInteger(total) || total<=0) throw Error('Enter an amount with up to two decimal places.')
 if (!ids.length) throw Error('Choose at least one participant.')
 const parts=ids.map(id=>method==='equal'?1:weights[id])
 if (parts.some(n=>!Number.isSafeInteger(n)||n<=0)) throw Error('Enter a positive value for each selected person.')
 const sum=parts.reduce((s,n)=>s+BigInt(n),0n)
 if (method==='exact' && sum!==BigInt(total)) throw Error('Amounts must add up to '+money(total)+'.')
 if (method==='percent' && sum!==10000n) throw Error('Percentages must add up to 100%.')
 const rows=ids.map((id,i)=>{
   const product=BigInt(total)*BigInt(parts[i])
   return {id,amount:Number(product/sum),rest:product%sum}
 }).sort((a,b)=>Number(b.rest-a.rest))
 const extra=total-rows.reduce((s,r)=>s+r.amount,0)
 return Object.fromEntries(rows.map((r,i)=>[r.id,r.amount+Number(i<extra)]))
}

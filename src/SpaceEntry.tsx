import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { allocate, money, paise, today, type Entry, type Method, type Person, type Values } from './spaceLedger'

type Inputs=Record<string,string>
type Props={
 group:boolean; people:Person[]; uid:string; entry?:Entry; busy:boolean
 close:()=>void; save:(draft:Omit<Entry,'author_id'|'revision'>)=>void
}
const decimal=(n:number)=>String(n/100)
const amounts=(values:Values)=>Object.fromEntries(Object.entries(values).map(([k,v])=>[k,decimal(v)]))
const parse=(values:Inputs)=>Object.fromEntries(Object.entries(values).map(([k,v])=>[k,paise(v)]))

export default function SpaceEntry({group,people,uid,entry,busy,close,save}:Props) {
 const [id]=useState(()=>entry?.id??crypto.randomUUID())
 const [kind,setKind]=useState(entry?.kind??'expense')
 const [amount,setAmount]=useState(entry?decimal(entry.amount_paise):'')
 const [category,setCategory]=useState(entry?.category??'')
 const [note,setNote]=useState(entry?.note??'')
 const [date,setDate]=useState(entry?.occurred_on??today())
 const [payer,setPayer]=useState(entry ? Object.keys(entry.paid).length===1?Object.keys(entry.paid)[0]:'' : uid)
 const [payments,setPayments]=useState<Inputs>(entry?amounts(entry.paid):{})
 // Reopen saved custom splits as exact amounts to preserve every paisa.
 const [method,setMethod]=useState<Method>(entry && entry.method!=='equal'?'exact':'equal')
 const [weights,setWeights]=useState<Inputs>(entry?amounts(entry.portions):Object.fromEntries(people.map(p=>[p.id,''])))
 const historical=group && entry && [...Object.keys(entry.paid),...Object.keys(entry.portions)].some(id=>!people.some(p=>p.id===id))
 const total=paise(amount)
 let paid:Values={}, portions:Values={}, issue=''
 try {
   if (!total) throw Error('Enter a positive amount with up to two decimal places.')
   if (historical && entry) {
     paid=entry.paid
     portions=entry.portions
   } else if (group) {
     portions=allocate(total,method,parse(weights))
     if (payer) paid={[payer]:total}
     else {
       try { paid=allocate(total,'exact',parse(payments)) }
       catch { throw Error('Payments must add up to '+money(total)+'.') }
     }
   }
 } catch(e) { issue=(e as Error).message }

 function rows(values:Inputs,update:(v:Inputs)=>void,label:string) {
   return people.map(p=><div className="allocation" key={p.id}>
     <label><input type="checkbox" checked={p.id in values} onChange={e=>{
       const next={...values}
       if(e.target.checked) next[p.id]=''
       else delete next[p.id]
       update(next)
     }}/>{p.email}</label>
     {p.id in values && (label==='equal' ? <strong>{portions[p.id]!==undefined && money(portions[p.id])}</strong> :
       <input inputMode="decimal" aria-label={label+' '+p.email} placeholder={label==='percent'?'%':label==='shares'?'Parts':'₹'}
        value={values[p.id]} onChange={e=>update({...values,[p.id]:e.target.value})}/>)}
   </div>)
 }
 return <form className="sb-card entry-form" onSubmit={e=>{
   e.preventDefault()
   if(!issue && !busy) save({id,kind,amount_paise:total,category:category.trim()||'Other',note:note.trim(),occurred_on:date,method:historical && entry?entry.method:method,paid,portions})
 }}>
   <div className="sb-between"><h3>{entry?'Edit entry':group?'New group expense':'New family entry'}</h3>
    <button type="button" aria-label="Cancel entry" disabled={busy} onClick={close}><X size={18}/></button></div>
   <fieldset disabled={busy}>
    {!group && <div className="sb-tabs">{(['expense','income'] as const).map(k=>
     <button key={k} type="button" aria-pressed={kind===k} onClick={()=>setKind(k)}>{k}</button>)}</div>}
    <div className="sb-grid">
     <label>Amount (₹)<input readOnly={!!historical} autoFocus required inputMode="decimal" value={amount} placeholder="0.00" onChange={e=>setAmount(e.target.value)}/></label>
     <label>Date<input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
     <label>Category<input list="space-categories" maxLength={50} placeholder="Other" value={category} onChange={e=>setCategory(e.target.value)}/></label>
     <datalist id="space-categories">{['Groceries','Housing','Travel','Food','Bills','Salary','Health','Other'].map(v=><option key={v}>{v}</option>)}</datalist>
     <label>Description<input maxLength={1000} placeholder="Add a note" value={note} onChange={e=>setNote(e.target.value)}/></label>
    </div>
    {historical && <p>This expense includes a former member. Its amount and split are locked.</p>}
    {group && !historical && <>
     {entry && entry.method!=='equal' && <small>Previous split shown as exact amounts to preserve rounding.</small>}
     <label>Paid by<select value={payer} onChange={e=>setPayer(e.target.value)}>
       {people.map(p=><option key={p.id} value={p.id}>{p.email}</option>)}
       <option value="">Multiple payers</option>
     </select></label>
     {!payer && rows(payments,setPayments,'Payment')}
     <div className="sb-between"><strong>Split between</strong>
       <select aria-label="Split method" value={method} onChange={e=>{
         setMethod(e.target.value as Method)
         setWeights(Object.fromEntries(Object.keys(weights).map(k=>[k,''])))
       }}>
         <option value="equal">Equally</option><option value="exact">Exact amounts</option>
         <option value="percent">Percentage</option><option value="shares">Shares</option>
       </select>
     </div>
     {rows(weights,setWeights,method)}
    </>}
    <div className="sb-between"><small aria-live="polite">{amount && issue || 'Visible to everyone in this space'}</small>
      <button className="sb-primary" disabled={!!issue}><Check size={16}/>Save entry</button>
    </div>
   </fieldset>
 </form>
}

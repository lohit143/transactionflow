import { useState } from 'react'
import TransactionForm from './TransactionForm'
import { allocate, money, paise, type Entry, type Method, type Person, type Values } from './spaceLedger'

type Inputs=Record<string,string>
type Props={
 group:boolean; people:Person[]; uid:string; entry?:Entry; spaceName:string; counterparties:string[]
 close:()=>void; inPersonal:boolean; save:(draft:Omit<Entry,'author_id'|'revision'>,copy:boolean)=>Promise<void>
}
const decimal=(n:number)=>String(n/100)
const amounts=(values:Values)=>Object.fromEntries(Object.entries(values).map(([k,v])=>[k,decimal(v)]))
const parse=(values:Inputs)=>Object.fromEntries(Object.entries(values).map(([k,v])=>[k,paise(v)]))
const categories=['Groceries','Housing','Travel','Food','Bills','Salary','Health','Other']

/** The personal transaction dialog, plus a category and, for groups, the split. */
export default function SpaceEntry({group,people,uid,entry,spaceName,counterparties,inPersonal,close,save}:Props) {
 const [id]=useState(()=>entry?.id??crypto.randomUUID())
 const [copy,setCopy]=useState(false)
 const [amount,setAmount]=useState(entry?decimal(entry.amount_paise):'')
 const [category,setCategory]=useState(entry?.category??'')
 const [payer,setPayer]=useState(entry ? Object.keys(entry.paid).length===1?Object.keys(entry.paid)[0]:'' : uid)
 const [payments,setPayments]=useState<Inputs>(entry?amounts(entry.paid):{})
 // Reopen saved custom splits as exact amounts to preserve every paisa.
 const [method,setMethod]=useState<Method>(entry && entry.method!=='equal'?'exact':'equal')
 const [weights,setWeights]=useState<Inputs>(entry?amounts(entry.portions):Object.fromEntries(people.map(p=>[p.id,''])))
 const historical=group && !!entry && [...Object.keys(entry.paid),...Object.keys(entry.portions)].some(id=>!people.some(p=>p.id===id))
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

 const share=portions[uid]??0
 const noShare=group && total>0 && !issue && !share

 function rows(values:Inputs,update:(v:Inputs)=>void,label:string) {
   return people.map(p=><div className="split-row" key={p.id}>
     <label><input type="checkbox" checked={p.id in values} onChange={e=>{
       const next={...values}
       if(e.target.checked) next[p.id]=''
       else delete next[p.id]
       update(next)
     }}/><span>{p.email}</span></label>
     {p.id in values && (label==='equal' ? <strong>{portions[p.id]!==undefined && money(portions[p.id])}</strong> :
       <input inputMode="decimal" aria-label={label+' '+p.email} placeholder={label==='percent'?'%':label==='shares'?'Parts':'₹'}
        value={values[p.id]} onChange={e=>update({...values,[p.id]:e.target.value})}/>)}
   </div>)
 }

 return <TransactionForm counterpartys={counterparties} onDismiss={close}
   title={entry?'Edit entry':group?'New expense':'New transaction'}
   submitLabel={entry?'Save changes':group?'Save expense':'Save transaction'}
   hint={'Visible to everyone in '+spaceName} issue={issue} onAmount={setAmount}
   expenseOnly={group} amountLocked={historical} maxLength={{party:200,remarks:1000}}
   initial={entry && {
     amount:decimal(entry.amount_paise),type:entry.kind==='income'?'credit':'debit',date:entry.occurred_on,
     time:entry.occurred_time??'',paymentMode:entry.payment_mode??'',counterparty:entry.counterparty??'',
     refId:entry.reference_id??'',remarks:entry.note
   }}
   onAddTransaction={tx=>save({
     id,kind:tx.type==='credit'?'income':'expense',amount_paise:total,category:category.trim()||'Other',
     note:tx.remarks??'',occurred_on:tx.date,occurred_time:tx.time,payment_mode:tx.paymentMode,
     counterparty:tx.counterparty??'',reference_id:tx.refId??'',
     method:historical && entry?entry.method:method,paid,portions
   },copy && !noShare)}
   footerOption={inPersonal ? <small className="copy-personal">Already in Personal. Changes here do not update that copy.</small> :
     <label className="copy-personal">
       <span>Also add to Personal<small>{noShare?'You have no share in this expense':group?(share?'Your share '+money(share):'Adds only your share'):'Only you can see this copy'}</small></span>
       <input type="checkbox" role="switch" aria-label="Also add to Personal" disabled={noShare} checked={copy && !noShare} onChange={e=>setCopy(e.target.checked)}/>
     </label>}>
   <div className={group?undefined:'space-category'}>
     <label htmlFor="category">Category</label>
     <input id="category" list="space-categories" maxLength={50} placeholder="Other" autoComplete="off" value={category} onChange={e=>setCategory(e.target.value)}/>
     <datalist id="space-categories">{categories.map(v=><option key={v}>{v}</option>)}</datalist>
   </div>
   {historical && <p className="split">This expense includes a former member. Its amount and split are locked.</p>}
   {group && !historical && <div className="split">
     <div className="split-options">
       <label>Paid by<select value={payer} onChange={e=>setPayer(e.target.value)}>
         {people.map(p=><option key={p.id} value={p.id}>{p.email}</option>)}
         <option value="">Multiple payers</option>
       </select></label>
       <label>Split between<select aria-label="Split method" value={method} onChange={e=>{
         setMethod(e.target.value as Method)
         setWeights(Object.fromEntries(Object.keys(weights).map(k=>[k,''])))
       }}>
         <option value="equal">Equally</option><option value="exact">Exact amounts</option>
         <option value="percent">Percentage</option><option value="shares">Shares</option>
       </select></label>
     </div>
     {!payer && <fieldset><legend>Payments</legend>{rows(payments,setPayments,'Payment')}</fieldset>}
     <fieldset><legend className={payer?'sr-only':undefined}>Shares</legend>{rows(weights,setWeights,method)}</fieldset>
     {entry && entry.method!=='equal' && <small>Previous split shown as exact amounts to preserve rounding.</small>}
     <p aria-live="polite" className="split-issue">{amount && total ? issue : ''}</p>
   </div>}
 </TransactionForm>
}

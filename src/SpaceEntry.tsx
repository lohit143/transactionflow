import { useState } from 'react'
import { Wallet, Users, ChevronDown } from 'lucide-react'
import TransactionForm from './TransactionForm'
import { allocate, money, paise, type Entry, type Person, type Values } from './spaceLedger'

type Inputs=Record<string,string>
type Props={
 group:boolean; people:Person[]; uid:string; entry?:Entry; spaceName:string; categories:string[]; counterparties:string[]
 close:()=>void; inPersonal:boolean; save:(draft:Omit<Entry,'author_id'|'revision'>,copy:boolean)=>Promise<void>
}
const decimal=(n:number)=>String(n/100)
const amounts=(values:Values)=>Object.fromEntries(Object.entries(values).map(([k,v])=>[k,decimal(v)]))
const parse=(values:Inputs)=>Object.fromEntries(Object.entries(values).map(([k,v])=>[k,paise(v)]))

/** The personal transaction dialog, plus the split for groups. */
export default function SpaceEntry({group,people,uid,entry,spaceName,counterparties,categories,inPersonal,close,save}:Props) {
 const [id]=useState(()=>entry?.id??crypto.randomUUID())
 const [copy,setCopy]=useState(false)
 const [amount,setAmount]=useState(entry?decimal(entry.amount_paise):'')
 const [payer,setPayer]=useState(entry ? Object.keys(entry.paid).length===1?Object.keys(entry.paid)[0]:'' : uid)
 const [payments,setPayments]=useState<Inputs>(entry?amounts(entry.paid):{})
 const [convert,setConvert]=useState(false)
 const custom=group && !!entry && entry.method!=='equal' && !convert
 const [weights,setWeights]=useState<Inputs>(entry?amounts(entry.portions):Object.fromEntries(people.map(p=>[p.id,''])))
 const historical=group && !!entry && [...Object.keys(entry.paid),...Object.keys(entry.portions)].some(id=>!people.some(p=>p.id===id))
 const total=paise(amount)
 let paid:Values={}, portions:Values={}, issue=''
 try {
   if (!total) throw Error('Enter a positive amount with up to two decimal places.')
   if ((historical || custom) && entry) {
     paid=entry.paid
     portions=entry.portions
   } else if (group) {
     portions=allocate(total,'equal',parse(weights))
     if (payer) paid={[payer]:total}
     else {
       try { paid=allocate(total,'exact',parse(payments)) }
       catch { throw Error('Payments must add up to '+money(total)+'.') }
     }
   }
 } catch(e) { issue=(e as Error).message }

 const share=portions[uid]??0
 const noShare=group && total>0 && !issue && !share
 const balance=(paid[uid]??0)-share
 function rows(values:Inputs,update:(v:Inputs)=>void,label:'Payment'|'equal') {
   return people.map(p=><div className="split-row" key={p.id}>
     <label><input type="checkbox" checked={p.id in values} onChange={e=>{
       const next={...values}
       if(e.target.checked) next[p.id]=''
       else delete next[p.id]
       update(next)
     }}/><span>{p.id===uid && <b>You · </b>}{p.email}</span></label>
     {p.id in values && label==='Payment' && <input inputMode="decimal" aria-label={label+' '+p.email} placeholder="₹"
        value={values[p.id]} onChange={e=>update({...values,[p.id]:e.target.value})}/>}
     {label==='equal' && portions[p.id]!==undefined && <strong>{money(portions[p.id])}</strong>}
   </div>)
 }

 return <TransactionForm counterpartys={counterparties} categories={categories} onDismiss={close}
   title={entry?'Edit entry':group?'New expense':'New transaction'}
   submitLabel={entry?'Save changes':group?'Save expense':'Save transaction'}
   hint={'Visible to everyone in '+spaceName} issue={issue} onAmount={setAmount}
   expenseOnly={group} amountLocked={historical||custom} maxLength={{party:200,remarks:1000}}
   initial={entry && {
     amount:decimal(entry.amount_paise),type:entry.kind==='income'?'credit':'debit',date:entry.occurred_on,
     time:entry.occurred_time??'',paymentMode:entry.payment_mode??'',counterparty:entry.counterparty??'',
     refId:entry.reference_id??'',remarks:entry.note,category:entry.category
   }}
   onAddTransaction={tx=>save({
     id,kind:tx.type==='credit'?'income':'expense',amount_paise:total,category:tx.category||'Other',
     note:tx.remarks??'',occurred_on:tx.date,occurred_time:tx.time,payment_mode:tx.paymentMode,
     counterparty:tx.counterparty??'',reference_id:tx.refId??'',
     method:(historical||custom) && entry?entry.method:'equal',paid,portions
   },copy && !noShare)}
   footerOption={inPersonal ? <small className="copy-personal">Already in Personal. Changes here do not update that copy.</small> :
     <label className="copy-personal">
       <span>Also add to Personal<small>{noShare?'You have no share in this expense':group?(share?'Your share '+money(share):'Adds only your share'):'Only you can see this copy'}</small></span>
       <input type="checkbox" role="switch" aria-label="Also add to Personal" disabled={noShare} checked={copy && !noShare} onChange={e=>setCopy(e.target.checked)}/>
     </label>}>
   {historical && <p className="split">This expense includes a former member. Its amount and split are locked.</p>}
   {custom && !historical && <div className="split">
     <p>This expense has a custom split. Keep it unchanged or switch to equal shares before editing the amount.</p>
     <button type="button" className="split-convert" onClick={()=>setConvert(true)}>Switch to equal shares</button>
   </div>}
   {group && !historical && !custom && <div className="split">
     <div className="split-step">
       <label htmlFor="expense-payer"><Wallet size={17}/>Who paid?</label>
       {payer ? <div className="payer-picker">
         <span aria-hidden="true">{people.find(p=>p.id===payer)?.email[0]?.toUpperCase()}</span>
         <select id="expense-payer" value={payer} onChange={e=>setPayer(e.target.value)}>
           {people.map(p=><option key={p.id} value={p.id}>{p.id===uid?'You · ':''}{p.email}</option>)}
         </select>
         <ChevronDown size={16} aria-hidden="true"/>
       </div> : <button id="expense-payer" type="button" className="split-convert" onClick={()=>setPayer(uid)}>Switch to one payer</button>}
     </div>
     {!payer && <fieldset><legend>Who contributed money? Enter the amount each paid.</legend>{rows(payments,setPayments,'Payment')}</fieldset>}
     <h3 className="split-heading"><Users size={17}/>Split equally</h3>
     <small>Select everyone who shares this expense.</small>
     <fieldset><legend className="sr-only">People sharing the cost</legend>
       <div className="split-count"><span>{Object.keys(weights).length} of {people.length} selected</span>
         {Object.keys(weights).length<people.length && <button type="button" onClick={()=>setWeights(Object.fromEntries(people.map(p=>[p.id,weights[p.id]??''])))}>Select all</button>}
       </div>
       {rows(weights,setWeights,'equal')}
     </fieldset>
     {total>0 && !issue && <div className="split-result" role="status">
       <span>You paid <b>{money(paid[uid]??0)}</b></span>
       <span>Your share <b>{money(share)}</b></span>
       <span>{balance>0?'You get back':balance<0?'You owe':'All settled'} <b>{money(Math.abs(balance))}</b></span>
     </div>}
     <p aria-live="polite" className="split-issue">{amount && total ? issue : ''}</p>
   </div>}
 </TransactionForm>
}

import { useState } from 'react'
import { Download, Pencil, Trash2 } from 'lucide-react'
import { useConfirm } from './useConfirm'
import { byMonth, exportReport, settlement, type Budget, type Payment } from './spaceFinance'
import { money, paise, today, type Entry, type Person } from './spaceLedger'

type Shared={entries:Entry[]; person:(id:string)=>string; disabled:boolean}
type SettlementProps=Shared & {
 uid:string; people:Person[]; payments:Payment[]; viewer:boolean
 respond:(pid:string,action:string,payee?:string,amount?:number)=>Promise<string|undefined>
}

export function Settlement({uid,people,entries,payments,person,disabled,viewer,respond}:SettlementProps){
 const [values,setValues]=useState<Record<string,string>>({})
 const [question,ask]=useConfirm()
 const pending=payments.some(p=>p.status==='pending')
 let plan
 try { plan=settlement(entries,payments) }
 catch { return <p role="alert">Cannot reconcile these balances. Check each expense before settling.</p> }
 const {balances,transfers}=plan
 const active=(id:string)=>people.some(p=>p.id===id)
 function download(){
   exportReport('settlement',[
     ['Payer','Recipient','Suggested INR'],
     ...transfers.map(t=>[person(t.from),person(t.to),t.amount/100]),
     [],['Payer','Recipient','Recorded INR','Status','Recorded at','Responded at'],
     ...payments.map(p=>[person(p.payer),person(p.recipient),p.amount_paise/100,p.status,p.created_at,p.responded_at??''])
   ])
 }
 return <div className="sb-columns">
   {question}
   <div className="sb-card">
     <div className="sb-between"><h3>Settle up</h3>
       <button onClick={download}><Download size={15}/>CSV</button></div>
     <p>All dates · Ask everyone to sync first. Other devices may have unsent expenses. Record payments made outside the app.</p>
     {disabled && <p>Sync your changes and go online before recording a payment.</p>}
     {pending && <p role="status">Waiting for receipt confirmation. Suggestions below include pending amounts. Resolve pending payments before paying again.</p>}
     {!transfers.length && !pending && <strong className="positive">{entries.length?'All settled':'No expenses yet'}</strong>}
     {transfers.map(t=>{
       const value=values[t.to]??String(t.amount/100)
       const valid=paise(value)>0 && paise(value)<=t.amount
       return <div className="sb-transfer" key={t.from+t.to}>
        <div className="sb-between"><span>{person(t.from)} → {person(t.to)}</span><strong>{money(t.amount)}</strong></div>
        {(!active(t.from)||!active(t.to)) ? <small>Reinvite the former member to record this payment.</small> :
         t.from===uid && !viewer && !pending && <form onSubmit={e=>{
           e.preventDefault()
           const id=crypto.randomUUID()
           if(valid && !disabled)ask({title:'Record payment?',text:'You already paid '+money(paise(value))+' to '+person(t.to)+'.',action:'Record',busy:'Recording…',safe:true,
             run:async()=>{
               const problem=await respond(id,'record',t.to,paise(value))
               if(!problem)setValues({})
               return problem
             }})
         }}>
           <label>Amount paid (₹)<input inputMode="decimal" value={value} onChange={e=>setValues({...values,[t.to]:e.target.value})}/></label>
           <button className="sb-primary" disabled={!valid||disabled}>Record payment</button>
         </form>}
       </div>
     })}
     <h3 className="mt-4">Outstanding balances</h3>
     {[...balances].map(([id,n])=><div className="sb-line" key={id}><span>{person(id)}</span>
       <strong className={n<0?'negative':'positive'}>{n<0?'Owes ':n>0?'Receives ':''}{money(Math.abs(n))}</strong></div>)}
   </div>
   <div className="sb-card"><h3>Payment history</h3>
     {!payments.length && <p>Payments and receipt confirmations will appear here.</p>}
     {payments.map(p=><div className="sb-transfer" key={p.id}>
       <div className="sb-between"><strong>{money(p.amount_paise)}</strong><span className="capitalize">{p.status}</span></div>
       <p>{person(p.payer)} → {person(p.recipient)}</p><small>{new Date(p.created_at).toLocaleString()}</small>
       {p.status==='pending' && <div className="sb-tabs">
        {p.recipient===uid && <>
          <button disabled={disabled} onClick={()=>ask({title:'Payment received?',text:'You received '+money(p.amount_paise)+' from '+person(p.payer)+'.',action:'Confirm',busy:'Confirming…',safe:true,run:()=>respond(p.id,'confirmed')})}>Confirm receipt</button>
          <button disabled={disabled} onClick={()=>respond(p.id,'declined')}>Decline</button></>}
        {p.payer===uid && <button disabled={disabled} onClick={()=>respond(p.id,'cancelled')}>Cancel payment</button>}
       </div>}
     </div>)}
   </div>
 </div>
}

type ReportProps=Shared & {group:boolean; manager:boolean;budgets:Budget[]; save:(date:string,amount:number)=>Promise<string|undefined>}
export function Reports({group,manager,entries,budgets,disabled,save,person}:ReportProps){
 const [month,setMonth]=useState(today().slice(0,7))
 const [amount,setAmount]=useState('')
 const [changing,setChanging]=useState(false)
 const [question,ask]=useConfirm()
 const period=month+'-01'
 const limit=budgets.find(b=>b.period===period)?.amount_paise??0
 const selected=entries.filter(e=>e.occurred_on.startsWith(month))
 const months=byMonth(entries)
 const annual=months.filter(([m])=>m.slice(0,4)===month.slice(0,4))
  .reduce((sum,[,v])=>({income:sum.income+v.income,expense:sum.expense+v.expense}),{income:0,expense:0})
 const spent=months.find(([m])=>m===month)?.[1].expense??0
 const parts=new Map<string,number>()
 for(const e of selected)if(e.kind==='expense')parts.set(e.category,(parts.get(e.category)??0)+e.amount_paise)
 function download(){
   exportReport('report-'+month,[
    ['Year','Income INR','Expenses INR','Net INR'],[month.slice(0,4),annual.income/100,annual.expense/100,(annual.income-annual.expense)/100],[],
    ['Month','Budget INR','Spent INR'],[month,limit?limit/100:'',spent/100],[],
    ['Date','Contributor','Type','Category','Remarks','Time','Payment mode','Paid to / Received from','Reference ID','Amount INR','Paid by (INR)','Shares (INR)'],
    ...selected.map(e=>[e.occurred_on,person(e.author_id),e.kind,e.category,e.note,e.occurred_time??'',e.payment_mode??'',e.counterparty??'',e.reference_id??'',e.amount_paise/100,
     ...[e.paid,e.portions].map(map=>Object.entries(map).map(([id,n])=>person(id)+' '+n/100).join(' | '))]),
    [],['Month','Income INR','Expenses INR','Net INR'],
    ...months.map(([m,row])=>[m,row.income/100,row.expense/100,(row.income-row.expense)/100])
   ])
 }
 return <div className="sb-columns">
  {question}
  <div className="sb-card"><div className="sb-between"><h3>Monthly budget</h3>
   <input aria-label="Report month" type="month" value={month} onChange={e=>{if(e.target.value){setMonth(e.target.value);setAmount('');setChanging(false)}}}/></div>
   <div className="budget-meter">
     <div className="budget-head"><p><strong>{money(spent)}</strong> spent {limit>0?'of '+money(limit):''}</p>
      {manager && limit>0 && !changing && <div className="sb-tools">
       <button type="button" aria-label="Update budget" title="Update budget" disabled={disabled} onClick={()=>{setAmount(String(limit/100));setChanging(true)}}><Pencil size={16}/></button>
       <button type="button" aria-label="Delete budget" title="Delete budget" className="negative" disabled={disabled} onClick={()=>ask({title:'Delete budget?',text:'The budget for this month is removed. Entries are not affected.',action:'Delete',busy:'Deleting…',run:()=>save(period,0)})}><Trash2 size={16}/></button>
      </div>}</div>
     {limit>0 && <><progress aria-label="Budget used" max={limit} value={spent}/>
       <p className={spent>limit?'negative':'positive'}>{money(Math.abs(limit-spent))} {spent>limit?'over budget':'remaining'} · {Math.round(spent/limit*100)}% used</p></>}
   </div>
   {manager && (!limit||changing) && <form className="budget-form" onSubmit={async e=>{
     e.preventDefault()
     if(paise(amount)&&!await save(period,paise(amount))){setAmount('');setChanging(false)}
   }}>
     <label>Budget (₹)<input value={amount} autoFocus={changing} placeholder="Monthly spending limit" inputMode="decimal" onChange={e=>setAmount(e.target.value)}/></label>
     {changing && <button type="button" disabled={disabled} onClick={()=>{setAmount('');setChanging(false)}}>Cancel</button>}
     <button disabled={disabled||!paise(amount)} className="sb-primary">{changing?'Update':'Save'}</button>
   </form>}
   <h3>Where it went</h3>
   {!spent && <p>No expenses this month.</p>}
   {[...parts].sort((a,b)=>b[1]-a[1]).map(([category,n])=><div className="sb-line" key={category}>
     <span>{category}</span><small>{Math.round(n/spent*100)}%</small><strong>{money(n)}</strong>
   </div>)}
  </div>
  <div className="sb-card">
   <div className="sb-between"><h3>Monthly trends</h3><button onClick={download}><Download size={16}/>Export CSV</button></div>
   <p>Includes the selected month’s entries, its year and all monthly totals. Settlements are excluded from spending.</p>
   <div className="budget-meter">
    <small>{month.slice(0,4)} · {group?'Total spending':'Net savings'}</small>
    <strong>{money(group?annual.expense:annual.income-annual.expense)}</strong>
    {!group && <small>Income {money(annual.income)} · Expenses {money(annual.expense)}</small>}
   </div>
   {months.map(([m,row])=><div className="sb-line" key={m}>
    <span>{m}<small>{!group && 'Income '+money(row.income)+' · '}Spent {money(row.expense)}</small></span>
    <strong>{group?money(row.expense):money(row.income-row.expense)}</strong>
   </div>)}
  </div>
 </div>
}

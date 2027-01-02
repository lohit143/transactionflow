import { useRef, useState, type CSSProperties } from 'react'
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Download, Pencil, Trash2, Wallet } from 'lucide-react'
import './reports.css'
import Rolling from './Rolling'
import { ArrowRight, Check, History, ReceiptText, Users, Info, ChartPie, ChartColumn } from 'lucide-react'
import './settlement.css'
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
 const mine=balances.get(uid)??0
 const name=(id:string)=>id===uid?'You':person(id)
 return <div className="sb-columns settlement">
   {question}
   <div className="settle-stack">
    <div className="settle-hero">
      <div><span><Wallet size={17}/>{mine<0?'You owe':mine>0?'You receive':'Your balance'}</span>
        <strong>{money(Math.abs(mine))}</strong>
        <small>All time · {entries.length} {entries.length===1?'expense':'expenses'}</small></div>
      <button onClick={download}><Download size={16}/>Export CSV</button>
    </div>
    <section className="sb-card">
     <h3><ArrowRight size={18}/>Who pays whom</h3>
     <p className="settle-note"><Info size={16}/>Sync everyone’s expenses first. Pay outside the app, then record it here.</p>
     {disabled && <p>Sync your changes and go online before recording a payment.</p>}
     {pending && <p role="status">These amounts include pending payments. Check payment history before paying again.</p>}
     {!transfers.length && !pending && <strong className="positive">{entries.length?'All settled':'No expenses yet'}</strong>}
     {transfers.map(t=>{
       const value=values[t.to]??String(t.amount/100)
       const valid=paise(value)>0 && paise(value)<=t.amount
       return <div className="settle-route" key={t.from+t.to}>
        <div className="settle-pair">
          <div><small>From</small><b>{name(t.from)}</b></div>
          <ArrowRight size={20}/>
          <div><small>To</small><b>{name(t.to)}</b></div>
        </div>
        <div className="sb-between"><small>Suggested amount</small><strong>{money(t.amount)}</strong></div>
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
           <button className="sb-primary" disabled={!valid||disabled}><Check size={17}/>Record payment</button>
           {!valid && <small className="negative">Enter more than ₹0 and up to {money(t.amount)}.</small>}
           {valid && paise(value)<t.amount && <small>{money(t.amount-paise(value))} left after confirmation</small>}
         </form>}
       </div>
     })}
    </section>
   </div>
   <div className="settle-stack">
    {!!balances.size && <section className="sb-card">
     <h3><Users size={18}/>Member balances</h3>
     {[...balances].map(([id,n])=><div className="settle-member" key={id}>
       <i className="sb-avatar" aria-hidden="true">{person(id)[0]}</i>
       <span>{person(id)}{id===uid && <small>You</small>}</span>
       <strong className={n<0?'negative':'positive'}>{n<0?'Owes ':n>0?'Receives ':'Settled '}{money(Math.abs(n))}</strong></div>)}
    </section>}
    <section className="sb-card"><h3><History size={18}/>Payment history</h3>
     {!payments.length && <div className="settle-empty"><ReceiptText size={28}/><b>No payments yet</b><small>Recorded payments and confirmations will appear here.</small></div>}
     {payments.map(p=><div className="sb-transfer" key={p.id}>
       <div className="sb-between"><strong>{money(p.amount_paise)}</strong><span className="capitalize" data-status={p.status}>{p.status}</span></div>
       <p>{person(p.payer)} → {person(p.recipient)}</p><small>{new Date(p.created_at).toLocaleString()}</small>
       {p.status==='pending' && <div className="sb-tabs">
        {p.recipient===uid && <>
          <button disabled={disabled} onClick={()=>ask({title:'Payment received?',text:'You received '+money(p.amount_paise)+' from '+person(p.payer)+'.',action:'Confirm',busy:'Confirming…',safe:true,run:()=>respond(p.id,'confirmed')})}>Confirm receipt</button>
          <button disabled={disabled} onClick={()=>respond(p.id,'declined')}>Decline</button></>}
        {p.payer===uid && <button disabled={disabled} onClick={()=>respond(p.id,'cancelled')}>Cancel payment</button>}
       </div>}
     </div>)}
    </section>
   </div>
 </div>
}

type ReportProps=Shared & {group:boolean; manager:boolean;budgets:Budget[]; save:(date:string,amount:number)=>Promise<string|undefined>}
export function Reports({group,manager,entries,budgets,disabled,save,person}:ReportProps){
 const [month,setMonth]=useState(today().slice(0,7))
 const picker=useRef<HTMLInputElement>(null)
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
 const monthLabel=(m:string)=>new Date(m+'-01T00:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'})
 function selectMonth(m:string){
   if(!m || m===month)return
   setMonth(m);setAmount('');setChanging(false)
 }
 const over=spent>limit
 const categories=[...parts].sort((a,b)=>b[1]-a[1])
 const colors=['#407dee','#12a88f','#9766df','#dd9132','#e36d84']
 const year=month.slice(0,4)
 const trend=Array.from({length:12},(_,index)=>{
   const key=year+'-'+String(index+1).padStart(2,'0')
   const row=months.find(([m])=>m===key)?.[1]
   return {key,amount:row?.expense??0,income:group?0:row?.income??0}
 })
 const peak=Math.max(1,...trend.map(item=>Math.max(item.amount,item.income)))
 const history=months.filter(([m])=>m!==month)
 const monthlyIncome=trend.find(item=>item.key===month)?.income??0
 return <div className={'sb-columns reports'+(group?' trip-report':' family-report')}>
  {question}
  <section className="sb-card"><div className="sb-between"><h3><Wallet size={18}/>Monthly budget</h3>
   <input ref={picker} aria-label="Report month" type="month" value={month} onChange={e=>selectMonth(e.target.value)}/></div>
   <div className="report-budget">
     <div className="budget-head"><div><small>{monthLabel(month)} · {group?selected.length+(selected.length===1?' expense':' expenses'):'Total spent'}</small><strong><Rolling text={money(spent)}/></strong></div>
      {manager && limit>0 && !changing && <div className="sb-tools">
       <button type="button" aria-label="Update budget" title="Update budget" disabled={disabled} onClick={()=>{setAmount(String(limit/100));setChanging(true)}}><Pencil size={16}/></button>
       <button type="button" aria-label="Delete budget" title="Delete budget" className="negative" disabled={disabled} onClick={()=>ask({title:'Delete budget?',text:'The budget for this month is removed. Entries are not affected.',action:'Delete',busy:'Deleting…',run:()=>save(period,0)})}><Trash2 size={16}/></button>
      </div>}</div>
     {limit>0 ? <>
       <div className="sb-between"><small>Budget {money(limit)}</small><b className={over?'negative':''}>{Math.round(spent/limit*100)}% used</b></div>
       <div className="report-track" aria-hidden="true"><i style={{width:Math.min(100,100*spent/limit)+'%',background:over?'var(--red)':'var(--green)'}}/></div>
       <p className={over?'negative':'positive'}>{money(Math.abs(limit-spent))} {over?'over budget':'remaining'}</p></> : <small>No budget set for this month</small>}
   </div>
   {manager && (!limit||changing) && <form className="budget-form" onSubmit={async e=>{
     e.preventDefault()
     if(paise(amount)&&!await save(period,paise(amount))){setAmount('');setChanging(false)}
   }}>
     <label>Budget (₹)<input value={amount} autoFocus={changing} placeholder="Monthly spending limit" inputMode="decimal" onChange={e=>setAmount(e.target.value)}/></label>
     {changing && <button type="button" disabled={disabled} onClick={()=>{setAmount('');setChanging(false)}}>Cancel</button>}
     <button disabled={disabled||!paise(amount)} className="sb-primary">{changing?'Update':'Save'}</button>
   </form>}
   <h3 className="report-breakdown"><ChartPie size={18}/>Spending by category</h3>
   {!spent && <p>No expenses this month.</p>}
   {categories.map(([category,n],index)=><div className="report-category" key={category}>
     <div className="sb-between"><span>{category}</span><small>{Math.round(n/spent*100)}%</small><b><Rolling text={money(n)}/></b></div>
     <div className="report-track" aria-hidden="true"><i style={{width:n/spent*100+'%',background:colors[index%colors.length]}}/></div>
   </div>)}
  </section>
  <section className="sb-card">
   <div className="sb-between"><h3><ChartColumn size={18}/>Monthly trends</h3><button onClick={download}><Download size={16}/>Export CSV</button></div>
   <div className="report-year">
    <small><Wallet size={16}/>{month.slice(0,4)} · {group?'Total spending':'Net savings'}</small>
    <strong><Rolling text={money(group?annual.expense:annual.income-annual.expense)}/></strong>
    {!group && <div><div><small><ArrowDownLeft size={16}/>Income</small><Rolling text={money(annual.income)}/></div>
      <div><small><ArrowUpRight size={16}/>Expenses</small><Rolling text={money(annual.expense)}/></div></div>}
    <section className="year-bars" aria-label={group?'Monthly spending':'Monthly income and expenses'}>
      {trend.map(({key,amount,income},index)=><button style={{'--bar-delay':index*35+'ms'} as CSSProperties} key={key} aria-pressed={key===month}
        aria-label={monthLabel(key)+(group?'':' income '+money(income))+' spent '+money(amount)}
        title={monthLabel(key)+(group?'':' · Income '+money(income))+' · Spent '+money(amount)}
        onClick={()=>selectMonth(key)}>
        <span>{!group && <i className="income-bar" style={{height:income?Math.max(3,income/peak*100)+'%':'0%'}}/>}
          <i style={{height:amount?Math.max(3,amount/peak*100)+'%':'0%'}}/></span>
        {monthLabel(key).slice(0,3)}
      </button>)}
    </section>
   </div>
   {group ? <p>Choose a month in the chart to see its expenses.</p> :
     <div className="month-readout" aria-live="polite"><span>{monthLabel(month)}<small>Income {money(monthlyIncome)} · Spent {money(spent)}</small></span>
       <b className={monthlyIncome<spent?'negative':'positive'}>{money(monthlyIncome-spent)}</b></div>}
   {!!history.length && <h4>Other months with activity</h4>}
   <div className="report-history">
    {history.map(([m,row])=><button key={m} aria-pressed={month===m} onClick={()=>{
      selectMonth(m)
      picker.current?.focus()
    }}>
     <span>{monthLabel(m)}{!group && <small>Income {money(row.income)} · Spent {money(row.expense)}</small>}</span>
     <b className={group?'':row.income<row.expense?'negative':'positive'}>{group?money(row.expense):money(row.income-row.expense)}</b>
     <ChevronRight size={16}/>
    </button>)}
   </div>
   <p>CSV includes entries for {monthLabel(month)}, annual totals for {month.slice(0,4)} and all monthly totals. Spending excludes settlements.</p>
  </section>
 </div>
}

import type { ReactNode } from 'react'
import { ChartPie, ReceiptText, Users, Wallet } from 'lucide-react'

const Bone=({w,h=12,round}:{w:number|string;h?:number;round?:boolean})=><i className={round?'bone round':'bone'} style={{width:w,height:h}}/>

// Hidden sample text, so the placeholder is exactly as tall as the real value.
const Value=({children}:{children:string})=><b className="bone bone-text">{children}</b>

export function ActionBones({group}:{group:boolean}){
  return <div className="sb-actions bone-actions" aria-hidden="true">
    {(group?[143,119,110]:[129,110]).map((w,i)=><Bone key={i} w={w} h={44}/>)}
  </div>
}

// Same cards and sizes as the loaded overview, so nothing jumps when the entries arrive.
export default function SpaceSkeleton({group,art}:{group:boolean;art:ReactNode}){
  return <div className="sb-skeleton">
    <p className="sr-only" role="status">Loading space…</p>
    <div className="sb-summary" aria-hidden="true">
      {art}
      <div className="sb-total"><span><Wallet size={17}/>{group?'Total spent':'Net savings'}</span><strong><Value>₹00,000</Value></strong></div>
      <div className="sb-period"><button disabled aria-pressed="true">All time</button><button disabled>This month</button></div>
      <dl>
        {(group?['You paid','Your share']:['Income','Expenses']).map(label=><div key={label}><dt>{label}</dt><dd><Value>₹0,000</Value></dd></div>)}
        {group?<div><dt><Value>You owe</Value></dt><dd><Value>₹0,000</Value></dd></div>
          :<div className="sb-ratio"><dt><Value>00% of income spent</Value></dt><dd/></div>}
      </dl>
    </div>
    <div className="sb-columns" aria-hidden="true">
      <div className="sb-card sb-activity">
        <div className="sb-card-head"><h3><ReceiptText size={18}/>Activity</h3><Bone w={70} h={26}/></div>
        <div className="sb-day">
          <h4><Bone w={58}/><Bone w={92}/></h4>
          {[[118,150],[84,126],[146,138],[102,118]].map(([name,meta],i)=><div className="bone-row" key={i}>
            <Bone w={38} h={38} round/><span><Bone w={name}/><Bone w={meta} h={10}/></span><Bone w={66} h={14}/>
          </div>)}
        </div>
      </div>
      <div className="sb-side">
        <div className="sb-card"><div className="sb-card-head"><h3><Users size={18}/>{group?'Member balances':'By member'}</h3></div>
          {[158,136].map(w=><div className="bone-row" key={w}>
            <Bone w={34} h={34} round/><span><Bone w={w}/><Bone w={w-26} h={10}/></span><Bone w={58} h={14}/>
          </div>)}
        </div>
        <div className="sb-card"><div className="sb-card-head"><h3><ChartPie size={18}/>Spending by category</h3></div>
          {[64,82].map(w=><div className="bone-category" key={w}><span><Bone w={w}/><Bone w={88}/></span><Bone w="100%" h={7}/></div>)}
        </div>
      </div>
    </div>
  </div>
}

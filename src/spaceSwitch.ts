import { flushSync } from 'react-dom'

// The chosen option's icon and name fly out of the switcher and become the header of what it opens.
const parts=['icon','name'] as const
let latest:ViewTransition|undefined

function tag(elements:(HTMLElement|SVGElement|null|undefined)[]){
  elements.forEach((el,i)=>{
    if(!el)return
    el.style.setProperty('view-transition-name','space-'+parts[i])
    // A stretched box would distort the text while it changes size.
    if(parts[i]==='name')el.style.setProperty('width','fit-content')
  })
  return ()=>elements.forEach(el=>{
    el?.style.removeProperty('view-transition-name')
    if(el&&parts[elements.indexOf(el)]==='name')el.style.removeProperty('width')
  })
}

export function switchFrom(row:HTMLElement,apply:()=>void){
  if(!document.startViewTransition||matchMedia('(prefers-reduced-motion:reduce)').matches)return false
  const root=document.documentElement
  latest?.skipTransition()
  const clearRow=tag([row.querySelector<HTMLElement>('.sp-icon'),row.querySelector<HTMLElement>('strong')])
  let clearHeader=()=>{}
  root.dataset.space='switching'
  const transition=latest=document.startViewTransition(()=>{
    flushSync(apply)
    clearRow()
    window.scrollTo(0,0)
    const header=document.querySelector('.sb-identity')
    // Personal has no space header, so its name lands on the switcher itself.
    clearHeader=header ? tag([header.querySelector<HTMLElement>('.sp-icon'),header.querySelector('h2')])
      : tag([document.querySelector<SVGElement>('.space-trigger svg'),document.querySelector<HTMLElement>('.space-trigger .sp-name')])
  })
  transition.ready.catch(()=>{})
  void transition.finished.finally(()=>{
    clearHeader()
    if(latest===transition){delete root.dataset.space;latest=undefined}
  })
  return true
}

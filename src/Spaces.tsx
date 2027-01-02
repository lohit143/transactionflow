import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, House, Layers3, LockKeyhole, Plus, Search, ShieldCheck, Users, X } from 'lucide-react'
import SpaceArt from './SpaceArt'
import { shareClient } from './cloudShares'
import type { Account } from './storage'
import './spaces.css'
import { queued, scopeFor } from './spaceCache'
import { switchFrom } from './spaceSwitch'

type Props = { account: Account; uid: string; currentName?:string; select:(id:string,name?:string,kind?:'family'|'group')=>void; current?:string }
type Space = {
  id: string
  name: string
  kind: 'family' | 'group'
  owner_id: string
  space_members: {role: string}[]
}

const phone=()=>matchMedia('(max-width:640px)').matches

export default function Spaces(props: Props) {
  const currentSpace=props.current
  const [open, setOpen] = useState(false)
  const [alert,setAlert]=useState(false)
  useEffect(()=>{
    if(!props.uid)return
    let active=true
    const check=async()=>{
      try{
        if((await queued(scopeFor(props.account.id,props.uid))).length && active)setAlert(true)
        if(!active||!navigator.onLine)return
        const client=await shareClient(props.account,props.uid)
        const {data}=await client.rpc('space_inbox')
        if(active&&data?.length)setAlert(true)
      }catch{ /* no cloud session */ }
    }
    void check()
    const changed=(e:Event)=>{
      const {uid,sid}=(e as CustomEvent).detail
      if(uid===props.uid && sid!==currentSpace)setAlert(true)
    }
    window.addEventListener('tf-space-change',changed)
    return ()=>{active=false;window.removeEventListener('tf-space-change',changed)}
  },[props.account,props.uid,currentSpace])
  const root=useRef<HTMLDivElement>(null)
  const trigger=useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    if(!open)return
    const dismiss=(event:Event)=>{
      if(!root.current?.contains(event.target as Node))setOpen(false)
    }
    document.addEventListener('pointerdown',dismiss)
    document.addEventListener('focusin',dismiss)
    return ()=>{
      document.removeEventListener('pointerdown',dismiss)
      document.removeEventListener('focusin',dismiss)
    }
  },[open])
  const [leaving,setLeaving]=useState(false)
  const timer=useRef(0)
  const [visit,setVisit]=useState(0)
  useEffect(()=>()=>clearTimeout(timer.current),[])
  const close=()=>{
    trigger.current?.focus()
    if(!phone()||matchMedia('(prefers-reduced-motion:reduce)').matches)return setOpen(false)
    // Let the sheet slide away before it is removed.
    setLeaving(true)
    clearTimeout(timer.current)
    timer.current=window.setTimeout(()=>{setOpen(false);setLeaving(false)},240)
  }
  const label=props.currentName || 'Personal'
  return <div ref={root} className="space-switch" onKeyDown={e=>{
    if(open && e.key==='Escape' && !e.defaultPrevented){e.preventDefault();close()}
  }}>
    <button ref={trigger} type="button" className="space-trigger" title={label}
      aria-label={'Spaces, '+label} aria-controls={open?'space-directory':undefined}
      aria-expanded={open} onClick={()=>{
        // A tap while the sheet is sliding away opens it again with a fresh list.
        clearTimeout(timer.current);setVisit(n=>n+1);setLeaving(false);setOpen(leaving||!open);setAlert(false)
      }}>
      <Layers3 size={13}/><span className="sp-name">{label}</span><ChevronDown size={14}/>
      {alert && <span className="space-dot" title="Space updates"/>}
    </button>
    {open && <div className={leaving?'space-layer leaving':'space-layer'}><div className="space-backdrop" onClick={close}/><Directory key={visit} {...props} close={close} hide={()=>{trigger.current?.focus({preventScroll:true});setOpen(false)}}/></div>}
  </div>
}

function Directory({account, uid, close, hide, select, current}: Props & {close:()=>void; hide:()=>void}) {
  const [invites,setInvites] = useState<{id:string;name:string;email:string;role:string}[]>([])
  function choose(row:HTMLElement,space?:Space) {
    const id=space?.id??''
    const open=()=>select(id,space?.name,space?.kind)
    // Choosing the space already on screen only closes the list.
    if(id===(current??'') || !switchFrom(row,()=>{hide();open()})){close();open()}
  }
  async function reply(invite:string, accepted:boolean) {
    setBusy(true)
    try {
      const client = await shareClient(account,uid)
      const result = await client.rpc('space_reply',{invite,accepted})
      if(result.error) throw result.error
      setReload(n=>n+1)
    } catch { setError('Could not respond. Refresh your invitations.'); setBusy(false) }
  }
  const ref = useRef<HTMLDivElement>(null)
  const listPane=useRef<HTMLDivElement>(null)
  const createPane=useRef<HTMLDivElement>(null)
  // Phones show the directory as a bottom sheet. Wider screens keep the dropdown.
  const [modal]=useState(phone)
  const [items, setItems] = useState<Space[]>([])
  const [kind, setKind] = useState<Space['kind']>('family')
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(!!uid)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [notice, setNotice] = useState('')
  const [id, setId] = useState('')
  const [query,setQuery]=useState('')
  const [online,setOnline]=useState(navigator.onLine)
  const input=useRef<HTMLInputElement>(null)
  const start=useRef<HTMLButtonElement>(null)
  const wasCreating=useRef(false)
  useEffect(()=>{
    const update=()=>{
      setOnline(navigator.onLine)
      if(!creating)setReload(n=>n+1)
    }
    window.addEventListener('online',update)
    window.addEventListener('offline',update)
    return ()=>{
      window.removeEventListener('online',update)
      window.removeEventListener('offline',update)
    }
  },[creating])
  // The sheet follows the height of the pane on show while the panes slide past each other.
  useLayoutEffect(()=>{
    const pane=(creating?createPane:listPane).current
    if(!modal||!pane)return
    const fit=()=>{if(ref.current)ref.current.style.height=pane.offsetHeight+'px'}
    fit()
    const observer=new ResizeObserver(fit)
    observer.observe(pane)
    return ()=>observer.disconnect()
  },[creating,modal])
  useEffect(()=>{
    if(creating)ref.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true})
    else if(wasCreating.current)start.current?.focus({preventScroll:true})
    // Focusing the search field on a phone would open the keyboard over the list.
    else if(modal)ref.current?.focus()
    else ref.current?.querySelector('input')?.focus()
    wasCreating.current=creating
  },[creating,modal])

  useEffect(() => {
    if (!uid) return
    let active = true
    async function load() {
      setBusy(true)
      setError('')
      try {
        if(!navigator.onLine){
          setInvites([])
          if(active){setItems([]);setNotice('You’re offline. Connect to the internet to open your shared spaces.')}
          return
        }
        const client = await shareClient(account, uid)
        setNotice(previous=>previous.startsWith('You’re offline')?'':previous)
        const {data, error} = await client.from('spaces')
          .select('id,name,kind,owner_id,space_members(role)')
          .eq('space_members.user_id', uid).order('created_at', {ascending:false})
        if (error) throw error
        const inbox = await client.rpc('space_inbox')
        if (inbox.error) throw inbox.error
        if (active) { setItems(data as Space[]); setInvites(inbox.data) }
      } catch {
        if (active) setError(navigator.onLine ? 'Shared spaces are unavailable. Your personal transactions are safe.' : 'Connect to the internet to view shared spaces.')
      } finally {
        if (active) setBusy(false)
      }
    }
    void load()
    return () => { active = false }
  }, [account, uid, reload])

  async function create() {
    if (!name.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      const client = await shareClient(account, uid)
      const {error} = await client.from('spaces').insert({id, name:name.trim(), kind})
      if (error && error.code !== '23505') throw error
      setCreating(false)
      setNotice(error ? 'Refreshing your spaces.' : 'Space created. Personal transactions stayed private.')
      setReload(n => n+1)
    } catch {
      setError('Could not confirm creation. Check your connection and try again.')
      setBusy(false)
    }
  }

  function back(){
    setCreating(false);setError('');setReload(n=>n+1)
  }
  const filtered=items.filter(s=>s.name.toLowerCase().includes(query.trim().toLowerCase()))
  const duplicate=items.some(s=>s.name.toLowerCase()===name.trim().toLowerCase())
  const family=kind==='family'
  const canCreate=uid && online && !error
  const status=busy?'Loading spaces…':notice
  const personal='personal'.includes(query.trim().toLowerCase())
  return <div ref={ref} id="space-directory" className={creating?'space-panel creating':'space-panel'}
    tabIndex={-1} role={modal?'dialog':undefined} aria-modal={modal||undefined} aria-label={modal?'Spaces':undefined}
    onKeyDown={e=>{
      if(modal && e.key==='Tab'){
        const stops=[...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)')].filter(el=>!el.closest('[inert]'))
        const edge=e.shiftKey?stops[0]:stops[stops.length-1]
        if(document.activeElement===edge || document.activeElement===e.currentTarget && e.shiftKey){
          e.preventDefault();(e.shiftKey?stops[stops.length-1]:stops[0])?.focus()
        }
      }
      if(creating && e.key==='Escape'){e.preventDefault();if(!busy)back()}
    }}>
    <div ref={listPane} className="sp-pane sp-list" inert={creating} aria-hidden={creating||undefined}>
      <div className="sp-title"><h2>Spaces</h2><button aria-label="Close spaces" onClick={close}><X size={18}/></button></div>
      <div className="sp-search"><Search size={15}/>
        <input type="search" aria-label="Find a space" placeholder="Search spaces" value={query}
          onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{
            const first=ref.current?.querySelector<HTMLButtonElement>('.space-row')
            if(e.key==='Enter')first?.click()
            if(e.key==='ArrowDown'){e.preventDefault();first?.focus()}
          }}/></div>
      <div className="sp-body">
        {personal && <button className="space-row" aria-current={!current} onClick={e=>choose(e.currentTarget)}>
          <span className="sp-icon"><LockKeyhole/></span>
          <span className="sp-copy"><strong>Personal</strong><small>Only you can see this ledger</small></span>
          {!current?<span className="sp-active"><Check size={14}/>Active</span>:<ChevronRight size={16}/>}
        </button>}
        {!query && !!invites.length && <h3>Invitations ({invites.length})</h3>}
        {!query && invites.map(i=><div key={i.id} className="invite-card">
          <strong>{i.name}</strong><small>{i.email} invited you as {i.role}. Members can see your email and shared entries.</small>
          <div className="flex"><button disabled={busy} onClick={()=>reply(i.id,true)}>Accept</button>
            <button disabled={busy} onClick={()=>reply(i.id,false)}>Decline</button></div>
        </div>)}
        {status && <p role="status">{status}</p>}
        {error && <p role="alert">{error}</p>}
        {!busy && !error && !personal && !filtered.length && <p role="status">No matching spaces. Try a different name.</p>}
        {filtered.map(s=><button className={'space-row '+s.kind} aria-current={s.id===current} onClick={e=>choose(e.currentTarget,s)} key={s.id}>
          <span className="sp-icon">{s.kind==='family'?<House/>:<Users/>}</span>
          <span className="sp-copy"><strong>{s.name}</strong>
            <small className="capitalize">{s.kind} · {s.owner_id===uid?'Owner':s.space_members[0]?.role}</small></span>
          {s.id===current?<span className="sp-active"><Check size={14}/>Active</span>:<ChevronRight size={17}/>}
        </button>)}
      </div>
      <div className="sp-foot">
        {canCreate ? <button ref={start} disabled={busy} className="space-primary" onClick={()=>{
          setId(crypto.randomUUID());setName('');setKind('family');setCreating(true);setNotice('');setQuery('')
        }}><Plus size={18}/>Create space</button> : error ?
        <button onClick={()=>setReload(n=>n+1)}>Try again</button> :
        <small>{uid?'You can create a space once you reconnect.':'Sign in to Sync to create or join a shared space.'}</small>}
      </div>
    </div>
    <div ref={createPane} className="sp-pane sp-create" inert={!creating} aria-hidden={!creating||undefined}>
    <div className="sp-banner">
      <SpaceArt type={kind}/>
      <button className="sp-close" aria-label="Close spaces" onClick={close}><X size={18}/></button>
      <button className="sp-back" type="button" disabled={busy} onClick={back}>
        <ArrowLeft size={15}/>Your spaces</button>
      <h2>Create a space</h2>
    </div>
    <form onSubmit={e=>{e.preventDefault();if(online)void create()}}>
      <div className="sp-body">
        <fieldset disabled={busy}>
          <legend>What will you track?</legend>
          <div className="sp-choice">
            {(['family','group'] as const).map(type=>
              <button className={type} key={type} type="button" aria-pressed={kind===type} onClick={()=>setKind(type)}>
                <span className="sp-icon">{type==='family'?<House/>:<Users/>}</span>
                <span className="sp-tick">{kind===type && <Check size={13} strokeWidth={3}/>}</span>
                <strong>{type==='family'?'Family':'Group'}</strong>
                <small>{type==='family'?'Track household income, bills and savings.':'Split expenses and settle up with friends.'}</small>
              </button>)}
          </div>
          <div className="sp-heading"><label htmlFor="sp-name">Space name</label><small>{name.length}/60</small></div>
          <input id="sp-name" ref={input} required maxLength={60} value={name} autoComplete="off"
            onChange={e=>setName(e.target.value)} placeholder={family?'e.g. Dhara family':'e.g. Darjeeling trip'}/>
          <div className="sp-examples">{!name.trim() ? (family?['Our home','Family budget']:['Weekend trip','Flatmates']).map(v=>
            <button key={v} type="button" onClick={()=>{setName(v);input.current?.focus()}}>{v}</button>) :
            <small role="status">{duplicate?'You already have a space with this name.':'You can invite people from Members after setup.'}</small>}</div>
        </fieldset>
        <div className="sp-info"><ShieldCheck size={18}/> <span>Only invited members can join. Your personal transactions stay private.</span></div>
        {!online && <p role="status">Reconnect to create this space. Your draft is still here.</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="sp-foot">
        <button type="button" disabled={busy} onClick={back}>Cancel</button>
        <button className="space-primary" disabled={!name.trim()||busy||!online}>{busy?'Creating…':'Create space'}<ArrowRight size={17}/></button>
      </div>
    </form>
    </div>
  </div>
}

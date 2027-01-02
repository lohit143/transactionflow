import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, House, Layers3, LockKeyhole, Plus, Search, ShieldCheck, Users, X } from 'lucide-react'
import SpaceArt from './SpaceArt'
import { shareClient } from './cloudShares'
import type { Account } from './storage'
import './spaces.css'
import { forgetBoard, queued, scopeFor, snapshots } from './spaceCache'

type Props = { account: Account; uid: string; select:(id:string)=>void; current?:string }
type Space = {
  id: string
  name: string
  kind: 'family' | 'group'
  owner_id: string
  space_members: {role: string}[]
}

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
  return <>
    <button className="space-trigger" aria-label={props.current ? 'Switch spaces' : 'Spaces, Personal'} aria-haspopup="dialog"
      aria-expanded={open} onClick={() => {setOpen(true);setAlert(false)}}>
      <Layers3 size={17}/> Spaces
      {!props.current && <span className="sp-personal">Personal</span>}
      {alert && <span className="space-dot" title="Space updates or pending sync"/>}
      <ChevronDown size={15}/>
    </button>
    {open && <Directory {...props} close={() => setOpen(false)}/>}
  </>
}

function Directory({account, uid, close, select, current}: Props & {close: () => void}) {
  const [invites,setInvites] = useState<{id:string;name:string;email:string;role:string}[]>([])
  function choose(id:string) { close(); select(id) }
  async function reply(invite:string, accepted:boolean) {
    setBusy(true)
    try {
      const client = await shareClient(account,uid)
      const result = await client.rpc('space_reply',{invite,accepted})
      if(result.error) throw result.error
      setReload(n=>n+1)
    } catch { setError('Could not respond. Refresh your invitations.'); setBusy(false) }
  }
  const ref = useRef<HTMLDialogElement>(null)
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
  useEffect(()=>{
    if(creating)ref.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
    else if(wasCreating.current)start.current?.focus()
    wasCreating.current=creating
  },[creating])
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  useEffect(() => {
    if (!uid) return
    let active = true
    async function load() {
      setBusy(true)
      setError('')
      try {
        const scope=scopeFor(account.id,uid)
        if(!navigator.onLine){
          setInvites([])
          const saved=await snapshots(scope)
          if(active){
            setItems(saved.map(({sid,data})=>({id:sid,name:data.name,kind:data.group?'group':'family',owner_id:'',space_members:[{role:data.role}]})))
            setNotice('Offline · Showing previously opened spaces on this device.')
          }
          return
        }
        const client = await shareClient(account, uid)
        setNotice(previous=>previous.startsWith('Offline')?'':previous)
        const {data, error} = await client.from('spaces')
          .select('id,name,kind,owner_id,space_members(role)')
          .eq('space_members.user_id', uid).order('created_at', {ascending:false})
        if (error) throw error
        const inbox = await client.rpc('space_inbox')
        if (inbox.error) throw inbox.error
        if(data.length<1000)for(const saved of await snapshots(scope)){
          if(!data.some(s=>s.id===saved.sid))await forgetBoard(scope,saved.sid)
        }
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
  return <dialog ref={ref} className="new-dialog space-panel" aria-labelledby="spaces-heading"
    onCancel={e=>{
      if(creating){e.preventDefault();if(!busy)back()}
      else close()
    }}>
    <div className="sp-banner">
      <SpaceArt type={creating?kind:'directory'}/>
      <button className="sp-close" aria-label="Close spaces" onClick={close}><X size={18}/></button>
      {creating ? <button className="sp-back" type="button" disabled={busy} onClick={back}>
        <ArrowLeft size={15}/>Your spaces</button> :
        <div className="sp-label"><Layers3 size={16}/>Transaction Flow</div>}
      <h2 id="spaces-heading">{creating?'Create a space':'Your spaces'}</h2>
    </div>
    {creating ? <form onSubmit={e=>{e.preventDefault();if(online)void create()}}>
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
    </form> : <>
      <div className="sp-body">
        <button className="space-row" aria-current={!current} onClick={()=>choose('')}>
          <span className="sp-icon"><LockKeyhole/></span>
          <span className="sp-copy"><strong>Personal</strong><small>Only you can see this ledger</small></span>
          {!current?<span className="sp-active"><Check size={14}/>Active</span>:<ChevronRight size={16}/>}
        </button>
        {!!invites.length && <h3>Invitations ({invites.length})</h3>}
        {invites.map(i=><div key={i.id} className="invite-card">
          <strong>{i.name}</strong><small>{i.email} invited you as {i.role}. Members can see your email and shared entries.</small>
          <div className="flex"><button disabled={busy} onClick={()=>reply(i.id,true)}>Accept</button>
            <button disabled={busy} onClick={()=>reply(i.id,false)}>Decline</button></div>
        </div>)}
        <div className="sp-heading"><h3>Shared spaces</h3>{!!items.length && <small>{items.length} total</small>}</div>
        {(items.length>4||query) && <div className="sp-search"><Search size={17}/>
          <input type="search" aria-label="Find a space" placeholder="Find a space" value={query} onChange={e=>setQuery(e.target.value)}/></div>}
        {status && <p role="status">{status}</p>}
        {error && <p role="alert">{error}</p>}
        {!busy && !items.length && !error && <div className="sp-empty">
          <div className="family"><span className="sp-icon"><House/></span><span><strong>Family</strong><small>Plan your household budget together.</small></span></div>
          <div className="group"><span className="sp-icon"><Users/></span><span><strong>Group</strong><small>Split costs for trips, rent or meals.</small></span></div>
        </div>}
        {!!items.length && !filtered.length && <p role="status">No matching spaces. Try a different name.</p>}
        {filtered.map(s=><button className={'space-row '+s.kind} aria-current={s.id===current} onClick={()=>choose(s.id)} key={s.id}>
          <span className="sp-icon">{s.kind==='family'?<House/>:<Users/>}</span>
          <span className="sp-copy"><strong>{s.name}</strong>
            <small className="capitalize">{s.kind} · {s.owner_id===uid?'Owner':s.space_members[0]?.role}</small></span>
          {s.id===current?<span className="sp-active"><Check size={14}/>Active</span>:<ChevronRight size={17}/>}
        </button>)}
      </div>
      <div className="sp-foot">
        {canCreate ? <button ref={start} disabled={busy} className="space-primary" onClick={()=>{
          setId(crypto.randomUUID());setName('');setKind('family');setCreating(true);setNotice('');setQuery('')
        }}><Plus size={18}/>New space</button> : error ?
        <button onClick={()=>setReload(n=>n+1)}>Try again</button> :
        <small>{uid?'Connect to the internet to create a space.':'Sign in to Sync to create or join a shared space.'}</small>}
      </div>
    </>}
  </dialog>
}

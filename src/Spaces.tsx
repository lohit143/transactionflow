import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, House, LockKeyhole, Plus, Users, X } from 'lucide-react'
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
      onClick={() => {setOpen(true);setAlert(false)}}>
      {alert && <span className="space-dot" title="Space updates or pending sync"/>}
      {props.current ? <><Users size={14}/> Spaces</> : <><LockKeyhole size={13}/> Personal</>} <ChevronDown size={14}/>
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
          const saved=await snapshots(scope)
          if(active){
            setItems(saved.map(({sid,data})=>({id:sid,name:data.name,kind:data.group?'group':'family',owner_id:'',space_members:[{role:data.role}]})))
            setNotice('Offline · Showing previously opened spaces on this device.')
          }
          return
        }
        const client = await shareClient(account, uid)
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

  return <dialog ref={ref} className="new-dialog space-panel" aria-labelledby="spaces-heading"
    onCancel={close}>
    <div className="flex items-center justify-between">
      <h2 id="spaces-heading">{creating ? 'Create a space' : 'Your spaces'}</h2>
      <button aria-label="Close spaces" onClick={close}><X size={19}/></button>
    </div>
    {creating ? <form onSubmit={e => {e.preventDefault(); void create()}}>
      <fieldset disabled={busy}>
        <legend>Space type</legend>
        <div className="grid grid-cols-2 gap-2">
          {(['family','group'] as const).map(type =>
            <button key={type} type="button" aria-pressed={kind===type} onClick={() => setKind(type)}>
              {type==='family' ? <House/> : <Users/>}
              <strong>{type==='family' ? 'Family' : 'Group'}</strong>
              <small>{type==='family' ? 'Household finances' : 'Trips and shared costs'}</small>
            </button>)}
        </div>
        <label>Space name
          <input required maxLength={60} value={name} onChange={e => setName(e.target.value)}
            placeholder={kind==='family' ? 'e.g. Dhara family' : 'e.g. Darjeeling trip'}/>
        </label>
      </fieldset>
      <p>Shared spaces use the cloud. Your personal transactions stay separate.</p>
      <div className="flex gap-3">
        <button type="button" disabled={busy} onClick={() => {setCreating(false);setError('');setReload(n=>n+1)}}>Cancel</button>
        <button className="space-primary" disabled={!name.trim() || busy}>{busy ? 'Creating…' : 'Create space'}</button>
      </div>
    </form> : <>
      <button className="space-row" aria-current={!current} onClick={()=>choose('')}>
        <LockKeyhole/><span>Personal<small>Only you can see this ledger</small></span>{!current && <Check/>}
      </button>
      {invites.length>0 && <h3>Invitations</h3>}
      {invites.map(i=><div key={i.id} className="invite-card">
        <strong>{i.name}</strong><small>{i.email} invited you as {i.role}. Members can see your email and shared entries.</small>
        <div className="flex"><button disabled={busy} onClick={()=>reply(i.id,true)}>Accept</button>
        <button disabled={busy} onClick={()=>reply(i.id,false)}>Decline</button></div>
      </div>)}
      <h3>Shared spaces</h3>
      <p role="status">{!uid ? 'Sign in to Sync to access family and group spaces.' : busy ? 'Loading spaces…' :
        notice || (items.length ? 'Choose a space to open its ledger.' : 'Create a separate space for your household or a trip.')}</p>
      {items.map(s => <button className="space-row" aria-current={s.id===current} onClick={()=>choose(s.id)} key={s.id}>
        {s.kind==='family' ? <House/> : <Users/>}
        <span>{s.name}<small className="capitalize">{s.kind}</small></span>
        <small className="capitalize">{s.owner_id===uid ? 'Owner' : s.space_members[0]?.role}</small>
      </button>)}
      {uid && navigator.onLine && !busy && (error ? <button onClick={() => setReload(n=>n+1)}>Try again</button> :
        <button className="space-primary" onClick={() => {
          setId(crypto.randomUUID());setName('');setCreating(true);setNotice('')
        }}><Plus size={17}/>New space</button>)}
    </>}
    {error && <p role="alert">{error}</p>}
  </dialog>
}

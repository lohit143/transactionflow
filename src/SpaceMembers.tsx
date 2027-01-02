import { useState } from 'react'
import { ChevronDown, Crown, Eye, LogOut, Mail, Pencil, Search, ShieldCheck, UserMinus, UserPlus, Users, X } from 'lucide-react'
import { useConfirm } from './useConfirm'
import type { Board } from './spaceCache'
import { roleHelp, roleNames, type Role } from './spaceRoles'

type Props = {
  board: Board
  uid: string
  roles: Role[]
  disabled: boolean
  add: () => void
  manage: (op: string, target?: string, role?: string) => Promise<string | undefined>
}

export default function SpaceMembers({ board, uid, roles, disabled, add, manage }: Props) {
  const [changing, setChanging] = useState('')
  const [question, ask] = useConfirm()
  const owner = board.role === 'owner'
  const manager = owner || board.role === 'admin'
  const awaiting = manager ? board.pending.filter(i => i.approved === false) : []
  const sent = board.pending.filter(i => !manager || i.approved !== false)
  const count = board.people.length
  const [query,setQuery] = useState('')
  const searchable = count > 5
  const people = board.people.filter(p => !searchable || p.email.toLowerCase().includes(query.trim().toLowerCase()))
  return <>{question}<fieldset disabled={disabled} className="sb-members" onKeyDown={e=>{
    if(e.key==='Escape' && changing){
      e.currentTarget.querySelector<HTMLButtonElement>('.member-role[aria-expanded=true]')?.focus()
      setChanging('')
    }
  }}>
    <div className="sb-card roster">
      <div className="sb-card-head"><h3><Users size={19}/>{count} {count === 1 ? 'member' : 'members'}</h3>
        {board.role !== 'viewer' && <button className="sb-primary" onClick={add}><UserPlus size={17}/>Add new</button>}</div>
      {searchable && <label className="member-search"><Search size={16}/>
        <input type="search" aria-label="Search members" placeholder="Search by email" value={query}
          onChange={e=>{setQuery(e.target.value);setChanging('')}}/></label>}
      {!people.length && <p role="status">No members match this email.</p>}
      {people.map(p => {
        const editable = manager && p.role !== 'owner' && (owner || p.role !== 'admin')
        const open = editable && changing === p.id
        return <div className="member-row" key={p.id}>
          <span className="member-avatar" aria-hidden="true" data-role={p.role}>{p.email.slice(0,1).toUpperCase()}</span>
          <div className="member-email">{p.email}{p.id===uid && <em>You</em>}</div>
          {editable ? <button className="member-role" aria-label={'Role for ' + p.email + ', ' + roleNames[p.role]} aria-expanded={open}
            onClick={() => setChanging(open ? '' : p.id)}>{roleNames[p.role]}<ChevronDown size={15}/></button>
            : <span className="member-role">{p.role==='owner' && <Crown size={15}/>}{roleNames[p.role]}</span>}
          {editable && <div className="sb-tools"><button className="negative" aria-label={'Remove ' + p.email} title="Remove member"
            onClick={() => ask({ title: 'Remove member?', text: p.email + ' will lose access to this space. Past entries will stay.',
              action: 'Remove', busy: 'Removing…', icon: UserMinus, run: () => manage('remove', p.id) })}><UserMinus size={18}/></button></div>}
          {open && <div className="member-options">{roles.filter(r => r !== p.role).map(r =>
            <button key={r} aria-label={'Change role to ' + roleNames[r]}
              onClick={() => { setChanging(''); void manage('role', p.id, r) }}>{roleNames[r]}<small>{roleHelp[r]}</small></button>)}</div>}
        </div>
      })}
      {!!sent.length && <h3 className="pending-title"><Mail size={16}/>Pending invitations ({sent.length})</h3>}
      {sent.map(i => <div className="sb-line" key={i.id}>
        <div className="sb-person"><b title={i.email}>{i.email}</b>
          <small>{i.approved === false ? 'Waiting for approval' : 'Invited'} · {roleNames[i.role]}</small></div>
        <div className="sb-tools"><button aria-label={(i.approved === false ? 'Withdraw request for ' : 'Revoke invitation for ') + i.email}
          title={i.approved === false ? 'Withdraw request' : 'Revoke invitation'} onClick={() => manage('cancel', i.id)}><X size={18}/></button></div>
      </div>)}
      {!owner && <button className="negative" onClick={() => ask({ title: 'Leave this space?', text: 'You will lose access until someone invites you again. Your past entries will stay.',
        action: 'Leave', busy: 'Leaving…', icon: LogOut, run: () => manage('leave') })}>Leave space</button>}
    </div>
    <aside className="member-side">
    {awaiting.length > 0 && <div className="sb-card">
      <div className="sb-card-head"><h3>Waiting for your approval</h3></div>
      {awaiting.map(i => <div className="sb-line" key={i.id}><span>{i.email}<small>Suggested by {i.inviter} · {roleNames[i.role]}</small></span>
        <button className="sb-primary" aria-label={'Approve ' + i.email} onClick={() => manage('approve', i.id)}>Approve</button>
        <button aria-label={'Decline ' + i.email} onClick={() => ask({ title: 'Decline request?', text: i.email + ' will not be invited.',
          action: 'Decline', busy: 'Declining…', icon: X, run: () => manage('cancel', i.id) })}>Decline</button></div>)}
    </div>}
    <section className="sb-card member-guide">
      <h3>Roles &amp; permissions</h3>
      {([['owner',Crown],['admin',ShieldCheck],['member',Pencil],['viewer',Eye]] as const).map(([role,Icon])=>
        <div key={role}><Icon size={17}/><div><strong>{roleNames[role]}</strong>
          <small>{role==='owner'?'Manages the space, its members and all entries.':roleHelp[role]}</small></div></div>)}
    </section>
    </aside>
  </fieldset></>
}

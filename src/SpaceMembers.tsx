import { useState } from 'react'
import { ChevronRight, LogOut, Plus, UserMinus, X } from 'lucide-react'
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
  return <>{question}<fieldset disabled={disabled} className={awaiting.length ? 'sb-columns' : 'sb-members'}>
    <div className="sb-card">
      <div className="sb-card-head"><h3>{count} {count === 1 ? 'member' : 'members'}</h3>
        {board.role !== 'viewer' && <button className="sb-primary" onClick={add}><Plus size={17}/>Add new</button>}</div>
      {board.people.map(p => {
        const editable = manager && p.role !== 'owner' && (owner || p.role !== 'admin')
        const open = editable && changing === p.id
        return <div className="sb-line" key={p.id}>
          <div className="sb-person"><b title={p.email}>{p.email}{p.id === uid ? ' (you)' : ''}</b>
            {editable ? <div className={open ? 'sb-roles open' : 'sb-roles'}>
              <button className="sb-tag" aria-label={'Role for ' + p.email + ', ' + roleNames[p.role]} aria-expanded={open}
                onClick={() => setChanging(open ? '' : p.id)}>{roleNames[p.role]}<ChevronRight size={13}/></button>
              <div className="sb-role-options" inert={!open}>{roles.filter(r => r !== p.role).map(r =>
                <button className="sb-tag" key={r} title={roleHelp[r]} aria-label={'Change role to ' + roleNames[r]}
                  onClick={() => { setChanging(''); void manage('role', p.id, r) }}>{roleNames[r]}</button>)}</div>
            </div> : <span className="sb-tag">{roleNames[p.role]}</span>}
          </div>
          {editable && <div className="sb-tools"><button className="negative" aria-label={'Remove ' + p.email} title="Remove member"
            onClick={() => ask({ title: 'Remove member?', text: p.email + ' will lose access to this space. Past entries will stay.',
              action: 'Remove', busy: 'Removing…', icon: UserMinus, run: () => manage('remove', p.id) })}><UserMinus size={18}/></button></div>}
        </div>
      })}
      {sent.map(i => <div className="sb-line" key={i.id}>
        <div className="sb-person"><b title={i.email}>{i.email}</b>
          <small>{i.approved === false ? 'Waiting for approval' : 'Invited'} · {roleNames[i.role]}</small></div>
        <div className="sb-tools"><button aria-label={(i.approved === false ? 'Withdraw request for ' : 'Revoke invitation for ') + i.email}
          title={i.approved === false ? 'Withdraw request' : 'Revoke invitation'} onClick={() => manage('cancel', i.id)}><X size={18}/></button></div>
      </div>)}
      {!owner && <button className="negative" onClick={() => ask({ title: 'Leave this space?', text: 'You will lose access until someone invites you again. Your past entries will stay.',
        action: 'Leave', busy: 'Leaving…', icon: LogOut, run: () => manage('leave') })}>Leave space</button>}
    </div>
    {awaiting.length > 0 && <div className="sb-card">
      <div className="sb-card-head"><h3>Waiting for your approval</h3></div>
      {awaiting.map(i => <div className="sb-line" key={i.id}><span>{i.email}<small>Suggested by {i.inviter} · {roleNames[i.role]}</small></span>
        <button className="sb-primary" aria-label={'Approve ' + i.email} onClick={() => manage('approve', i.id)}>Approve</button>
        <button aria-label={'Decline ' + i.email} onClick={() => ask({ title: 'Decline request?', text: i.email + ' will not be invited.',
          action: 'Decline', busy: 'Declining…', icon: X, run: () => manage('cancel', i.id) })}>Decline</button></div>)}
    </div>}
  </fieldset></>
}

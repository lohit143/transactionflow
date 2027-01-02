import { useEffect, useRef, useState } from 'react'
import { UserPlus, X } from 'lucide-react'
import { roleHelp, roleNames, type Role } from './spaceRoles'

type Props = {
  roles: Role[]
  manager: boolean
  close: () => void
  invite: (email: string, role: Role) => Promise<string | undefined>
}

// A dialog on wide screens and a bottom sheet on phones.
export default function InviteDialog({ roles, manager, close, invite }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('member')
  const [pending, setPending] = useState(false)
  const [issue, setIssue] = useState('')
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    // On a phone this would raise the keyboard over the sheet as it opens.
    if (!matchMedia('(max-width:640px)').matches) input.current?.focus()
    return () => node.close()
  }, [])
  async function dismiss() {
    const node = dialog.current
    if (!node || node.classList.contains('leaving')) return
    node.classList.add('leaving')
    await Promise.allSettled(node.getAnimations().map(animation => animation.finished))
    close()
  }
  async function submit() {
    if (pending || !email.trim()) return
    setPending(true)
    setIssue('')
    const problem = await invite(email.trim(), role)
    if (!problem) return dismiss()
    setIssue(problem)
    setPending(false)
  }
  return <dialog ref={dialog} className="new-dialog sheet-dialog" aria-labelledby="invite-title"
    onCancel={event => { event.preventDefault(); if (!pending) void dismiss() }}
    onClick={event => { if (event.target === event.currentTarget && !pending) void dismiss() }}>
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <div className="dialog-heading">
        <h2 id="invite-title"><UserPlus size={17} aria-hidden="true"/>Invite a member</h2>
        <button type="button" aria-label="Close invitation" disabled={pending} onClick={() => void dismiss()}><X size={19}/></button>
      </div>
      <div className="sheet-body">
        <p>{manager ? 'The invitation appears in Spaces for verified accounts.' : 'The owner or an admin approves your request before the invitation is sent.'} Members can see each other’s emails and the entire shared history.</p>
        <label>Account email
          <input ref={input} type="email" required autoComplete="off" value={email} disabled={pending} onChange={event => setEmail(event.target.value)}/>
        </label>
        <fieldset disabled={pending}>
          <legend>Role</legend>
          <div className="role-choices">{roles.map(item =>
            <button key={item} type="button" aria-pressed={role === item} onClick={() => setRole(item)}>{roleNames[item]}</button>)}</div>
          <small>{roleHelp[role]}</small>
        </fieldset>
        {issue && <p role="alert">{issue}</p>}
        <button className="sheet-submit" disabled={pending || !email.trim()}>{pending ? 'Sending…' : manager ? 'Send invitation' : 'Request invite'}</button>
      </div>
    </form>
  </dialog>
}

import { useEffect, useRef, useState } from 'react'
import { CircleCheck, Trash2, type LucideIcon } from 'lucide-react'

export type Question = {
  title: string
  text: string
  action: string
  busy?: string
  icon?: LucideIcon
  safe?: boolean // blue instead of red
  run: () => Promise<string | undefined | void> // resolves to a problem to show, if any
}

export default function ConfirmDialog({ title, text, action, busy, icon, safe, run, close }: Question & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState(false)
  const [issue, setIssue] = useState('')
  const Icon = icon ?? (safe ? CircleCheck : Trash2)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  async function dismiss() {
    const node = dialog.current
    if (!node || node.classList.contains('leaving')) return
    node.classList.add('leaving')
    await Promise.allSettled(node.getAnimations().map(animation => animation.finished))
    close()
  }
  async function confirm() {
    if (pending) return
    setPending(true)
    setIssue('')
    const problem = await run().catch(() => 'That did not work. Please try again.')
    if (!problem) return dismiss()
    setIssue(problem)
    setPending(false)
  }
  return <dialog ref={dialog} role="alertdialog" className={'new-dialog delete-dialog confirm-dialog' + (safe ? ' space-dialog edit' : '')}
    aria-labelledby="confirm-title" aria-describedby="confirm-text"
    onCancel={event => { event.preventDefault(); if (!pending) void dismiss() }}
    onClick={event => { if (event.target === event.currentTarget && !pending) void dismiss() }}>
    <div className="delete-body">
      <div className="delete-heading">
        <span><Icon size={21} aria-hidden="true"/></span>
        <div><h2 id="confirm-title">{title}</h2><p id="confirm-text">{text}</p></div>
      </div>
      {issue && <p role="alert">{issue}</p>}
      <div className="delete-actions">
        <button type="button" disabled={pending} onClick={() => void dismiss()}>Cancel</button>
        <button type="button" disabled={pending} onClick={() => void confirm()}>{pending ? busy ?? 'Please wait…' : action}</button>
      </div>
    </div>
  </dialog>
}

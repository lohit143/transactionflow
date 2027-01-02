import { useLayoutEffect, useRef, useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'

type Props = {
  mode: 'edit' | 'delete'
  name: string
  close: () => void
  rename: (name: string) => Promise<string | undefined>
  remove: () => Promise<string | undefined>
}

// Renames a space, or deletes it once its name has been typed.
export default function SpaceDialog({ mode, name, close, rename, remove }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState(mode === 'edit' ? name : '')
  const [pending, setPending] = useState(false)
  const [issue, setIssue] = useState('')
  const deleting = mode === 'delete'
  const typed = value.trim()
  const ready = deleting ? typed === name.trim() : !!typed && typed !== name
  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  async function submit() {
    if (!ready || pending) return
    setPending(true)
    setIssue('')
    const problem = await (deleting ? remove() : rename(typed))
    if (!problem) return close()
    setIssue(problem)
    setPending(false)
  }
  return <dialog ref={dialog} className={'new-dialog delete-dialog space-dialog ' + mode} aria-labelledby="space-dialog-title"
    onCancel={event => { event.preventDefault(); if (!pending) close() }}
    onClick={event => { if (event.target === event.currentTarget && !pending) close() }}>
    <form className="delete-body" onSubmit={event => { event.preventDefault(); void submit() }}>
      <div className="delete-heading">
        <span>{deleting ? <Trash2 size={21} aria-hidden="true"/> : <Pencil size={20} aria-hidden="true"/>}</span>
        <div>
          <h2 id="space-dialog-title">{deleting ? 'Delete space?' : 'Edit space'}</h2>
          <p>{deleting ? 'Every shared entry is permanently deleted for all members.' : 'Everyone in this space sees the new name.'}</p>
        </div>
      </div>
      <label>{deleting ? <>Type “{name}” to confirm</> : 'Space name'}
        <input autoFocus autoComplete="off" required maxLength={60} value={value} disabled={pending} onChange={event => setValue(event.target.value)}/>
      </label>
      {issue && <p role="alert">{issue}</p>}
      <div className="delete-actions">
        <button type="button" disabled={pending} onClick={close}>Cancel</button>
        <button disabled={!ready || pending}>{deleting ? (pending ? 'Deleting…' : 'Delete space') : pending ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  </dialog>
}

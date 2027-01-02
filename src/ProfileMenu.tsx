import { useEffect, useRef, useState, type MouseEventHandler } from 'react'
import { LogOut, Moon, Sun, UserRound } from 'lucide-react'

type Props = {
  email: string
  connected: boolean
  dark: boolean
  toggleTheme: MouseEventHandler<HTMLButtonElement>
  logOut: () => void
}

export default function ProfileMenu({ email, connected, dark, toggleTheme, logOut }: Props) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const dismiss = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open])
  return <div ref={root} className="profile-menu" onKeyDown={event => {
    if (open && event.key === 'Escape') { setOpen(false); trigger.current?.focus() }
  }}>
    <button ref={trigger} type="button" className="profile-trigger" aria-label="Account menu" title={email}
      aria-expanded={open} aria-controls={open ? 'profile-panel' : undefined} onClick={() => setOpen(!open)}>
      <UserRound/>
    </button>
    {open && <div id="profile-panel" className="profile-panel">
      <div className="profile-info">
        <span className="profile-avatar" aria-hidden="true">{email.slice(0,1).toUpperCase()}</span>
        <div><strong title={email}>{email}</strong>
          <small data-connected={connected}>{connected ? 'Cloud account connected' : 'Saved on this device only'}</small></div>
      </div>
      <button type="button" role="switch" aria-label="Dark mode" aria-checked={dark} onClick={toggleTheme}>
        {dark ? <Moon size={17}/> : <Sun size={17}/>}Dark mode<i aria-hidden="true"/>
      </button>
      <button type="button" className="profile-logout" onClick={logOut}><LogOut size={17}/>Log out</button>
    </div>}
  </div>
}

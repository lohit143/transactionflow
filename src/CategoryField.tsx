import { useRef, useState } from 'react'
import { Check, ChevronDown, Search, X } from 'lucide-react'

const other = 'Other'
type Props = { value: string; options: string[]; className?: string; onChange: (value: string) => void }

// Search the list, or choose Other to type a new category. Saved ones come back as options.
export default function CategoryField({ value, options, className, onChange }: Props) {
  const [custom, setCustom] = useState(value === other)
  const [query, setQuery] = useState<string>()
  const [open, setOpen] = useState(false)
  const [up, setUp] = useState(false)
  const [room, setRoom] = useState(212)
  const [active, setActive] = useState(-1)
  const box = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const extra = useRef<HTMLInputElement>(null)
  const text = (query ?? '').trim()
  const known = options.filter(item => item !== other)
  const find = (name: string) => known.find(item => item.toLowerCase() === name.toLowerCase())
  const matches = [...known.filter(item => item.toLowerCase().includes(text.toLowerCase())), other]
  const shown = query ?? (custom ? other : value)

  function show() {
    const field = box.current!.getBoundingClientRect()
    const frame = box.current!.closest('dialog')!.getBoundingClientRect()
    // Open towards the roomier side so the list stays inside the dialog.
    const above = field.top - frame.top - 66 // below the dialog title
    const below = frame.bottom - field.bottom - 12
    const upward = below < 250 && above > below
    setUp(upward)
    setRoom(Math.max(132, Math.min(212, upward ? above : below)))
    setOpen(true)
  }
  function finish() { setOpen(false); setActive(-1); setQuery(undefined) }
  function choose(item: string, focus = true) {
    finish()
    setCustom(item === other)
    if (item !== other) return onChange(item)
    // Keep what was already typed as the new name.
    onChange(text && !other.toLowerCase().startsWith(text.toLowerCase()) ? text : other)
    if (focus) requestAnimationFrame(() => {
      extra.current?.focus({ preventScroll: true })
      extra.current?.scrollIntoView({ block: 'center' })
    })
  }
  function leave() {
    if (query === undefined) return finish()
    if (!text) { finish(); setCustom(false); onChange(''); return }
    choose(find(text) ?? other, false)
  }
  return <div className={className}>
    <label htmlFor="category">Category <small>(optional)</small></label>
    <div className="category-box" ref={box}>
      <Search size={15} aria-hidden="true"/>
      <input id="category" ref={search} role="combobox" aria-expanded={open} aria-controls="category-list" aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? 'category-' + active : undefined}
        autoComplete="off" maxLength={50} placeholder="Search categories" value={shown}
        onFocus={event => { show(); event.currentTarget.select() }} onClick={() => { if (!open) show() }} onBlur={leave}
        onChange={event => { setQuery(event.target.value); setActive(event.target.value.trim() ? 0 : -1); if (!open) show() }}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (!open) return show()
            const next = active < 0 && event.key === 'ArrowUp' ? matches.length - 1
              : (active + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
            setActive(next)
            document.getElementById('category-' + next)?.scrollIntoView({ block: 'nearest' })
          } else if (event.key === 'Enter' && open) {
            event.preventDefault()
            if (active >= 0) choose(matches[active]); else finish()
          } else if (event.key === 'Escape' && open) {
            event.preventDefault()
            event.stopPropagation()
            finish()
          }
        }}/>
      {shown ? <button type="button" aria-label="Clear category" onMouseDown={event => event.preventDefault()}
        onClick={() => { finish(); setCustom(false); onChange('') }}><X size={15}/></button> : <ChevronDown size={16} aria-hidden="true"/>}
      {open && <ul id="category-list" role="listbox" aria-label="Categories" className={up ? 'up' : undefined} style={{ maxHeight: room }}
        onMouseDown={event => event.preventDefault()}>
        {matches.map((item, index) => {
          const chosen = custom ? item === other : item === value
          return <li key={item} id={'category-' + index} role="option" aria-selected={chosen}
            className={(item === other ? 'other' : '') + (index === active ? ' active' : '')} onClick={() => choose(item)}>
            {item === other ? <span>Other<small>{text && matches.length === 1 ? 'Add “' + text + '”' : 'Type your own'}</small></span> : <span>{item}</span>}
            {chosen && <Check size={15} aria-hidden="true"/>}
          </li>
        })}
      </ul>}
    </div>
    {custom && <input ref={extra} className="category-other" aria-label="Other category" maxLength={50} autoComplete="off"
      placeholder="Type a category name" value={value === other ? '' : value}
      onChange={event => onChange(event.target.value || other)}
      onBlur={() => {
        const name = value.trim()
        const existing = find(name)
        if (existing) { setCustom(false); onChange(existing) } else onChange(name || other)
      }}/>}
  </div>
}

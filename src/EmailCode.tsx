export const codeLength = 8

function cells(form: HTMLFormElement) {
  return Array.from(form.querySelectorAll<HTMLInputElement>('input[name="otp"]'))
}

export default function EmailCode({ busy }: { busy: boolean }) {
  function enter(input: HTMLInputElement, index: number, text: string) {
    const form = input.form
    if (busy || !form) return
    const inputs = cells(form)
    const digits = text.replace(/[\s-]/g, '')
    input.value = ''
    if (!/^\d+$/.test(digits) || digits.length > codeLength) return
    const start = digits.length === codeLength ? 0 : index
    if (start + digits.length > codeLength) return
    Array.from(digits).forEach((digit, offset) => { inputs[start + offset].value = digit })
    const gap = inputs.findIndex(cell => !cell.value)
    if (gap < 0) {
      form.requestSubmit()
    } else {
      inputs[start + digits.length < codeLength ? start + digits.length : gap].focus()
    }
  }

  return <fieldset className="email-code">
    <legend>Email code</legend>
    <div>
      {Array.from({ length: codeLength }, (_, i) => (
        <input key={i} id={i === 0 ? 'otp' : undefined} name="otp"
          aria-label={`Email code digit ${i + 1} of ${codeLength}`}
          inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'}
          readOnly={busy} autoFocus={i === 0}
          onFocus={e => e.currentTarget.select()}
          onClick={e => e.currentTarget.select()}
          onChange={e => {
            if (e.currentTarget.value) enter(e.currentTarget, i, e.currentTarget.value)
          }}
          onPaste={e => {
            e.preventDefault()
            enter(e.currentTarget, i, e.clipboardData.getData('text'))
          }}
          onKeyDown={e => {
            const input = e.currentTarget
            if (busy || !input.form) return
            const back = e.key === 'Backspace' && !input.value
            if (!back && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
            e.preventDefault()
            const next = cells(input.form)[i + (e.key === 'ArrowRight' ? 1 : -1)]
            if (next) {
              if (back) next.value = ''
              next.focus()
            }
          }}/>
      ))}
    </div>
  </fieldset>
}

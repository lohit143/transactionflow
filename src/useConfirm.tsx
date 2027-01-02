import { useState } from 'react'
import { createPortal } from 'react-dom'
import ConfirmDialog, { type Question } from './ConfirmDialog'

// Returns the dialog to render and a function that asks a question.
export function useConfirm() {
  const [question, setQuestion] = useState<Question>()
  // Outside the page content, so a disabled fieldset or card style cannot affect it.
  const node = question && createPortal(
    <div className="flow"><ConfirmDialog {...question} close={() => setQuestion(undefined)}/></div>, document.body)
  return [node, setQuestion] as const
}

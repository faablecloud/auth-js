/**
 * The hidden trap field of a signup or login form (auth arch §672, F1).
 *
 * A person never sees it, so it stays empty; a bot that fills every input of
 * the form fills it too. Faable Auth reads the value (`hp` in the body of
 * `/dbconnections/signup` and `/passwordless/start`) as the `honeypot`
 * bot-protection signal. A filled field never rejects a signup by itself: it
 * raises the challenge and marks the signup «probable bot» for the owner.
 *
 * ```ts
 * import { addTrapField } from '@faable/auth-js'
 * addTrapField(document.querySelector('form')!)
 * // signup() and signInWithPasswordless() send it from then on.
 * ```
 */

/** The field's name: plausible, so a form-filling bot fills it. */
export const TRAP_FIELD_NAME = 'website'

/** Marks the inputs this library created, so it can find them again. */
const MARKER = 'data-faable-trap'

const hasDom = () =>
  typeof document !== 'undefined' &&
  typeof document.querySelector === 'function'

/**
 * Adds the trap field to `form` (once: a second call returns the same input)
 * and returns it. Hidden off-screen rather than with `display: none`, which
 * some bots skip; out of the tab order, of autofill and of screen readers, so
 * no person reaches it.
 */
export const addTrapField = (form: HTMLFormElement): HTMLInputElement => {
  const existing = form.querySelector<HTMLInputElement>(`input[${MARKER}]`)
  if (existing) return existing
  const doc = form.ownerDocument
  const box = doc.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText =
    'position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden'
  const label = doc.createElement('label')
  label.textContent = 'Website'
  const input = doc.createElement('input')
  input.type = 'text'
  input.name = TRAP_FIELD_NAME
  input.tabIndex = -1
  input.autocomplete = 'off'
  input.setAttribute(MARKER, '')
  label.appendChild(input)
  box.appendChild(label)
  form.appendChild(box)
  return input
}

/**
 * What to send as `hp`. `trap` is the form (its trap field is read) or a value
 * read elsewhere; left out, every trap field this library added to the page is
 * read, and a filled one wins. `undefined` when there is no field at all (a
 * backend, or a form without one): nothing is sent then.
 */
export const readTrapField = (
  trap?: string | HTMLFormElement | null
): string | undefined => {
  if (typeof trap === 'string') return trap
  if (trap && typeof trap.querySelector === 'function') {
    const input =
      trap.querySelector<HTMLInputElement>(`input[${MARKER}]`) ??
      trap.querySelector<HTMLInputElement>(`input[name="${TRAP_FIELD_NAME}"]`)
    return input ? input.value : undefined
  }
  if (!hasDom()) return undefined
  const inputs = Array.from(
    document.querySelectorAll<HTMLInputElement>(`input[${MARKER}]`)
  )
  if (!inputs.length) return undefined
  return inputs.find(i => i.value.trim() !== '')?.value ?? ''
}

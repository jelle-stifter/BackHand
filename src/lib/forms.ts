/**
 * For a submit button of an "add" form: the second click of a double click must
 * not send the form again (it would report "already exists" or "fill in" right
 * after the item was added).
 */
export function ignoreSecondClick(e: { detail: number; preventDefault: () => void }) {
  if (e.detail > 1) e.preventDefault()
}

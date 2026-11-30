// A <label class="nu-label"> (text above its field) that also names the field outright, with
// aria-labelledby: tools that ignore a label merely wrapping the input still read the name.
import { Children, cloneElement, isValidElement, useId } from 'react'

export default function NuLabel({ label, className = '', children }) {
  const id = useId()
  return <label className={('nu-label ' + className).trim()}>
    <span id={id}>{label}</span>
    {Children.map(children, c => (isValidElement(c) && typeof c.type !== 'string' ? cloneElement(c, { 'aria-labelledby': id }) : c))}
  </label>
}

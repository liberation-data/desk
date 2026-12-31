import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAssistField } from './assistField.js'
import { useLayer } from './layers.js'
import { revealMenuItem } from './MenuBar.js'
import { useControlList } from './place.js'
import { NOTHING_TYPED, typeahead } from './typeahead.js'
import type { Typed } from './typeahead.js'
import type { KeyboardEvent, ReactNode } from 'react'

/*
 * A pop-up button: what a segmented control becomes once there are too many
 * options to show at once, or the options need explaining. It is a form control,
 * not a menu — so, unlike a menu, it takes focus while it is open.
 */

export interface PopUpOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly description?: string
  /** Before the label, on the button when chosen and on its row in the list; hidden from assistive technology, so the label and description carry the meaning. */
  readonly icon?: ReactNode
  readonly disabled?: boolean
}

export interface PopUpButtonProps<T extends string> {
  readonly value: T | null
  readonly onChange: (value: T) => void
  readonly options: readonly PopUpOption<T>[]
  readonly label: string
  /** Hides the label on screen but keeps it for assistive technology. */
  readonly labelHidden?: boolean
  readonly placeholder?: string
  readonly disabled?: boolean
  readonly size?: 'regular' | 'small'
}

export function PopUpButton<T extends string>({
  value,
  onChange,
  options,
  label,
  labelHidden,
  placeholder = 'Choose…',
  disabled,
  size = 'regular',
}: PopUpButtonProps<T>) {
  const id = useId()
  const [open, setOpen] = useState(false)
  // The option the keyboard is on, drawn highlighted; -1 for none, as when every option is disabled.
  const [active, setActive] = useState(-1)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const typed = useRef<Typed>(NOTHING_TYPED)

  const selected = options.find(o => o.value === value) ?? null

  /*
   * Opens on the chosen option, or the first enabled one when that is disabled or none is chosen, and on none when
   * every option is disabled: a disabled option never takes the highlight, whose accent would drown its dimmed name (desk#473).
   */
  const show = (from: 'first' | 'selected' = 'selected') => {
    const chosen = from === 'selected' && selected && !selected.disabled ? options.indexOf(selected) : -1
    setActive(chosen >= 0 ? chosen : options.findIndex(o => !o.disabled))
    setOpen(true)
  }

  /*
   * A host's assistant sees it as the choice it is (core/assist.ts): a button and a list are no form control Desk
   * reads, so it registers itself, named by its label alone (the button's own name carries the value, which stays
   * here). Not undoable: it may have nothing chosen, which no choice puts back.
   */
  useAssistField(button, { name: label, kind: 'choice', options: options.filter(o => !o.disabled).map(o => ({ value: o.value, label: o.label })) }, {
    set: chosen => onChange(chosen as T),
  })

  const close = (returnFocus = true) => {
    setOpen(false)
    if (returnFocus) button.current?.focus()
  }

  const choose = (index: number) => {
    const option = options[index]
    if (!option || option.disabled) return
    onChange(option.value)
    close()
  }

  useEffect(() => {
    if (!open) return
    list.current?.focus()
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!list.current?.contains(target) && !button.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open])

  /*
   * THE LIST IS AS WIDE AS ITS WIDEST OPTION, as a menu is, and never narrower than the button: a short button over
   * longer options wrapped every label in two. It is drawn as a popover is (place.ts), in the body beside its button,
   * so a sheet's or a popover's scrolling body never cuts it off (desk#529), and kept inside the window.
   */
  useControlList(open, button, list, () => close(false))
  // Held to its room, a long list scrolls: the chosen option is brought into sight as it opens, and the highlight as the
  // keys move it; never as the pointer does, which would move the option out from under it, as a menu's would.
  const reveal = (index: number) => revealMenuItem(`${id}-option-${index}`)
  useLayoutEffect(() => {
    if (open) reveal(active)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // The topmost layer while open, as a popover is: Escape closes the list alone, never the sheet under it (desk#532).
  useLayer(`${id}-list`, open, close)

  /** The next enabled option from [from] in [delta]'s direction, wrapping (back to [from] itself if it is the only one); -1, none, when none is enabled. */
  const step = (from: number, delta: 1 | -1) => {
    // From none, Up starts past the end, as End does, so it lands on the last enabled option rather than the one before it.
    if (from < 0 && delta < 0) from = options.length
    for (let i = 1; i <= options.length; i++) {
      const index = (from + delta * i + options.length * 2) % options.length
      if (!options[index]?.disabled) return index
    }
    return -1
  }

  const onListKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const move = (index: number) => {
      setActive(index)
      reveal(index)
    }
    switch (event.key) {
      case 'ArrowDown': move(step(active, 1)); break
      case 'ArrowUp': move(step(active, -1)); break
      case 'Home': move(step(-1, 1)); break
      case 'End': move(step(options.length, -1)); break
      case 'Enter':
      case ' ': choose(active); break
      case 'Tab': close(); break
      default: {
        if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return
        // Typeahead (typeahead.ts): a word finds its option, the same letter again the next; never a disabled one.
        const found = typeahead(options.map(o => (o.disabled ? null : o.label)), active, typed.current, event.key, Date.now())
        typed.current = found.typed
        if (found.index >= 0) move(found.index)
        break
      }
    }
    event.preventDefault()
  }

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      show(event.key === 'ArrowDown' ? 'selected' : 'selected')
    }
  }

  const iconColumn = options.some(o => o.icon)
  // An option disabled while the list is open loses the highlight too; the arrows still move on from where it was.
  const lit = options[active]?.disabled ? -1 : active
  return (
    <div className="desk-field" data-popup>
      <span id={`${id}-label`} className="desk-label" data-hidden={labelHidden || undefined}>
        {label}
      </span>
      <div className="desk-popup-anchor">
        <button
          ref={button}
          type="button"
          className="desk-popup-button"
          data-size={size}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-labelledby={`${id}-label ${id}-value`}
          disabled={disabled}
          onKeyDown={onButtonKeyDown}
          onClick={() => (open ? close(false) : show())}
        >
          {selected?.icon && <span className="desk-popup-icon" aria-hidden="true">{selected.icon}</span>}
          <span id={`${id}-value`} className="desk-popup-value" dir="auto" data-placeholder={!selected || undefined}>
            {selected?.label ?? placeholder}
          </span>
          <span className="desk-popup-chevron" aria-hidden="true">⌄</span>
        </button>
        {open && createPortal(
          <ul
            ref={list}
            role="listbox"
            tabIndex={-1}
            aria-labelledby={`${id}-label`}
            aria-activedescendant={options[lit] ? `${id}-option-${lit}` : undefined}
            className="desk-popup-list"
            // Its own opaque surface: opened from a popup button in a menu bar's `trailing`, it keeps its states' colours (desk#409).
            data-desk-surface=""
            onKeyDown={onListKeyDown}
          >
            {options.map((option, index) => (
              <li
                key={option.value}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={option.value === value}
                aria-disabled={option.disabled || undefined}
                className="desk-popup-option"
                data-active={index === lit || undefined}
                onPointerMove={() => !option.disabled && setActive(index)}
                onClick={() => choose(index)}
              >
                <span className="desk-popup-check" aria-hidden="true">{option.value === value ? '✓' : ''}</span>
                {/* Each option's icon, as the button shows the chosen one's; a column kept for all when any has one, so labels line up. */}
                {iconColumn && <span className="desk-popup-icon" aria-hidden="true">{option.icon}</span>}
                <span className="desk-popup-text">
                  <span className="desk-popup-label" dir="auto">{option.label}</span>
                  {option.description && <span className="desk-help" dir="auto">{option.description}</span>}
                </span>
              </li>
            ))}
          </ul>,
          document.body,
        )}
      </div>
    </div>
  )
}

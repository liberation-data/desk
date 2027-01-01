import { forwardRef, useEffect, useId, useLayoutEffect, useRef } from 'react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, KeyboardEvent, ReactNode } from 'react'
import { useAssistField } from './assistField.js'
import { lineKey } from './direction.js'
import { observeSize } from './place.js'

/*
 * Controls carry their own behaviour and accessibility; their look comes only
 * from tokens. They take few style props on purpose — consistency comes from
 * not being able to deviate. See HIG.md §6.
 */

/** What a button is for, which alone decides its look: `default` is the one Return performs, `tinted` is a secondary action beside it (the accent's words on a pale accent fill, mostly on touch layouts), `quiet` recedes (a toolbar, a toast), `destructive` can't be undone. */
export type ButtonIntent = 'normal' | 'default' | 'tinted' | 'quiet' | 'destructive'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `default` is the one action a view leads with, and the one Return performs. One per view. */
  readonly intent?: ButtonIntent
  readonly size?: 'regular' | 'small'
  /** Before the label. Decorative: an icon-only button still needs `aria-label`. */
  readonly icon?: ReactNode
}

/*
 * What keeps Return for itself. A button under the keyboard is pressed by it, a link is followed, a text area
 * takes a new line, a select opens and a menu or list chooses: the default button is the default, not a thief.
 */
const KEEPS_RETURN =
  'button, a, textarea, select, summary, [contenteditable], [role="menu"], [role="menuitem"], [role="listbox"], [role="option"], [role="combobox"]'

/**
 * Whether a Return pressed inside `root` is the default button's (HIG.md §6, §9): one plain press, not handled
 * already, not the end of an input method's composition, from inside `root` itself (not a popover or menu drawn
 * from it, whose keys reach it through the portal), and not in a control whose own Return means something,
 * nor in a field whose form has its own submit button.
 */
export function returnPerformsDefault(event: KeyboardEvent, root: Element | null): boolean {
  if (event.key !== 'Enter' || event.defaultPrevented || event.repeat) return false
  // Safari ends the composition before the Return that confirms it, whose keyCode still says so.
  if (event.nativeEvent.isComposing || event.keyCode === 229) return false
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false
  const target = event.target as Element
  // A field in a form with a submit button of its own submits that form, as a browser does with Return.
  const form = (target as HTMLInputElement).form
  if (form && Array.from(form.elements).some(element => (element as HTMLButtonElement).type === 'submit')) return false
  return !!root?.contains(target) && !target.closest(KEEPS_RETURN)
}

/** A push button that never submits a form unless given `type="submit"`; its look comes from `intent` alone. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { intent = 'normal', size = 'regular', icon, children, type = 'button', className, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={['desk-button', className].filter(Boolean).join(' ')}
      data-intent={intent}
      data-size={size}
      data-icon-only={!children || undefined}
      {...rest}
    >
      {icon && <span className="desk-button-icon" aria-hidden="true">{icon}</span>}
      {children}
    </button>
  )
})

/** One option of a SegmentedControl; a disabled one is passed by the arrow keys. */
export interface SegmentedOption<T extends string> {
  readonly value: T
  readonly label: string
  /**
   * What a screen reader says for it, when the visible label is shorthand: "Chat (6)" shown, "Chat, 6
   * matches" said. Begin it with the label's words, so a person who says them to choose it (voice control)
   * still reaches it. The label itself when left out.
   */
  readonly accessibleLabel?: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
}

export interface SegmentedControlProps<T extends string> {
  /**
   * Two to five options, all worth seeing at once, is best. A filter row may have more: options that don't
   * fit scroll sideways, the selected one kept in view. A choice of many values wants a pop-up menu.
   */
  readonly options: readonly SegmentedOption<T>[]
  readonly value: T
  readonly onChange: (value: T) => void
  /** The accessible name for the group, e.g. "Filter rides by bike". */
  readonly label: string
  readonly size?: 'regular' | 'small'
  readonly disabled?: boolean
  /**
   * `fit` (the default) sizes each option to its own label, which is right for a control that sits
   * beside other things in a toolbar.
   *
   * `fill` spans the row and gives every option the same width. Use it when the control is the
   * heading of what it governs rather than one item among several: "Direct" and "Via an endpoint"
   * are the same kind of answer, and sizing them by how many letters they happen to have says the
   * short one is the lesser choice.
   */
  readonly width?: 'fit' | 'fill'
}

/** A few exclusive choices side by side: a radio group that is one tab stop, the arrows moving the selection. */
export function SegmentedControl<T extends string>({ options, value, onChange, label, size = 'regular', disabled, width = 'fit' }: SegmentedControlProps<T>) {
  const group = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLSpanElement>(null)
  const shown = useRef<T | null>(null)

  /*
   * THE SELECTION IS ONE THUMB THAT MOVES, not a background each option turns on and off. A fill
   * that swaps says two things changed; a thumb that slides says one thing went from here to there.
   *
   * It is laid over the selected option's own box, read after layout, so it is right whatever the
   * labels, the size or an app's padding make of the track. Placed without sliding the first time
   * — a control should not arrive mid-gesture — and left alone when nothing was chosen, so a
   * re-render halfway through a slide does not cut it short.
   */
  const place = () => {
    const style = thumb.current?.style
    const at = group.current?.querySelector<HTMLElement>('[aria-checked="true"]')
    if (!style) return
    style.opacity = at ? '' : '0'
    if (!at) return
    style.transform = `translate(${at.offsetLeft}px, ${at.offsetTop}px)`
    style.width = `${at.offsetWidth}px`
    style.height = `${at.offsetHeight}px`
  }

  /*
   * Only a track whose options don't fit scrolls (data-overflow): a scroller clips what is drawn outside
   * it, the thumb's shadow and the focus ring, so one that fits is drawn as it always was.
   */
  const fit = () => {
    const track = group.current
    if (track) track.toggleAttribute('data-overflow', track.scrollWidth > track.clientWidth)
  }

  useLayoutEffect(() => {
    const changed = shown.current !== value
    if (thumb.current && changed) thumb.current.style.transition = shown.current === null ? 'none' : ''
    shown.current = value
    fit()
    place()
    if (changed) reveal()
  })

  // A row that scrolls keeps the selection in view, by scrolling only the row: never the page around it.
  // With the track's inset, so the thumb is not cut at its edge. The same sums hold in right to left, where a browser
  // lays the overflow out at negative offsets and scrolls it at a negative scrollLeft.
  const reveal = () => {
    const track = group.current
    const at = track?.querySelector<HTMLElement>('[aria-checked="true"]')
    if (!track || !at || track.scrollWidth <= track.clientWidth) return
    const inset = parseFloat(getComputedStyle(track).paddingLeft) || 0
    if (at.offsetLeft - inset < track.scrollLeft) track.scrollLeft = at.offsetLeft - inset
    else if (at.offsetLeft + at.offsetWidth + inset > track.scrollLeft + track.clientWidth) track.scrollLeft = at.offsetLeft + at.offsetWidth + inset - track.clientWidth
  }

  // The track changing size moves every option in it: a row that fills its window, a font arriving.
  useEffect(() => observeSize(group.current, () => { fit(); place(); reveal() }), [])

  // A host's assistant sees it as the choice it is (core/assist.ts): buttons drawn as radios are no form control Desk reads.
  useAssistField(group, { name: label, kind: 'choice', options: options.filter(o => !o.disabled).map(o => ({ value: o.value, label: o.accessibleLabel ?? o.label })) }, {
    // Always told, never compared with props that may not have drawn the last set yet, or an undo straight after would be lost.
    set: chosen => onChange(chosen as T),
    get: () => value,
    disabled: () => disabled === true,
  })

  // One tab stop: the selection, or, with none that can be reached (no value, or a disabled one), the first that can.
  const stop = (options.find(o => o.value === value && !o.disabled) ?? options.find(o => !o.disabled))?.value

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    // With Alt, ⌘ or Ctrl the arrows are the browser's (Alt+← is Back, ⌘← too on a Mac) or the app's, never a choice.
    if (event.altKey || event.metaKey || event.ctrlKey) return
    // Left and Right by the line, read at the control: in right to left the next option is to the left.
    const keys = { end: 1, ArrowDown: 1, start: -1, ArrowUp: -1 } as const
    const delta = keys[(lineKey(event) ?? event.key) as keyof typeof keys]
    const usable = options.filter(o => !o.disabled)
    // Home and End go to the first and last option that can be chosen, as in any radio group.
    const end = event.key === 'Home' ? usable[0] : event.key === 'End' ? usable.at(-1) : undefined
    if ((!delta && !end) || !usable.length) return
    event.preventDefault()
    // From the tab stop, which is where focus is: with nothing usable chosen, the first option that can be.
    const at = usable.findIndex(o => o.value === stop)
    const next = end ?? usable[(at + delta! + usable.length) % usable.length]
    if (!next) return
    onChange(next.value)
    // Selection follows focus here, as it does in a segmented control on any platform.
    group.current?.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus()
  }

  return (
    <div ref={group} role="radiogroup" aria-label={label} className="desk-segmented" data-size={size} data-width={width} onKeyDown={move}>
      <span ref={thumb} className="desk-segment-thumb" aria-hidden="true" />
      {options.map(option => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            data-value={option.value}
            aria-label={option.accessibleLabel}
            className="desk-segment"
            tabIndex={option.value === stop ? 0 : -1}
            disabled={disabled || option.disabled}
            onClick={() => onChange(option.value)}
          >
            {option.icon && <span className="desk-segment-icon" aria-hidden="true">{option.icon}</span>}
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export interface ToggleProps {
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
  /** Shown beside the switch. Use `label` alone, or `aria-label` when the context already names it. */
  readonly label?: ReactNode
  readonly description?: ReactNode
  readonly disabled?: boolean
  readonly 'aria-label'?: string
}

/** For a setting that takes effect immediately. One that waits for Save is a checkbox. */
export function Toggle({ checked, onChange, label, description, disabled, 'aria-label': ariaLabel }: ToggleProps) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  // A host's assistant sees it as the switch it is (core/assist.ts), named as a screen reader names it.
  useAssistField(button, { kind: 'toggle' }, {
    set: on => onChange(on as boolean),
    get: () => checked,
  })
  const descriptionId = description ? `${id}-description` : undefined
  const control = (
    <button
      ref={button}
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-describedby={descriptionId}
      className="desk-toggle"
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="desk-toggle-knob" aria-hidden="true" />
    </button>
  )
  if (!label && !description) return control
  return (
    <div className="desk-toggle-row">
      <span className="desk-toggle-text">
        {label && <label htmlFor={id} className="desk-label">{label}</label>}
        {description && <span id={descriptionId} className="desk-help">{description}</span>}
      </span>
      {control}
    </div>
  )
}

/*
 * A pointer's press on something that stands in for a checkbox or radio (its hit area, a radio's picture), passed on as
 * a click on its label is: it focuses the box, without a focus ring a pointer didn't ask for, and clicks it, which a
 * disabled one ignores.
 */
function pressFor(box: HTMLInputElement | null | undefined) {
  box?.focus({ focusVisible: false })
  box?.click()
}

/*
 * Round a checkbox or radio: the host of its 44px hit area under a finger (HIG.md §9), which an input can't draw itself.
 * A tap on the area lands here, and is the box's, as a tap on the picture is a radio's (RadioGroup). Not a label, which
 * would be the input's first, nameless label. A tap on the box itself is the box's own already.
 */
function CheckHit({ children }: { readonly children: ReactNode }) {
  return (
    <span className="desk-check-hit"
      onClick={event => {
        if (event.target === event.currentTarget) pressFor(event.currentTarget.querySelector('input'))
      }}>
      {children}
    </span>
  )
}

export interface CheckboxProps {
  readonly checked: boolean
  /** Some of the things this stands for are checked, and some are not. */
  readonly indeterminate?: boolean
  readonly onChange: (checked: boolean) => void
  readonly label?: ReactNode
  readonly description?: ReactNode
  readonly disabled?: boolean
  readonly 'aria-label'?: string
}

/** For a setting that waits for Save. One that applies at once is a Toggle. */
export function Checkbox({ checked, indeterminate, onChange, label, description, disabled, 'aria-label': ariaLabel }: CheckboxProps) {
  const id = useId()
  const descriptionId = description ? `${id}-description` : undefined
  const box = useRef<HTMLInputElement>(null)
  // Indeterminate is a property, not an attribute: it cannot be set in markup.
  useEffect(() => {
    if (box.current) box.current.indeterminate = indeterminate ?? false
  }, [indeterminate])

  const input = (
    <input
      ref={box}
      id={id}
      type="checkbox"
      className="desk-checkbox"
      checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-describedby={descriptionId}
      onChange={event => onChange(event.target.checked)}
    />
  )
  const hit = <CheckHit>{input}</CheckHit>
  if (!label && !description) return hit
  return (
    <div className="desk-check-row">
      {hit}
      <span className="desk-check-text">
        {label && <label htmlFor={id} className="desk-check-label">{label}</label>}
        {description && <span id={descriptionId} className="desk-help">{description}</span>}
      </span>
    </div>
  )
}

/** One choice of a RadioGroup; its description is read with it. */
export interface RadioOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly description?: string
  /**
   * A small square picture before the label: a thumbnail (an `<img>`, `<video>` or `<picture>`, drawn to fill the
   * square) or an svg icon. For a choice between pictures, such as wallpapers. Decorative, since the label names the
   * choice; clicking it chooses, as the label does. When any option has one, those without keep an empty square, so the
   * labels stay in line.
   */
  readonly picture?: ReactNode
  readonly disabled?: boolean
}

export interface RadioGroupProps<T extends string> {
  readonly options: readonly RadioOption<T>[]
  readonly value: T | null
  readonly onChange: (value: T) => void
  readonly label: string
  readonly labelHidden?: boolean
  readonly disabled?: boolean
}

/** Mutually exclusive choices that each need a line of explanation, and may each show a small picture (`picture`). */
export function RadioGroup<T extends string>({ options, value, onChange, label, labelHidden, disabled }: RadioGroupProps<T>) {
  const name = useId()
  const pictured = options.some(option => option.picture)
  return (
    <fieldset className="desk-radiogroup" disabled={disabled} data-pictures={pictured || undefined}>
      <legend className="desk-label" data-hidden={labelHidden || undefined}>{label}</legend>
      {options.map((option, at) => {
        // By place, not value: a value may hold a space, which would split the id aria-describedby names.
        const id = `${name}-${at}`
        return (
          <div className="desk-check-row" key={option.value}>
            <CheckHit>
              <input
                id={id}
                type="radio"
                name={name}
                className="desk-radio"
                value={option.value}
                checked={option.value === value}
                disabled={option.disabled}
                aria-describedby={option.description ? `${id}-description` : undefined}
                onChange={() => onChange(option.value)}
              />
            </CheckHit>
            {pictured && (
              // Pointer only: the radio is the keyboard's way in, and the label is its name. As a click on the label
              // does, it focuses the radio, so the arrow keys move on from there, without a focus ring a pointer didn't
              // ask for. A click on a disabled radio does nothing, so a disabled option's picture doesn't choose it either.
              <span className="desk-radio-picture" aria-hidden="true" data-empty={!option.picture || undefined}
                onClick={event => pressFor(event.currentTarget.parentElement?.querySelector('input'))}>
                {option.picture || null}
              </span>
            )}
            <span className="desk-check-text">
              <label htmlFor={id} className="desk-check-label">{option.label}</label>
              {option.description && <span id={`${id}-description`} className="desk-help">{option.description}</span>}
            </span>
          </div>
        )
      })}
    </fieldset>
  )
}

/** One card of a ChoiceGroup; its description is read with it. */
export interface ChoiceOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly description?: ReactNode
  /** Decorative, beside the label. */
  readonly icon?: ReactNode
  /** A short aside after the label: a size, "needs a key". */
  readonly tag?: ReactNode
  readonly disabled?: boolean
}

export interface ChoiceGroupProps<T extends string> {
  readonly options: readonly ChoiceOption<T>[]
  readonly value: T | null
  readonly onChange: (value: T) => void
  readonly label: string
  readonly labelHidden?: boolean
}

/**
 * A few rich options (setup's choices, where a model runs), as cards: bigger than a radio, smaller than a page. The
 * whole card chooses; the chosen one has the accent edge and a ✓ in its top corner, with no radio drawn. Native
 * radios underneath, so the group is one tab stop, the arrow keys move the choice, and it is announced as selected.
 */
export function ChoiceGroup<T extends string>({ options, value, onChange, label, labelHidden }: ChoiceGroupProps<T>) {
  const name = useId()
  return (
    <fieldset className="desk-choices">
      <legend className="desk-label" data-hidden={labelHidden || undefined}>{label}</legend>
      {options.map((option, at) => {
        const id = `${name}-${at}`
        const chosen = option.value === value
        return (
          <label key={option.value} htmlFor={id} className="desk-choice" data-chosen={chosen || undefined} data-disabled={option.disabled || undefined}>
            <input
              id={id}
              type="radio"
              name={name}
              className="desk-choice-input"
              value={option.value}
              checked={chosen}
              disabled={option.disabled}
              aria-describedby={option.description ? `${id}-description` : undefined}
              onChange={() => onChange(option.value)}
            />
            {option.icon && <span className="desk-choice-icon" aria-hidden="true">{option.icon}</span>}
            <span className="desk-choice-text">
              {/* The tag beside the label, not in it: a disabled card dims its label, never the tag, which may say why (desk#475). */}
              <span className="desk-choice-head"><span className="desk-choice-label">{option.label}</span>{option.tag && <span className="desk-choice-tag">{option.tag}</span>}</span>
              {option.description && <span id={`${id}-description`} className="desk-help">{option.description}</span>}
            </span>
            {/* The chosen card's ✓, as the selection Table's: the edge alone would say it in colour only. The radio says it to assistive technology. */}
            <span className="desk-choice-mark" aria-hidden="true">{chosen ? '✓' : ''}</span>
          </label>
        )
      })}
    </fieldset>
  )
}

export interface SliderProps {
  readonly value: number
  readonly onChange: (value: number) => void
  readonly label: string
  readonly min?: number
  readonly max?: number
  readonly step?: number
  readonly disabled?: boolean
  /** How the value reads to a person: `v => \`${v} psi\``. Shown beside the label and announced. */
  readonly format?: (value: number) => string
}

/** A value along a range, labelled, with the value shown beside the label and read out as `format` gives it. */
export function Slider({ value, onChange, label, min = 0, max = 100, step = 1, disabled, format }: SliderProps) {
  const id = useId()
  const shown = format ? format(value) : String(value)
  return (
    <div className="desk-slider">
      <div className="desk-slider-head">
        <label htmlFor={id} className="desk-label">{label}</label>
        <output htmlFor={id} className="desk-slider-value">{shown}</output>
      </div>
      <input
        id={id}
        type="range"
        className="desk-slider-track"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={format ? shown : undefined}
        onChange={event => onChange(Number(event.target.value))}
      />
    </div>
  )
}

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'id'> {
  /** Every field has a label. A placeholder is an example, never the label. */
  readonly label: string
  /** Keep the label for assistive technology, hide it on screen — for a search field in a toolbar. */
  readonly labelHidden?: boolean
  readonly help?: ReactNode
  /** What went wrong and how to fix it. Its presence marks the field invalid. */
  readonly error?: ReactNode
}

/** A labelled text input whose help or error is linked to it, so assistive technology reads them with the field. */
export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, labelHidden, help, error, type = 'text', ...rest },
  ref,
) {
  const id = useId()
  const helpId = help ? `${id}-help` : undefined
  const errorId = error ? `${id}-error` : undefined
  return (
    <div className="desk-field" data-invalid={error ? true : undefined}>
      <label htmlFor={id} className="desk-label" data-hidden={labelHidden || undefined}>
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        type={type}
        className="desk-input"
        aria-invalid={error ? true : undefined}
        aria-describedby={[errorId, helpId].filter(Boolean).join(' ') || undefined}
        {...rest}
      />
      {error && <span id={errorId} className="desk-error">{error}</span>}
      {help && !error && <span id={helpId} className="desk-help">{help}</span>}
    </div>
  )
})

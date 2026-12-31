import { useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

/*
 * A table of rows people read, sort and choose from. It renders what it is
 * given: no paging, no fetching, no opinion about where the rows came from.
 */

export interface Column<Row> {
  readonly key: string
  readonly header: ReactNode
  /** Defaults to `row[key]` when the key names a field. */
  readonly render?: (row: Row) => ReactNode
  readonly align?: 'start' | 'end'
  /** Figures line up and sort as numbers when this is set. */
  readonly numeric?: boolean
  readonly sortable?: boolean
  readonly width?: string
}

export interface Sort {
  readonly key: string
  readonly direction: 'ascending' | 'descending'
}

export interface TableProps<Row> {
  readonly rows: readonly Row[]
  readonly columns: readonly Column<Row>[]
  readonly rowId: (row: Row) => string
  /** The accessible name, e.g. "Rides". */
  readonly label: string
  /** One id, or several when `selection` is `multiple`. */
  readonly selected?: string | readonly string[] | null
  /** Default `single`. `multiple` adds ⌘/Ctrl to add one and Shift for a run. */
  readonly selection?: 'single' | 'multiple'
  readonly onSelect?: (id: string, row: Row) => void
  /** Called instead of `onSelect` when `selection` is `multiple`. */
  readonly onSelectionChange?: (ids: string[]) => void
  /** Enter, or a double click. With `chooseOn="key"`, a double click only: Return chooses. */
  readonly onActivate?: (id: string, row: Row) => void
  /**
   * When a single selection changes. `focus` (the default): the arrow keys choose as they move. `key`: the arrow
   * keys, Home and End only move the focus, and Space, Return or a click choose, as a single-selection list does
   * where each choice changes something (a voice, say). Multiple selection always chooses with the keys it names.
   */
  readonly chooseOn?: 'focus' | 'key'
  /** A narrow first column that marks the chosen row with a ✓. Hidden from assistive technology: the row says it. */
  readonly chosenMark?: boolean
  readonly sort?: Sort | null
  readonly onSortChange?: (sort: Sort) => void
  readonly empty?: ReactNode
  /** Extra props for each row — how a row becomes draggable. */
  readonly rowProps?: (row: Row) => Record<string, unknown>
}

/*
 * A cell of text takes its own direction inline, as `<bdi>` would (desk#487): a right-to-left name keeps its punctuation
 * at its own end. Not the cell itself, which would align a right-to-left name to the far side of its column and move
 * the last column's room for the scroll bar; nor an element an app renders, which may be a block, and is the app's to mark.
 */
const cell = <Row,>(row: Row, column: Column<Row>): ReactNode => {
  const content = column.render ? column.render(row) : ((row as Record<string, unknown>)[column.key] as ReactNode)
  return typeof content === 'string' ? <span dir="auto">{content}</span> : content
}

export function Table<Row>({
  rows,
  columns,
  rowId,
  label,
  selected,
  selection = 'single',
  onSelect,
  onSelectionChange,
  onActivate,
  sort,
  onSortChange,
  empty,
  rowProps,
  chooseOn = 'focus',
  chosenMark = false,
}: TableProps<Row>) {
  const body = useRef<HTMLTableSectionElement>(null)
  const anchor = useRef<number>(0)
  const chosen = selected == null ? [] : Array.isArray(selected) ? selected : [selected as string]
  const isChosen = (id: string) => chosen.includes(id)
  const selectable = Boolean(onSelect || onSelectionChange)
  // Chosen by key: moving the focus is not choosing, so a list whose every choice changes something can be read.
  const byKey = chooseOn === 'key' && selection === 'single'

  const choose = (index: number, modifiers: { readonly add?: boolean; readonly range?: boolean } = {}) => {
    const row = rows[index]
    if (!row) return
    const id = rowId(row)
    if (selection === 'multiple' && onSelectionChange) {
      if (modifiers.range) {
        const [from, to] = [Math.min(anchor.current, index), Math.max(anchor.current, index)]
        onSelectionChange(rows.slice(from, to + 1).map(rowId))
      } else if (modifiers.add) {
        anchor.current = index
        onSelectionChange(isChosen(id) ? chosen.filter(x => x !== id) : [...chosen, id])
      } else {
        anchor.current = index
        onSelectionChange([id])
      }
      return
    }
    anchor.current = index
    onSelect?.(id, row)
  }

  const focusRow = (index: number, modifiers: { readonly range?: boolean } = {}) => {
    const clamped = Math.max(0, Math.min(index, rows.length - 1))
    if (!rows[clamped]) return
    if (!byKey) choose(clamped, modifiers)
    body.current?.querySelectorAll<HTMLElement>('tr')[clamped]?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTableSectionElement>) => {
    const index = [...(body.current?.querySelectorAll('tr') ?? [])].indexOf(document.activeElement as HTMLTableRowElement)
    if (index < 0) return
    const row = rows[index]
    switch (event.key) {
      case 'ArrowDown': focusRow(index + 1, { range: event.shiftKey }); break
      case 'ArrowUp': focusRow(index - 1, { range: event.shiftKey }); break
      case 'Home': focusRow(0, { range: event.shiftKey }); break
      case 'End': focusRow(rows.length - 1, { range: event.shiftKey }); break
      case ' ': if (selection === 'multiple') choose(index, { add: true }); else if (byKey) choose(index); break
      case 'Enter':
        if (byKey) choose(index)
        else if (row) onActivate?.(rowId(row), row)
        break
      default: return
    }
    event.preventDefault()
  }

  const toggleSort = (column: Column<Row>) => {
    if (!column.sortable || !onSortChange) return
    const direction = sort?.key === column.key && sort.direction === 'ascending' ? 'descending' : 'ascending'
    onSortChange({ key: column.key, direction })
  }

  if (!rows.length && empty) return <div className="desk-table-empty">{empty}</div>

  return (
    <div className="desk-table-wrap">
      {/* Rows that can be chosen make it a grid: a plain table's rows cannot say they are selected. */}
      <table
        className="desk-table"
        role={selectable ? 'grid' : undefined}
        aria-label={label}
        aria-multiselectable={selection === 'multiple' || undefined}
      >
        <thead>
          <tr>
            {chosenMark && <th className="desk-table-mark" aria-hidden="true" />}
            {columns.map(column => (
              <th
                key={column.key}
                scope="col"
                style={column.width ? { width: column.width } : undefined}
                data-align={column.align ?? (column.numeric ? 'end' : 'start')}
                aria-sort={sort?.key === column.key ? sort.direction : column.sortable ? 'none' : undefined}
              >
                {column.sortable && onSortChange ? (
                  <button type="button" className="desk-table-sort" onClick={() => toggleSort(column)}>
                    {column.header}
                    <span aria-hidden="true">{sort?.key === column.key ? (sort.direction === 'ascending' ? '↑' : '↓') : ''}</span>
                  </button>
                ) : (
                  column.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody ref={body} onKeyDown={onKeyDown}>
          {rows.map((row, index) => {
            const id = rowId(row)
            const isSelected = isChosen(id)
            return (
              <tr
                key={id}
                // One tab stop for the whole table; arrow keys move within it.
                tabIndex={isSelected || (!chosen.length && index === 0) ? 0 : -1}
                aria-selected={selectable ? isSelected : undefined}
                data-selected={isSelected || undefined}
                onClick={event => choose(index, { add: event.metaKey || event.ctrlKey, range: event.shiftKey })}
                onDoubleClick={() => onActivate?.(id, row)}
                {...rowProps?.(row)}
              >
                {chosenMark && (
                  <td className="desk-table-mark" aria-hidden="true">
                    {isSelected ? '✓' : ''}
                  </td>
                )}
                {columns.map(column => (
                  <td key={column.key} role={selectable ? 'gridcell' : undefined} data-align={column.align ?? (column.numeric ? 'end' : 'start')} data-numeric={column.numeric || undefined}>
                    {cell(row, column)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

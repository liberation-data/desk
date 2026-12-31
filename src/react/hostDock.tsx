import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import type { HostDockEntry, HostDockItem } from '../core/hosted.js'
import type { DeskState } from '../core/types.js'
import type { Desk } from '../core/desk.js'
import { markerOf } from './app.js'
import { useDesk, useDeskState } from './context.js'
import type { DockEntry, DockItem } from './Dock.js'
import { statusOf, windowOf } from './dockStatus.js'
import { useHost } from './hosted.js'

/*
 * A DOCK SOMEBODY ELSE DRAWS.
 *
 * In hosted mode one dock serves several apps, drawn by the host. Each app's dock sends its entries
 * as data — label, image, badge, and whether the item's windows are open — and the host sends back
 * the id of the item chosen, which runs here as a click on the drawn dock would.
 */

/** The dock as plain data, and the item each id opens. */
export interface HostDockModel {
  readonly model: readonly HostDockEntry[]
  readonly run: ReadonlyMap<string, DockItem>
}

/** A badge as text: none for null, undefined or a boolean; numbers and strings as they are; anything else drawn as a dot. */
export const badgeText = (badge: ReactNode): string | undefined =>
  badge == null || typeof badge === 'boolean' ? undefined : typeof badge === 'string' || typeof badge === 'number' ? String(badge) : ''

function itemModel(item: DockItem, state: DeskState): HostDockItem {
  const badge = badgeText(item.badge)
  return {
    type: 'item',
    id: item.id,
    label: item.label,
    ...(item.description === undefined ? {} : { description: item.description }),
    ...(item.name === undefined ? {} : { name: item.name }),
    ...(item.image === undefined ? {} : { image: item.image }),
    ...(badge === undefined ? {} : { badge }),
    ...(item.disabled ? { disabled: true } : {}),
    ...statusOf(state, [item]),
  }
}

/** Turns dock entries into what a host can draw, as the desk stands now. */
export function hostDockModel(entries: readonly DockEntry[], state: DeskState): HostDockModel {
  const run = new Map<string, DockItem>()
  const model = entries.flatMap((entry): HostDockEntry[] => {
    switch (entry.type) {
      case 'separator':
        return [{ type: 'separator', id: entry.id }]
      case 'settings':
      case 'about':
        // The host's frame has the one Settings and About: the app's places for them are not drawn.
        return []
      case 'item':
        run.set(entry.id, entry)
        return [itemModel(entry, state)]
      case 'stack': {
        // Settings and About placed in a stack are the host's too: dropped, and the stack with them if it empties.
        const items = entry.items.filter(item => !markerOf(item))
        for (const item of items) run.set(item.id, item)
        if (!items.length) return []
        return [
          {
            type: 'stack',
            id: entry.id,
            label: entry.label,
            ...(entry.image === undefined ? {} : { image: entry.image }),
            items: items.map(item => itemModel(item, state)),
          },
        ]
      }
    }
  })
  // What was taken out can leave a rule with nothing on one side (a system group of only Settings and About).
  return { model: tidyRules(model), run }
}

/**
 * The entries without a rule at either end or doubled: one with nothing on one side, as a group with nothing
 * in it yet leaves (no pins kept) or one whose items were taken out. The drawn dock and a host's draw the same.
 */
export function tidyRules<T extends { readonly type: string }>(entries: readonly T[]): T[] {
  const kept = entries.filter((e, i) => e.type !== 'separator' || (i > 0 && entries[i - 1]?.type !== 'separator'))
  return kept.at(-1)?.type === 'separator' ? kept.slice(0, -1) : kept
}

/** Opens a dock item's window, or runs its own `onSelect`, as clicking it on a drawn dock does. */
export function selectDockItem(desk: Desk, item: DockItem): void {
  if (item.disabled) return
  if (item.onSelect) item.onSelect()
  else desk.open(windowOf(item))
}

/**
 * The dock in hosted mode. Draws nothing. Sends the host the entries whenever they or the desk
 * change, and runs the item the host says was chosen. A right-click menu, pinning and dragging
 * stay with the drawn dock: a host offers its own.
 */
export function HostedDock({ entries }: { readonly entries: readonly DockEntry[] }) {
  const host = useHost()
  const desk = useDesk()
  const state = useDeskState()
  const { model, run } = hostDockModel(entries, state)
  const latest = useRef(run)
  latest.current = run
  const key = JSON.stringify(model)

  useEffect(() => {
    host?.setChrome({ dock: model })
    // key stands for the model's contents, which is rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, key])

  useEffect(() => {
    if (!host) return undefined
    const stop = host.onCommand('dock', id => {
      const item = latest.current.get(id)
      if (item) selectDockItem(desk, item)
    })
    return () => {
      stop()
      host.setChrome({ dock: [] })
    }
  }, [host, desk])

  return null
}

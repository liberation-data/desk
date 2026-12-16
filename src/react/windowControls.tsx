import type { ReactNode } from 'react'
import type { Look } from '../core/look.js'
import type { DeskLayout } from './Desktop.js'

/* A window's close, minimize and zoom: a Desk window's in its title bar, and the host window's in a menu bar that is its frame (MenuBar's `frame`). */

type ControlGlyph = 'close' | 'minimize' | 'maximize' | 'restore'

/*
 * What each control does, drawn rather than lettered: a font puts its own cross where it likes, and
 * these are 12px wide. On a Mac the marks come up together when the pointer arrives over the cluster,
 * so a control is never chosen on colour alone, and zoom has one mark whichever way it goes. GNOME
 * and Windows show their marks all the time, and draw maximize and restore differently, as they do.
 */
const MAC = {
  close: <path d="M4.1 4.1 7.9 7.9M7.9 4.1 4.1 7.9" />,
  minimize: <path d="M3.6 6h4.8" />,
  maximize: <path d="M3.8 3.8h2.6L3.8 6.4zM8.2 8.2H5.6L8.2 5.6z" fill="currentColor" stroke="none" />,
}

const GLYPHS: Record<Look, Record<ControlGlyph, ReactNode>> = {
  mac: { ...MAC, restore: MAC.maximize },
  gnome: {
    close: <path d="M3.5 3.5 8.5 8.5M8.5 3.5 3.5 8.5" />,
    minimize: <path d="M3.5 8.5h5" />,
    maximize: <path d="M3.5 3.5h5v5h-5z" />,
    restore: <path d="M5 3h4v4M3 5h4v4H3z" />,
  },
  windows: {
    close: <path d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5" />,
    minimize: <path d="M2 6h8" />,
    maximize: <path d="M2.5 2.5h7v7h-7z" />,
    restore: <path d="M4 2.5h5.5V8M2.5 4H8v5.5H2.5z" />,
  },
}

const Glyph = ({ look, control }: { readonly look: Look; readonly control: ControlGlyph }) => (
  <svg className="desk-control-glyph" viewBox="0 0 12 12" aria-hidden="true">
    {GLYPHS[look][control]}
  </svg>
)

export interface WindowControlsProps {
  readonly look: Look
  readonly layout: DeskLayout
  readonly filled: boolean
  readonly onClose: () => void
  readonly onMinimize: () => void
  readonly onZoom: () => void
}

/**
 * Close, minimize and zoom, in the platform's order and in the document in that order — never
 * reordered by CSS — so Tab walks them the way they read. One window at a time offers only Close.
 */
export function WindowControls({ look, layout, filled, onClose, onMinimize, onZoom }: WindowControlsProps) {
  const close = (
    <button key="close" type="button" className="desk-control" data-control="close" aria-label="Close" onClick={onClose}>
      <Glyph look={look} control="close" />
    </button>
  )
  if (layout !== 'desktop') return <div className="desk-controls">{close}</div>
  // Off the desk, still open: nothing is unmounted, so nothing inside it is lost.
  const minimize = (
    <button key="minimize" type="button" className="desk-control" data-control="minimize" aria-label="Minimize" onClick={onMinimize}>
      <Glyph look={look} control="minimize" />
    </button>
  )
  // The same act everywhere — fill the desk and back — named and drawn the way each platform does.
  const label = look === 'mac' ? 'Zoom' : filled ? 'Restore' : 'Maximize'
  const zoom = (
    <button key="mode" type="button" className="desk-control" data-control="mode" aria-label={label} onClick={onZoom}>
      <Glyph look={look} control={filled ? 'restore' : 'maximize'} />
    </button>
  )
  return <div className="desk-controls">{look === 'mac' ? [close, minimize, zoom] : [minimize, zoom, close]}</div>
}

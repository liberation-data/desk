/**
 * HOW A DOCK FITS ITS ROOM (HIG §4, desk#274). A dock never draws past its panel: when its buttons do not
 * fit the length its edge allows, they first grow smaller, as a Mac's dock does, down to a least size,
 * and only then do the entries the dock may fold go into one More stack, from the end.
 *
 * Measured, not configured: what a button costs along the dock is its size and the gap after it, and the
 * rest (padding, rules, their margins) is what the dock's length was less that. So the same arithmetic
 * holds for every look, text size and side.
 */

/** What was measured of a dock as it is drawn now. */
export interface DockMeasure {
  /** The longest the dock may be along its edge, inside its border. */
  readonly room: number
  /** How long its content is now, inside its border (overflow included). */
  readonly length: number
  /** How many buttons it draws now, a More stack counted as one. */
  readonly buttons: number
  /** The button size it is drawn at now. */
  readonly size: number
  /** The gap between neighbours along the dock. */
  readonly gap: number
  /** How many entries are folded now (0 when there is no More stack). */
  readonly folded: number
}

/** The sizes a dock may take, and how many of its entries may fold. */
export interface DockLimits {
  /** Its size where everything fits. */
  readonly largest: number
  /** The smallest it grows before folding. */
  readonly least: number
  /** How many entries may fold into More. */
  readonly foldable: number
}

/** The size to draw a dock's buttons at, and how many entries to fold into More. */
export interface DockFit {
  readonly size: number
  readonly folded: number
}

/**
 * The size and folding that fit [measure] into its room within [limits]. Folding takes at least two
 * entries, since one More in place of one entry saves nothing. With nothing left to fold, the dock
 * keeps its least size and runs long: its panel still clips it, and that is for the host to avoid.
 */
export function dockFit(measure: DockMeasure, limits: DockLimits): DockFit {
  const { room, length, buttons, size, gap, folded } = measure
  const { largest, foldable } = limits
  const least = Math.min(limits.least, largest)
  // Every button as if none were folded, and what the dock costs without them.
  const all = buttons - (folded > 0 ? 1 : 0) + folded
  const rest = length - buttons * (size + gap)
  const fits = (count: number, at: number) => rest + count * (at + gap) <= room + 0.5
  if (all <= 0) return { size: largest, folded: 0 }
  if (fits(all, least)) {
    const grown = Math.floor((room - rest) / all - gap)
    return { size: Math.max(least, Math.min(largest, grown)), folded: 0 }
  }
  // At the least size: fold until the rest and one More fit.
  const roomFor = Math.floor((room - rest + 0.5) / (least + gap))
  const fold = Math.min(foldable, Math.max(2, all + 1 - roomFor))
  return { size: least, folded: fold >= 2 ? fold : 0 }
}

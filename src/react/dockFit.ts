/**
 * HOW A DOCK FITS ITS ROOM (HIG §4, desk#274). A dock never draws past its panel: when its buttons do not
 * fit the length its edge allows, they first grow smaller, as a Mac's dock does, down to a least size,
 * and only then do the entries the dock may fold go into one More stack, from the end.
 *
 * Worked out, not fed back: the length a dock takes at a size and a fold is its padding, its buttons, its
 * rules and the gaps between them, and every one of those is either fixed by its stylesheet or known from
 * its entries before they are drawn. So the answer depends on the room and the entries alone, never on how
 * the dock was drawn last, and it cannot take turns between two answers.
 */

/** What a dock's stylesheet makes each part of it cost along its edge. */
export interface DockCosts {
  /** The longest the dock may be along its edge, inside its border. */
  readonly room: number
  /** Its padding at both ends together. */
  readonly padding: number
  /** The gap between neighbours. */
  readonly gap: number
  /** A rule's length along the dock, its margins included. */
  readonly rule: number
}

/** How many buttons and rules a dock draws with so many entries in More (a More stack counted as a button). */
export interface DockShape {
  readonly buttons: number
  readonly rules: number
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

/** The length a dock of [shape] takes at [size]. */
export const dockLength = (costs: DockCosts, shape: DockShape, size: number) =>
  costs.padding + shape.buttons * size + shape.rules * costs.rule + Math.max(0, shape.buttons + shape.rules - 1) * costs.gap

/** The largest whole size, up to the largest, at which [shape] fits, or null if it does not fit even at [least]. */
function sizeFor(costs: DockCosts, shape: DockShape, largest: number, least: number): number | null {
  if (shape.buttons === 0) return largest
  // The half px forgives rounding: the room is a whole px (clientWidth, clientHeight) while a rule or a gap may not be,
  // so a dock may come out up to half a px longer than its room — about 1 px at worst with the room's own rounding.
  const size = Math.min(largest, Math.floor((costs.room - dockLength(costs, shape, 0) + 0.5) / shape.buttons))
  return size >= least ? size : null
}

/**
 * The size and folding that fit a dock into its room: everything at the largest size that fits, down to the least;
 * then, at the least, the fewest entries folded (never one, since a More in place of one entry saves nothing) for
 * the rest to fit. [shapeOf] says what the dock draws with so many folded. With nothing left to
 * fold the dock keeps its least size and runs long: its panel still clips it, and that is for the host to avoid.
 * [held], when given, keeps the fold at that and fits the size alone, as while the keyboard is in the dock.
 */
export function dockFit(costs: DockCosts, limits: DockLimits, shapeOf: (folded: number) => DockShape, held?: number): DockFit {
  const least = Math.min(limits.least, limits.largest)
  const at = (folded: number) => sizeFor(costs, shapeOf(folded), limits.largest, least)
  if (held !== undefined) return { size: at(held) ?? least, folded: held }
  const whole = at(0)
  if (whole !== null) return { size: whole, folded: 0 }
  for (let folded = 2; folded <= limits.foldable; folded++) {
    if (at(folded) !== null) return { size: least, folded }
  }
  return { size: least, folded: limits.foldable >= 2 ? limits.foldable : 0 }
}

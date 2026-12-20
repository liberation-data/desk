/*
 * Windows are placed in the stage's box below a Mac's own window controls (Desktop's `frame`), so a frame's y is from
 * there, and `0` is clear of them. The stylesheet draws a free window that much lower (windows.css), and its strip, as
 * tall as `--desk-host-bar-height`, says how much: read here and nowhere else.
 */

/** How tall the row of the host window's controls is over this stage: 0 without them. */
export const hostRow = (stage: Element): number => stage.querySelector(':scope > .desk-host-strip')?.getBoundingClientRect().height ?? 0

/** Where on the screen the box its windows are placed in begins: what to take from a position there for one in a frame. */
export function stageOrigin(stage: Element): { readonly left: number; readonly top: number } {
  const { left, top } = stage.getBoundingClientRect()
  return { left, top: top + hostRow(stage) }
}

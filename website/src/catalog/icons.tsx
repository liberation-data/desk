/* The few icons the examples use: Desk's stroke style (HIG.md §2 Icons), 1.7 px at 24 px, rounded caps and joins. */

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export const PlusIcon = () => (
  <svg viewBox="0 0 24 24" {...stroke}><path d="M12 5v14M5 12h14" /></svg>
)

export const ShareIcon = () => (
  <svg viewBox="0 0 24 24" {...stroke}><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>
)

export const BikeIcon = () => (
  <svg viewBox="0 0 24 24" {...stroke}><circle cx="6" cy="16" r="4" /><circle cx="18" cy="16" r="4" /><path d="M6 16l4-8h5l3 8M10 8l2 8" /></svg>
)

export const CloudIcon = () => (
  <svg viewBox="0 0 24 24" {...stroke}><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.4 4.3 4.3 0 0 0 7 18z" /></svg>
)

export const ChipIcon = () => (
  <svg viewBox="0 0 24 24" {...stroke}><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" /></svg>
)

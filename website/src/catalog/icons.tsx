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

export const InboxIcon = () => (
  <svg viewBox="0 0 24 24" {...stroke}><path d="M3 13h5l1.5 3h5l1.5-3h5M5 5h14l2 8v6H3v-6z" /></svg>
)

export const FlagIcon = () => (
  <svg viewBox="0 0 24 24" {...stroke}><path d="M5 21V4h11l-2 4 2 4H5" /></svg>
)

export const OutboxIcon = () => (
  <svg viewBox="0 0 24 24" {...stroke}><path d="M12 15V3M7 8l5-5 5 5M4 14v6h16v-6" /></svg>
)

export const GearIcon = () => (
  <svg viewBox="0 0 24 24" {...stroke}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></svg>
)

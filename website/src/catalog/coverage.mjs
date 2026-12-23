/*
 * Which of Desk's components have no catalog page, and why (desk#442). A component is a PascalCase export of
 * src/react/index.ts that is a function or a React component object; `scripts/catalog-check.mjs` fails while one
 * is in none of: a page (components/<Name>.tsx here), NOT_DRAWN, NOT_YET. It also fails for a name listed here
 * that has a page, so NOT_YET can only shrink, and for one that is no longer exported.
 */

/** PascalCase exports that draw nothing of their own, so a page would show nothing. Each says why. */
export const NOT_DRAWN = {
  DeskProvider: 'Context only: the desk, the bus, the look and the scheme for what is under it. The catalog pages run under one.',
  DeskShell: 'Wiring: DeskProvider with a bus and a toast stack. What it draws is its children, and the toasts, which ToastProvider covers.',
  BusProvider: 'Context only: the event bus that windows publish to and hear on.',
  DragProvider: 'Context only: the drag in progress, for useDraggable and useDropTarget.',
}

/*
 * Components that draw something and have no page yet: desk#442's later phases. Take a name off as its page lands;
 * the check fails while a page and this list both have it.
 */
export const NOT_YET = [
  'AboutContent',
  'ActionSheet',
  'Alert',
  'AppearanceSettings',
  'AppFrame',
  'Checklist',
  'Chip',
  'CodeBlock',
  'Composer',
  'Content',
  'Desktop',
  'Disclosure',
  'Dock',
  'IconView',
  'InfoTip',
  'InputBar',
  'Led',
  'Loading',
  'MenuBar',
  'Outline',
  'Page',
  'PageDots',
  'Pane',
  'PaneHeader',
  'Popover',
  'PopUpButton',
  'SearchPalette',
  'Section',
  'SettingsContent',
  'Sheet',
  'Sidebar',
  'SoundsToggle',
  'Spinner',
  'Split',
  'Splash',
  'Table',
  'Tabs',
  'Thread',
  'ToastProvider',
  'Toolbar',
  'TourBar',
  'Wizard',
]

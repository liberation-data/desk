/*
 * Desk's stylesheet for the catalog's pages, from its source parts, in desk.css's own order (PARTS in
 * scripts/css.mjs, which test/website/catalog.test.ts holds this list to), so the pages show the source as it is
 * now, with no build of the package first. Then the catalog's own layout, in Desk's tokens alone.
 */
import '../../../src/css/tokens.css'
import '../../../src/css/windows.css'
import '../../../src/css/dock.css'
import '../../../src/css/menus.css'
import '../../../src/css/controls.css'
import '../../../src/css/overlays.css'
import '../../../src/css/conversation.css'
import '../../../src/css/search.css'
import '../../../src/css/setup.css'
import '../../../src/css/apps.css'
import '../../../src/css/looks.css'
import './catalog.css'

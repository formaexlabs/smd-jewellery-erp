# v1.1 — Operator-first desktop UX stabilization

## Why we changed the interface

SMD's main audience includes staff moving from handwritten stock registers and Excel sheets. The desktop software must make the most common operations obvious, keep rare specialist details out of the way, preserve stock evidence and avoid operator mistakes. This is **a UX stabilization pass on the existing v1.0 backend**, not a claim of complete SJE Plus parity.

## What changed (source implementation)

| Everyday task | New operator route |
|---|---|
| Start shift | **Home** — choose among four clear tasks |
| Add a one-off ring | **Add a jewellery piece** → identify, weigh, add photo, save |
| Add optional design/diamond metadata | Expand **Metal, diamond & gemstone breakdown**, **Design, size & hallmark**, or **Advanced classification** only when needed |
| Locate a tag | **Ctrl+K** (or click top search), type tag/design, Enter → **Find & manage jewellery** |
| Browse 500 distinct rings | Photo-first table; metal, exact weights, holder/location, status and details action; pagination preserved |
| Search advanced details | Expand **More filters** — purity, colour, shape, cut, carats and gram ranges |
| Start over | **Clear filters** |
| Give 50 tagged items to X | **Give / receive stock** → **Issue tagged pieces** → choose recipient → scan/paste 50 *distinct* tags; duplicate count is shown live |
| Record partial return | Filter by holder → tick the physically returned tags → **Receive selected** → confirm actual stock receipt |
| Check physical stock | **Count physical stock** → create count → scan tags → review variance |
| Work with rare modules | Open **Buying & selling**, **Workshop** or **Records & setup** in the sidebar |

The legacy full professional features remain accessible; the navigation has 20 total destinations, but only five daily destinations appear until the operator opens another group. No stock or accounting state is changed simply by filtering, searching or opening help.

## Safeguards introduced

- A global search uses the existing permission-checked inventory search, not unrestricted direct database access.
- Inventory search retains keyboard focus and cursor during asynchronous list refreshes.
- Asynchronous render sequencing prevents an old search response overwriting a newer page.
- Stock-save submit buttons are locked during a request. Errors stay in the dialog, with the entered values preserved. Closing a modified form asks before discarding unsaved details.
- Bulk issue tag lists get immediate duplicate and volume hints, while the backend retains final ownership, custody, reservation and stock integrity validation.
- 20 destinations remain reachable via keyboard; focus outlines, accessible labels, semantic buttons and reduced-motion styling are included.
- CSS is separate (`static/ux.css`), so the existing workflow JavaScript and historical styling can be reviewed or reverted independently.
- The product remains local-first and desktop-focused. This release does **not** install new fonts, remote JS libraries, telemetry or subscriptions.

## Operator acceptance script (use **fictional tags**)

1. Sign in and use the **Home** task cards. Verify every task opens the correct form/screen.
2. Create one ring, with distinct tag, shared style code, gross metal weight and photo. Optional groups must expand and collapse; save errors must appear inline.
3. Find it using top search (Ctrl+K), then search by style; check filters/sorting and full details.
4. Add a customer X, issue a few uniquely tagged pieces to X. Confirm live tag count and duplicate warning. Return one tag and confirm the others remain outstanding.
5. Start a physical stock count, scan tags and compare missing vs unexpected results.
6. Print a label and scan it back; confirm exactly the same unique tag.
7. Try a narrow desktop/mobile width; verify search, modal fields and navigation stay usable.
8. Check keyboard-only Tab/Shift+Tab, visible focus and Escape closing dialogs.
9. Restart the **local Windows desktop build** and verify persisted data; restore a backup on a clean machine before any production adoption.

## Verification and explicit limits

- Backend invariants: existing 63 passing tests retained, plus new operator-UX contract tests.
- Headless UI-generated markup can be checked with Node.js, without a full browser.
- Direct Chromium navigation to the local running test server was blocked by environment policy (`net::ERR_BLOCKED_BY_ADMINISTRATOR`), so **full visual browser acceptance was not completed here**.
- Actual pywebview/WebView2 Windows `.exe` packaging, physical scanner/scale/printer compatibility, backup restore, permissions under multiple roles and workday-scale operator testing remain **open acceptance items**.
- The dedicated SMD Supabase project remains separate and optional; this desktop UI release changes no live Supabase tables.

## Release scope recommendation

Freeze feature expansion. Next stabilization loops should use test runs with real staff and their representative **non-sensitive sample inventory**, with priority on findability, one-piece data entry, error recovery, handovers, and accurate physical counts. Work on advanced manufacturing costing and financial allocation only after the specific stock/mass-balance acceptance cases are understood. The application is still a development prototype and should not be trusted as the only copy of real stock or financial records.

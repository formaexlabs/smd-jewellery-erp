# SMD v2 — DESIGN.md

**Surface mode: OPERATE.** Interface purpose: locate, compare, move and audit valuable physical goods quickly, especially at wholesale counter and stock desk. We are designing a working instrument, not a marketing dashboard.

## Art direction

**Poised / uniform workflow rhythm / tactile motion.** Inspired by precise trading ledgers, inspection trays and instrument panels; original SMD identity, not a copied SJE Plus UI.

Do not place a giant logo, hero banner, filler KPI cards, artificial “AI magic” or blurred neon on the first screen. Avoid purple gradients, decorative glass effects, massive radii, nested cards, unreadable microtext and generic enterprise copy. Keep one prominent working table and one optional inspector.

## Semantic visual tokens (initial, to be validated on Windows)

- Primary ink `#152C39`; secondary ink `#314B58`; supporting copy `#60717A`.
- Main application background `#F5F6F3`; panels `#FFFFFF`; muted panels `#EFF2F0`.
- Hairline borders `#DCE2E3`; accent brass `#AC7C38` reserved for priority actions or selected records, never for every card.
- Semantic status colours: actual green success, amber review/overdue, muted blue in transit, red verified error. Always show text, not colour alone.
- One readable Windows-native body typeface, `Segoe UI` or an approved licensed equivalent; monospace/tabular numbers for tags, weights, INR and carats. Brand letters may retain the approved existing SMD logo.
- Spacing increments 4/8/12/16/24/32px; radius 4/6/8px for controls and panels, no 24px pill cards.
- Comfortable table row 44–48px; compact 34–38px. Density set by the operator; no miniaturized entire UI.
- Fast interactions should look instant (<150ms). Drawer transitions 180–220ms maximum, no spring bounce; respect `prefers-reduced-motion`.

## SMD 2026 operator palette — reference-inspired, independently designed

The Zaveri Bazaar competitive UX pass retains the useful **tag-ledger + working table + image inspector** pattern and does not copy any vendor stylesheet, screenshots, code, trademarks or icons.

| Purpose | Token | Hex | Intended use |
| --- | --- | --- | --- |
| Brand anchor | `--navy` | `#122D3A` | Persistent left navigation; SMD wordmark |
| Primary text | intrinsic | `#193440` | Actual stock facts and vouchers |
| Primary action/accent | `--accent` | `#16685D` | Interactive selection, active views, sortable headings |
| Deep action text | `--accent-dark` | `#0D554B` | Readable teal labels and tag links |
| Brand metal accent | `--brass` | `#AF854D` | Small selections and premium emphasis, not every control |
| Main canvas | intrinsic | `#F4F7F5` | Low-glare neutral background |
| Surfaces | `--surface` | `#FFFFFF` | Tables and inspection forms |
| Hairline | `--line` | `#D9E3E1` | Subtle hierarchy with no nested heavy boxes |
| Selected chip | `--accent-soft` | `#E8F3EF` | Active predefined stock views |
| Safety / evaluation | `--gold-soft` | `#FAF2E6` | Distinct fictional pilot banner |

**Typography:** Windows-native Segoe UI, restrained 12px tabular cells and 24px work-screen titles; exact INR/grams/ct alignment. Do not use imported font assets without a licence.

**Interaction:** show real stock within the opening viewport, including photo-before-tag, explicit weights and right-hand inspector. Compact factual status counts are acceptable; fabricated KPIs, empty dashboards and false “live” badges are not. The deep jewellery sort builder is a single discoverable summary line when idle, expanded in place on demand. Advanced controls are visible and labelled on a single click, with active ordering summarized even while collapsed.

**Accessibility:** keyboard-visible focus, honest disabled states, metadata unit labels, text alongside status colours, full-width search and internal table scroll at narrow widths. Confirm 1440/1280/900/390px and Windows 200% DPI; do not equate local Vite build success with this visual gate.

## Exact working-screen hierarchy

1. Persistent 176–190px left rail with ONLY Inventory Management and Accounting; no explanatory paragraph under each button.
2. 48–56px top bar for context, licence/device status and global tag/party search. Real sign-in is not replaced with an insecure email textbox.
3. 40px horizontal operation selector inside workspace, no nested tab maze.
4. 56px title/actions line, prioritizing New piece / Issue Jangad / Receive / Scan.
5. One-line filters above the table; advanced controls are reachable but never silently active while hidden.
6. Dense, accessible stock/ledger table with sticky identity and unit-labelled columns; selected record in a 280–340px inspector.
7. Inspector only when useful, never replacing the entire working table. Collapse below register at 900px. At 200% display scale, all controls remain reachable with keyboard and scroll.
8. AI appears as a proposed field, inline discrepancy explanation, or dismissible context panel. It must not occupy permanent screen real estate.

## Practical microcopy

Use exact verbs and business nouns: “Issue Jangad”, “Receive 45 selected pieces”, “Attach photo”, “Review casting variance”, “Post voucher”, “Reverse posting”. Avoid “Submit”, “Continue”, “AI-powered insights” and “Everything at a glance”.

Error example: “This tag is already recorded as RNG-01024. Open its record or enter the correct physical tag.” Empty state example: “No jewellery matches these filters. Clear filters to search the full register.” A source error must say whether it saved or did not save a record.

## Accessibility and states

Tab order mirrors visual order; Enter and Space activate normal controls; Escape closes contextual inspector/dialog without losing selection; Ctrl+K and / may start stock search unless a text field is focused. Keep selected table row and focused control stable when asynchronous requests finish, including pagination/label printing. Provide hover, active, focus-visible, disabled, validation, empty, busy and offline states. No real-looking fake monetary totals or fake successful postings.

## Iconography

Use ONE icon family per build, with coherent stroke width and consistent 16/18/20px sizes. The uploaded Better Icons package is a discovery CLI, not a font/icon asset licence. Choose named Lucide/Tabler icons and include only icons legally retrieved for this app; avoid mixing emojis and three unrelated icon libraries.

## Review gate

Review at 1440x900, 1280x720, 900x700, 375x812 and Windows 200% scaling. Measure horizontal table clipping, overlapping controls, contrast, keyboard completion, escape/cancel paths, and meaningful task completion. Fail the screen if a stock clerk cannot see real tagged rows in the opening viewport. Vendor reference screens cannot replace field feedback from real jewellers.

## Reference-driven split-grid spec — SMD v4 (18 November 2026)

The owner provided a screenshot of an aviation stock-register application showing a **dense tabular catalogue alongside a right-hand selected-stock inspector**. Reinterpret its operator layout principles for jewellery; do not copy proprietary AeroTrack assets, styles, logo or code. The new **independent HTML-only SMD v4 browser concept** implements this original SMD interpretation with fictional records; it is not installed or connected to the ERP.

### Core visual and information model

- Two main workspaces remain Inventory Management and Accounting; each opens to a REAL work register, not giant dashboard cards. The top operation strip links Stock, Jangad, Diamond, Manufacturing and Count; Accounting has Vouchers, Ledgers, Rates, Settlements and Reports.
- Maintain a **194px navy rail** with a restrained SMD mark; off-white application background, white tables, charcoal/navy typography and sparse warm brass as selected-state accent. No artificial company KPI totals.
- Main stock grid: selection, photo/unique tag and design, item type, material/purity, separately labelled **gross g / fine gold g / diamond ct**, party/holder/location and custody. Exactly identify data type, unit and missing values. Horizontal scrolling stays inside the grid.
- Selected record is a **335px inspector** at wide widths, with **Overview | Movements | Documents**. Overview has separate **Article information** and **Inventory line item** sections (not copied “Part information”). Movements show dated source-referenced handovers; Documents show source voucher, verification state and missing evidence. Field permissions and actual records are backend responsibilities, not validated by appearance.
- At <=1060px the inspector stacks below the grid; at narrow widths the table scrolls horizontally inside its own panel, not globally. At 200% Windows scaling both tab strip and forms remain usable.
- Record photo chooser attaches only a local preview in the independent demonstration. Real storage must later support private images, upload validation, EXIF stripping and backups with verified checksums.
- The demo omits broad “AI explain” buttons. When/if AI is enabled, contextual actions only appear at a relevant uncertain document or evidenced exception, as specified in `AI.md`. No third AI workspace.
- Buttons use specific trade verbs; no jargon-only or decorative badges. Provide keyboard focus, selection, hover, density toggle, empty/error/offline states and real pending feedback when connected to actual APIs.

### Acceptance contract for the new frontend

The SMD v4 standalone concept passed Chromium-based browser tests for 1440, 1280, 900 and 390px viewport widths: no global overflow/page errors; stock search/selection, Overview/Movements/Documents switch, local photo preview, 50/45→46/4 simulated Jangad and Accounting navigation. This is **only browser concept QA**—not a Windows WebView2, auth, production backup or financial-integrity pass.

Implement a future production UI as separate well-named components (stock register, inspector, custody events, diamond profiles, ledger lines, forms, command menu) using typed APIs and explicit loading/partial failure states. **Do not copy the standalone concept's monolithic inlined JavaScript into production.** Begin with a read-only stock API adapter against an isolated test profile and independently reconciled data; only later add authorized state-changing commands.

### 4-block visual quality gate adapted from the installed design skills

1. **Direction & tokens:** explicit SMD colour, typography, density, component scales; no unrelated font or icon style.
2. **Anti-slop:** no fabricated performance metrics, neon gradients, giant blank cards, all-caps filler headings or decorative AI panels.
3. **Interaction & states:** input, keyboard, focus, hover, disabled, loading, errors, empty, retry, offline and reduced motion.
4. **Layout & optical QA:** 1440/1280/900/390px browsers, plus native Windows 900px work area and 200% DPI; no clipping, readable contrast and labelled units.

Passing these visual gates alone does not certify business features or ledger correctness.


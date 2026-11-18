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

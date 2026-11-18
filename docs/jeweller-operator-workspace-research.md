# SMD Jewellery ERP — operator-led UX research and acceptance brief
**Research date:** 18 November 2026  
**Status:** Desk research + repository audit; **not** interviews with Zaveri Bazaar jewellers and **not** a production-acceptance report.

## Evidence and boundaries
We reviewed public vendor feature descriptions and the actual SMD repository UI. Vendor marketing describes capabilities, not measured user behaviour. No access to SJE+ private source code, proprietary interface files, customer data or unlicensed assets was used. Do not visually clone their interface or assume their implementation meets our requirements.

| Public source | Capability claims relevant to real operations | SMD product implication |
| --- | --- | --- |
| [GatiSofttech SJE Plus](https://sjeplus.in/) | Stock, manufacturing, sales, accounts, department-specific loss/recovery, barcode and multi-user role control | Weight and ownership movements require auditable source-linked records, not generic dashboards |
| [SJE Plus features](https://sjeplus.in/about/) | Multiple-image entry, production bag transaction history, custom barcode tags, valuation, imports, approval and transaction logs | Image entry and physical tag lookup must be immediately visible in the inventory workspace |
| [SJE Plus add-ons](https://sjeplus.in/add-ons/) | Mobile photography, barcode/RFID, stock tracking and branches | Hardware support must remain discoverable, with real-device certification recorded separately |
| [Kreon jewellery wholesale](https://kreonsolutions.com/industries/jewellery-wholesalers/) | Karigar issues and receipts, outside job-work, custom orders, barcode tags, hallmark IDs and design photos | Group physical movement and manufacturing within Inventory Management; financial documents within Accounting |
| [Karigar ERP](https://karigarerp.in/) | Lots, artisan balances, weight/loss accounting and manufacturing control | Show in/out weights and responsible holder before posting irreversible business actions |
| [Jewellery software operator checklist](https://www.itellic.com/blog/how-to-choose-jewellery-software) | Tag-wise tracking, HUID, karigar balances, returns, daily summary and stock counts | Make daily tag finding, photo comparison, returns, reconciliation and exact quantities prominent |

### What the existing SMD source actually showed
- The old main sidebar had **21 primary destinations**, each competing for operator attention.
- Each screen already had a distinct function and the backend contracts are locked for **80 HTTP routes**. The problem is information architecture and usability, not an excuse to delete valid business functions.
- Item creation already accepted JPEG/PNG/WebP images and details already allowed follow-up photo upload. Bulk TAG.jpg matching also existed; all were insufficiently visible from the stock register.
- Stock sort options mixed dates, locations, metal grades and diamond attributes in one long selection, with a generic “high/low” direction label. This is confusing for alphabetic values.
- The old `owner` vault password is local, separate from the owner's whitelist website. Subscription and tenant authorization have **not** been integrated. Showing an email-only login would create false security.
- The screenshot showing GitHub “Not created” is inconsistent with the existing private repository, merged PRs and completed CodeRabbit review. Those strings were not present in the current `static/index.html` or `static/app.js`, so verify whether the screenshot came from an older installer or another application surface before claiming a live fix.
- The reported “-7” sorting/diamond value cannot be tied to an identified field from the provided cropped image. Capture the exact screen, field and record; don't alter financial or grading logic based on a guess.

## Decided navigation structure
Only **two** sidebar destinations:
1. **Inventory Management** — stock register and photo identification, diamonds, vaults, imports, Jangad/approvals, physical count, reconciliation, piece/movement history, karigar job bags, manufacturing stages, scanners/scales/labels.
2. **Accounting** — purchase receipts, customer orders, sales/dispatch, returns, ledger accounts, settlements, and parties.

All 20 existing specialist destinations remain one click from their categorized **workspace home**. Specialists provide a clear “back to all workspace tools” action. The global stock-tag lookup remains available throughout. Advanced sorting and filters remain visible and categorized; they are not removed or concealed behind a developer/expert mode.

## Operator-grade workflows for acceptance
### Inventory
- Scan or type a unique tag; find **photo, status, gross/fine metal, diamond ct, ownership, location, person holding it** without guessing which screen to visit.
- Add a piece: unique tag, design (may repeat), metal/purity, gross weight, stone detail, HUID/size and **photo**. The file control must be visible; invalid uploads must explain the problem, and saved stock must not silently lose photos.
- Hand 50 tags to a party on an exhibition/Jangad voucher at **₹0 charge** without changing recorded stock cost or legal ownership. Return 45 tags, leaving exactly 5 outstanding. Verify each tag, physical holder, original value and audit trail.
- Issue metal to a karigar; record source/destination, job bag, 4-decimal material weights, process stage, recovery and loss evidence. No silent cost or stock corrections.
- Scan physical stock against the recorded book. Show discrepancies as reviewable exceptions. Test actual barcode readers, label printers and weighing-scale protocols.
### Accounting
- Distinguish a purchase receipt from goods-on-approval, customer order from posted sale, internal invoice from statutory tax invoice.
- Show financial source references, statuses, ledgers, INR vs metal-unit balances, immutable postings, reversals and receivables.
- Reconcile five outstanding Jangad tags to no sale, no receivable and unchanged stock value.
- Provide clear validation before any irreversible post, cancel, return or transfer.

## Usability acceptance — real jeweller participation required
Recruit **at least three operators** representing: a counter/stock operator, a manufacturing/Jangad clerk and an owner/accountant from an actual wholesale jeweller workflow (ideally Zaveri Bazaar). Obtain consent and use synthetic data. Observe tasks on the Windows installer at realistic laptop widths (including 900px), with ordinary barcode devices and printers.

Record **time to find a tag, number of misclicks, number of wrong-document selections, photo-upload completion, reconciliation errors, accessibility, and task recovery after interruption**. Never state that Zaveri Bazaar jewellers endorsed the redesign until this research actually happens.

## Release gates still open
- Secure licence identity and tenant isolation without an insecure email-only bypass (issue #10).
- Independent verified metal/stock and financial reference corpus, fault injection, no unexplained variances (issue #11).
- Signed Windows installer install/upgrade/uninstall, photo-preserving backup/restore and physical devices (issue #12).
- Operator testing, 200% zoom, screen-reader checks, dark/light contrast and keyboard focus including dialogs (issue #13).

The current redesign is **phase 1 of the interface architecture**, not certification that production-grade feature depth or jeweller usability has been achieved.

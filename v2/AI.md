# SMD v2 — where AI belongs

**Not a general-purpose chat panel glued over accounting.** AI should appear at the exact operator decision or input where a suggestion saves work. It is strictly optional; the ERP must work offline without it. No model can certify physical purity, diamond authenticity, mass, market price or statutory compliance.

## AI features and approval boundaries

| Work point | Proposed assist | AI output | Server/operator gate |
| --- | --- | --- | --- |
| Item intake | Suggest product category, design description and photo grouping | Structured *draft* fields, source photo reference, confidence and abstentions | User accepts/rejects field-wise; measured mass is never AI-inferred |
| Photo library | Find visually similar designs, catch apparent duplicate photos | Candidate matches for human comparison | Unique tag and owned-stock rules remain deterministic |
| Diamond certificate | Extract lab name, reference, 4Cs, origin as **reported** | Text + bounding/source crop and unverified status | Actual certificate check from authorized issuer required; no grading from photo |
| Stock search | Convert Hindi/Gujarati/English operator requests into filters | Whitelisted typed search-plan and result links | Tenant/role permission checked before query; never arbitrary AI SQL |
| Jangad | Read recorded issues/returns, explain remaining tags and overdue records | Draft summary with voucher links | Cannot mark return, issue, sale or liability as posted |
| Manufacturing | Explain stage and material discrepancies | Exception narrative citing deterministic gram/ct differences | Recovery/loss requires measurement evidence and approval |
| Purchasing | Read authorized purchase memo images | Draft supplier, tags, weights and source document fields | Invoice and stock entry are operator reviewed; no silent posting |
| Accounting | Explain unposted vouchers, account balances and mismatches | Read-only memo citing ledger/source lines | Never chooses rate, posts journal, reverses or sends payment |
| Reporting | Answer questions about reconciled dated snapshots | Source-bound explanation with cutoff, units, unknowns | No money/metal mixing; no fabricated totals or certainty |
| Help desk | Explain which operation to open or what a field means | Contextual guidance and shortcut to feature | Untrusted source data cannot change tool permissions |

## Proposed stack (not deployed)

Local desktop → current device identity/tenant authorization layer → explicit opt-in redacted task payload → Cloudflare Worker → Workers AI + optional AI Gateway → allowlisted JSON draft → local review. Start with read-only search/explanation before photo/text extraction. Use separate worker credentials, never ship bearer secrets in Windows EXE. Cloudflare secrets and rate limits belong server-side; AI Gateway logging/caching settings must be checked to prevent confidential payload retention.

**Model selection:** evaluate current multimodal, small fast instruction and escalation models against user-consented sample documents. Per-model input schemas, capability, cost and availability change; lock a version only after measured error, latency and data-control review. A more expensive model is not inherently more trustworthy.

## Strict gates before using real data

1. Secure desktop entitlements and tenant/role access; the Vercel whitelist admin project alone is NOT customer authentication.
2. Operator-visible disclosure about cloud transmission and a switch to disable AI entirely.
3. No source data or previews leak to a different tenant, model tool, cache, or log. No unattended upload of private photos, certificates or ledgers.
4. Schema and source citation validation; prompt-injection and malicious document tests.
5. Tested abstention on illegible photos, missing measurement, contradicting voucher, missing certificate or tax ambiguity.
6. All AI outputs remain editable *proposals*; business commands use existing deterministic validation and explicit user intent. No direct tool that posts accounts, changes price, shifts ownership or closes exceptions.
7. Cost/neuron and concurrency caps, explicit network timeout and reliable offline UI.

**Pilot evidence:** representative consented/synthetic gold/diamond records, 50/45 Jangad, 100 bad/corrupt/unknown document images, accounting ledgers with distinct units, plus false-answer and cross-tenant tests. Stop when false authority or data leakage is detected.

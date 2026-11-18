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

## Pilot priorities from gold and diamond ERP R&D (18 November 2026)

The initial UI prototype had generic “AI Explain” controls in stock, Jangad, manufacturing and Accounting. **These have been removed from the independent SMD v4 workbench design** pending demonstrated task-specific value. There is no AI processing or model call in that concept. First determine where uncertain imagery or language actually costs operators time.

| Priority | Operator step | Proposed AI task (explicitly requested) | Hard non-AI gate | Evaluation before enable |
| --- | --- | --- | --- | --- |
| P1 | Read supplier memo / old Jangad / invoice | Extract candidate fields with highlights to original evidence | Tag, weight, currency, supplier, duplicate and posting validation in code; cannot save automatically | 200 consented/synthetic docs, per-field precision/recall, unsupported-value/abstain |
| P1 | Record a diamond lab certificate | Extract **as-reported** 4Cs, lab, reference, origin fields | GIA/IGI verification through authorized sources, not model assertion; no stone grading from photo | 150 reports incl. damaged/contradictory specimens |
| P1 | Search stock by description in English/Hindi/Gujarati | Convert free text into typed permission-checked read-only filters | Exact database query on authorized company records, no LLM SQL | 150 actual-style queries, wrong-party false positives, cross-tenant denial |
| P2 | Photograph stock and prepare design data | Suggest category/description and visually similar design candidates | User confirms; tag remains unique; no gold purity or measured weight inferred | 200 consented photos, false match rate and human correction time |
| P2 | Review measured manufacturing differences | Explain **existing deterministic** material calculations using cited voucher evidence | Unexplained loss remains exception until approval and measured evidence | 100 golden job bags; zero unapproved loss acceptance |
| P2 | Prepare Jangad overdue communication | Draft reminder from confirmed outstanding voucher state | AI does not create sale, liability, return or payment | 100 records; no invented stock/account figures |
| P3 | Accountant explores source-linked voucher | Cite source docs and summarize already computed money/metal balances | Authorized ledger, separate INR/g/ct units, no posting/rate fixing | 100 CA-reviewed examples |
| P3 | Operator asks software usage question | Contextual help from approved documentation | Role gating; no fabricated feature or permission | Guided field trials and documented task completion |

### Work that must never be delegated to a generative model

Physical grams, fine-gold purity, diamond carat mass or natural/LGD authenticity, laboratory certification, billable tax computation, sauda/Bhav Cut fixation, price/rate locks, purchase/sale/jangad stock movement, settlement posting, inventory adjustment, journal posting, licence entitlement and tenant authorization. Deterministic rules and evidence should do the work; model output can be a **reviewable draft** only.

### Cloudflare Workers AI candidate research

Official Workers AI lists vision models including `@cf/moondream/moondream3.1-9B-A2B` with image query/caption/detection/structured response claims. Evaluate alongside another supported multimodal model (such as a current Gemma or Kimi candidate) **and a non-AI OCR baseline** on the same held-out authorized documents. Models, request schemas, per-neuron prices and availability evolve; pin only after benchmark, not because a model is advertised as “smartest”. Source: https://developers.cloudflare.com/changelog/post/2026-07-08-moondream3.1-workers-ai/ ; https://developers.cloudflare.com/workers-ai/models/ .

Do not upload private customer photos/ledgers until operator + tenant identity is truly implemented, the user has opted in, a Cloudflare processing contract and all logging/storage behavior are reviewed. AI Gateway logging may contain request payloads depending on controls and the account's logging path; disabling one logging setting is not a universal zero-retention guarantee. Source: https://developers.cloudflare.com/workers-ai/platform/data-usage/ and https://developers.cloudflare.com/ai-gateway/observability/logging/ .

### Measurable release gate

Ship first only **read-only, evidence-citing** assistance. Compare deterministic OCR-only and two supported models on fixed ground truth. Measure per-field precision/recall, abstention correctness, false claims, median/p95 time, corrections per task, and cost per *accepted* assist. Reject any unauthorized write, cross-tenant disclosure, model claim of lab certification, invented grams/rupees, or inability to operate when offline. Keep customer AI disabled by default until these gates pass.

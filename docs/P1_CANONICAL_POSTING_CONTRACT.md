# P1 Canonical Posting Contract — source-only, not a ledger

**Status: prepared in draft PR #29; NOT enabled for customer accounting.**

The `apps/api/src/canonical-posting.mjs` module establishes the exact
integer representation of a **future** cloud-authoritative transaction
command. It never writes to PostgreSQL, Supabase, or the local ERP.

## Scope and units

Every command carries the protocol identifier
`SMD_POSTING_COMMAND_V1`, an explicit organisation UUID, immutable
operation UUID, actor UUID, device UUID, a named business domain,
a constrained posting intent, expected versions, and balanced ledger
lines. Unknown fields (including asserted roles, approvals and
privileged flags) are rejected.

| Canonical unit | One atom | Display precision |
| --- | --- | --- |
| `INR_PAISE` | ₹0.01 | 2 decimal places |
| `GOLD_FINE_MG` | 0.001 grams fine gold | 3 decimal places |
| `SILVER_FINE_MG` | 0.001 grams fine silver | 3 decimal places |
| `PLATINUM_FINE_MG` | 0.001 grams fine platinum | 3 decimal places |
| `STONE_1E4_CT` | 0.0001 carat | 4 decimal places |

Financial and physical amounts are **nonzero signed integer strings**,
with at most 18 digits of magnitude. Plain-decimal conversion helpers
accept only the corresponding exact number of decimal places and
**never round**. There are no JavaScript floating-point calculations
in the balance check.

All commands must balance **independently for every unit**: a gold
imbalance can never be offset using rupees or diamond carats. Duplicate
account/unit lines, duplicated expected entity versions, oversized
line counts, invalid UUIDs and unsupported domains are rejected.

## Canonicalization and retries

The validator lowercases UUIDs, sorts expected entity-version references
and ledger lines using ASCII bytewise string ordering, and returns an
immutable canonical object and SHA-256 fingerprint. Equivalent reordered
commands yield the same fingerprint; changing the original quantity,
actor, device, organisation, or expected version changes that identity.
A fingerprint is a **content comparison only**, not an authorization
credential or cryptographic signature.

The eventual RPC must persist the original command, fingerprint,
operation receipt and immutable events **atomically under one
PostgreSQL transaction**, using a unique
`(organisation_id, operation_id)` key and checking that a replay's
complete canonical content matches. A lost acknowledgement must be
resolved by the original receipt lookup. Do not infer that a timeout
means the remote transaction failed.

## Mandatory authoritative database and business checks — NOT built yet

- Derive `auth.uid()` and live session validity from Supabase,
  not the command's caller-supplied actor field. Revalidate active
  business membership, permission and permitted device for **each** write.
- Validate every referenced ledger account, metal lot, party, physical
  piece, stone and worker is owned by the same organisation using
  composite `(organisation_id,id)` database references.
- Lock and compare each affected entity's `expectedVersion` in the
  database transaction. A changed version must produce a reviewed
  conflict, never a silently applied second posting.
- Independently evaluate original source documents, GST, metal purity,
  making charges, stock ownership, stock custody, and debits/credits
  using domain-specific business rules; balanced quantities alone do
  **not** establish legitimate commercial transactions.
- Define real chart of accounts, Jangad obligations, physical
  allocation, valuation and period closure before exposing any live
  posting RPC or changing local `inventory_items`.
- Preserve separate metal and INR account ledgers. A posting must
  never invent a conversion price or silently transfer between units.
- Execute disposable PostgreSQL, isolated two-jeweller Supabase,
  concurrent-device, offline recovery, reversal, rollback and
  full Windows acceptance tests before any customer deployment.

## Verified work

The new module and its 12 targeted `node:test` regression cases were
executed using the local Node.js 22 runtime. All **12/12 passed**,
including exact-unit balance, cross-unit imbalance, deterministic
idempotency fingerprints, unsupported units, prototype rejection,
decimal precision, negative zero and unsafe numeric inputs.

These results apply to the **isolated source module**, not the
complete application build or connected Supabase project. No customer
data, accounts, stock or production infrastructure were changed.

**Release status: BLOCKED; draft branch only.**

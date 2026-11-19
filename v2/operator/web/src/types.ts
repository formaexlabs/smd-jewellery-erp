export type StockRow = {
  tag: string;
  owner_id: string;
  holder_id: string;
  custody: 'IN_OWNERS_CUSTODY' | 'WITH_PARTY';
  recorded_cost_paise: string;
  fine_gold_g: string | null;
  diamond_ct: string | null;
  gross_g: null;
  article_type: null;
  purity: null;
  photo: { status: 'NOT_RECORDED' };
  location: null;
  outstanding_voucher: string | null;
};

export type VoucherLine = {
  voucher_id: string;
  party_id: string;
  status: 'DRAFT' | 'ISSUED' | 'PARTIAL' | 'CLOSED';
  version: number;
  source_ref: string | null;
  tag: string | null;
  line_no: number | null;
  issued: 0 | 1 | null;
  returned: 0 | 1 | null;
};

export type Movement = {
  sequence: number;
  event_id: string;
  voucher_id: string;
  kind: 'ISSUE' | 'RETURN';
  tag: string;
  from_holder: string;
  to_holder: string;
  actor_id: string;
  source_ref: string;
};

export type PilotSnapshot = {
  schema: 'smd-v2-pilot-workbench-v1';
  fictional_only: true;
  auth_status: string;
  tenant_ref: string;
  stock: StockRow[];
  voucher_lines: VoucherLine[];
  movements: Movement[];
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stockRecord(value: unknown): boolean {
  if (!record(value) || !record(value.photo)) return false;
  return typeof value.tag === 'string' && typeof value.owner_id === 'string'
    && typeof value.holder_id === 'string'
    && (value.outstanding_voucher === null || typeof value.outstanding_voucher === 'string')
    && typeof value.recorded_cost_paise === 'string' && /^\d{1,19}$/.test(value.recorded_cost_paise)
    && ['WITH_PARTY', 'IN_OWNERS_CUSTODY'].includes(String(value.custody))
    && value.photo.status === 'NOT_RECORDED'
    && (value.fine_gold_g === null || /^\d+(?:\.\d{1,4})?$/.test(String(value.fine_gold_g)))
    && (value.diamond_ct === null || /^\d+(?:\.\d{1,4})?$/.test(String(value.diamond_ct)));
}

function voucherLine(value: unknown): boolean {
  return record(value) && typeof value.voucher_id === 'string'
    && typeof value.party_id === 'string'
    && ['DRAFT', 'ISSUED', 'PARTIAL', 'CLOSED'].includes(String(value.status))
    && (value.tag === null || typeof value.tag === 'string')
    && (value.issued === null || value.issued === 0 || value.issued === 1)
    && (value.returned === null || value.returned === 0 || value.returned === 1);
}

function movement(value: unknown): boolean {
  return record(value) && typeof value.sequence === 'number' && Number.isSafeInteger(value.sequence) && value.sequence > 0
    && typeof value.tag === 'string' && typeof value.voucher_id === 'string'
    && ['ISSUE', 'RETURN'].includes(String(value.kind))
    && typeof value.source_ref === 'string' && typeof value.event_id === 'string'
    && typeof value.from_holder === 'string' && typeof value.to_holder === 'string';
}

export function isPilotSnapshot(value: unknown): value is PilotSnapshot {
  if (!record(value)) return false;
  return value.schema === 'smd-v2-pilot-workbench-v1' && value.fictional_only === true
    && typeof value.tenant_ref === 'string'
    && Array.isArray(value.stock) && value.stock.every(stockRecord)
    && Array.isArray(value.movements) && value.movements.every(movement)
    && Array.isArray(value.voucher_lines) && value.voucher_lines.every(voucherLine);
}

export function formatPaise(paise: string): string {
  // Exact integer-string conversion. Never use floating point for money.
  const value = BigInt(paise);
  const negative = value < 0n;
  const magnitude = negative ? -value : value;
  const whole = magnitude / 100n;
  const pennies = (magnitude % 100n).toString().padStart(2, '0');
  return (negative ? '-' : '') + '₹' + whole.toLocaleString('en-IN') + '.' + pennies;
}

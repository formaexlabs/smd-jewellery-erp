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

export function isPilotSnapshot(value: unknown): value is PilotSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const obj = value as Record<string, unknown>;
  return obj.schema === 'smd-v2-pilot-workbench-v1' && obj.fictional_only === true
    && Array.isArray(obj.stock) && Array.isArray(obj.movements)
    && Array.isArray(obj.voucher_lines) && typeof obj.tenant_ref === 'string';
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

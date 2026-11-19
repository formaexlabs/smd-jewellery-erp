// The optional catalogue profile is sourced only from recorded SQLite facts.
// An absent field is unknown, not zero and not an inferred gem/metal grade.
export type JewelleryProfile = {
  jewellery_type: string | null;
  category: string | null;
  metal: string | null;
  purity: string | null;
  design_code: string | null;
  collection: string | null;
  gross_weight_g: string | null;
  net_weight_g: string | null;
  location: string | null;
  hallmark: string | null;
  stone_origin: string | null;
  stone_shape: string | null;
  stone_count: number | null;
  stone_colour: string | null;
  stone_clarity: string | null;
  certificate_lab: string | null;
  certificate_number: string | null;
};

export type StockPhoto =
  | { status: 'NOT_RECORDED' }
  | { status: 'RECORDED_PRIVATE' }
  | { status: 'AVAILABLE'; preview_url: string };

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
  photo: StockPhoto;
  profile?: JewelleryProfile | null;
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

function optionalText(value: unknown): boolean {
  return value === null || (typeof value === 'string' && value.length <= 128);
}
function profileRecord(value: unknown): boolean {
  if (!record(value)) return false;
  const fields = [
    'jewellery_type', 'category', 'metal', 'purity', 'design_code', 'collection',
    'location', 'hallmark', 'stone_origin', 'stone_shape', 'stone_colour',
    'stone_clarity', 'certificate_lab', 'certificate_number',
  ];
  const decimal = (raw: unknown) => raw === null ||
    (typeof raw === 'string' && /^\d{1,12}(?:\.\d{1,4})?$/.test(raw));
  return fields.every(field => optionalText(value[field]))
    && decimal(value.gross_weight_g) && decimal(value.net_weight_g)
    && (value.stone_count === null || (typeof value.stone_count === 'number' && Number.isSafeInteger(value.stone_count) && value.stone_count >= 0));
}
function photoRecord(value: Record<string, unknown>): boolean {
  if (value.status === 'NOT_RECORDED' || value.status === 'RECORDED_PRIVATE') return true;
  // Future local authenticated thumbnail route only; never load arbitrary URLs.
  return value.status === 'AVAILABLE' && typeof value.preview_url === 'string'
    && /^\/pilot-media\/[A-Za-z0-9/_-]{1,128}$/.test(value.preview_url);
}

function stockRecord(value: unknown): boolean {
  if (!record(value) || !record(value.photo)) return false;
  return typeof value.tag === 'string' && typeof value.owner_id === 'string'
    && typeof value.holder_id === 'string'
    && (value.outstanding_voucher === null || typeof value.outstanding_voucher === 'string')
    && typeof value.recorded_cost_paise === 'string' && /^\d{1,19}$/.test(value.recorded_cost_paise)
    && ['WITH_PARTY', 'IN_OWNERS_CUSTODY'].includes(String(value.custody))
    && photoRecord(value.photo)
    && (value.profile === undefined || value.profile === null || profileRecord(value.profile))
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

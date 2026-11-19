import type { StockRow } from './types';

export type StockSort =
  | 'tag' | 'design' | 'category' | 'type' | 'collection' | 'metal' | 'purity'
  | 'gross' | 'net' | 'gold' | 'diamond' | 'stoneCount' | 'origin' | 'shape'
  | 'colour' | 'clarity' | 'lab' | 'certificate' | 'certificatePresent'
  | 'hallmark' | 'owner' | 'holder' | 'location' | 'custody' | 'onJangad'
  | 'jangad' | 'photo' | 'cost';
export type SortDirection = 'asc' | 'desc';
export type SortRule = { field: StockSort; direction: SortDirection };
export const SORT_FIELDS: ReadonlyArray<{ field: StockSort; label: string; section: string }> = [
  { field: 'tag', label: 'Tag number', section: 'Identity' },
  { field: 'design', label: 'Design / SKU', section: 'Identity' },
  { field: 'category', label: 'Jewellery category', section: 'Identity' },
  { field: 'type', label: 'Plain / diamond / gemstone type', section: 'Identity' },
  { field: 'collection', label: 'Collection', section: 'Identity' },
  { field: 'metal', label: 'Metal type', section: 'Gold & metal' },
  { field: 'purity', label: 'Recorded purity (natural number order)', section: 'Gold & metal' },
  { field: 'gross', label: 'Gross weight (g)', section: 'Gold & metal' },
  { field: 'net', label: 'Net weight (g)', section: 'Gold & metal' },
  { field: 'gold', label: 'Fine gold (g)', section: 'Gold & metal' },
  { field: 'diamond', label: 'Total diamond carats', section: 'Diamonds' },
  { field: 'stoneCount', label: 'Stone count', section: 'Diamonds' },
  { field: 'origin', label: 'Natural / lab-grown', section: 'Diamonds' },
  { field: 'shape', label: 'Recorded stone shape', section: 'Diamonds' },
  { field: 'colour', label: 'Recorded colour summary', section: 'Diamonds' },
  { field: 'clarity', label: 'Recorded clarity summary', section: 'Diamonds' },
  { field: 'lab', label: 'Certificate lab (recorded)', section: 'Diamonds' },
  { field: 'certificate', label: 'Certificate reference (recorded)', section: 'Diamonds' },
  { field: 'certificatePresent', label: 'Certificate reference present', section: 'Diamonds' },
  { field: 'hallmark', label: 'Hallmark reference (recorded)', section: 'Gold & metal' },
  { field: 'owner', label: 'Legal owner', section: 'Operations' },
  { field: 'holder', label: 'Current holder', section: 'Operations' },
  { field: 'location', label: 'Physical location (recorded)', section: 'Operations' },
  { field: 'custody', label: 'Custody status', section: 'Operations' },
  { field: 'onJangad', label: 'Outstanding Jangad first / last', section: 'Operations' },
  { field: 'jangad', label: 'Outstanding Jangad voucher', section: 'Operations' },
  { field: 'photo', label: 'Photo status', section: 'Operations' },
  { field: 'cost', label: 'Recorded book cost', section: 'Finance' },
];
export const DEFAULT_SORT_RULES: SortRule[] = [{ field: 'tag', direction: 'asc' }];
export const MAX_SORT_LEVELS = 3;

export type StockFilters = {
  query: string;
  custody: 'all' | 'own' | 'away';
  metal: string;
  category: string;
  jewelleryType: string;
  purity: string;
  stoneOrigin: string;
  stoneShape: string;
  stoneColour: string;
  stoneClarity: string;
  certificateLab: string;
  collection: string;
  location: string;
  photo: 'all' | 'missing' | 'available';
  minGold: string;
  maxGold: string;
  minGross: string;
  maxGross: string;
  minDiamond: string;
  maxDiamond: string;
};
export const DEFAULT_FILTERS: StockFilters = {
  query: '', custody: 'all', metal: '', category: '', jewelleryType: '',
  purity: '', stoneOrigin: '', stoneShape: '', stoneColour: '',
  stoneClarity: '', certificateLab: '', collection: '', location: '', photo: 'all',
  minGold: '', maxGold: '', minGross: '', maxGross: '', minDiamond: '', maxDiamond: '',
};

// Scaled integer comparisons preserve four-decimal gram/carat precision.
export function decimalUnits(value: string | null | undefined): bigint | null {
  if (typeof value !== 'string' || !/^\d{1,12}(?:\.\d{1,4})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
}
export function validRange(min: string, max: string): boolean {
  const a = min === '' ? null : decimalUnits(min);
  const b = max === '' ? null : decimalUnits(max);
  return (min === '' || a !== null) && (max === '' || b !== null)
    && (a === null || b === null || a <= b);
}
function inRange(value: string | null, min: string, max: string): boolean {
  if (!min && !max) return true;
  const actual = decimalUnits(value);
  if (actual === null) return false;
  const lower = min ? decimalUnits(min) : null;
  const upper = max ? decimalUnits(max) : null;
  return (lower === null || actual >= lower) && (upper === null || actual <= upper);
}
function matchFacet(known: string | null | undefined, chosen: string): boolean {
  return !chosen || known === chosen;
}
export function filterStock(items: StockRow[], filter: StockFilters): StockRow[] {
  // Invalid or inverted ranges must not silently show unfiltered records.
  if (!validRange(filter.minGold, filter.maxGold) || !validRange(filter.minGross, filter.maxGross)
    || !validRange(filter.minDiamond, filter.maxDiamond)) return [];
  const needle = filter.query.trim().toLocaleUpperCase('en-IN');
  return items.filter(item => {
    if (filter.custody === 'own' && item.custody !== 'IN_OWNERS_CUSTODY') return false;
    if (filter.custody === 'away' && item.custody !== 'WITH_PARTY') return false;
    if (filter.photo === 'missing' && item.photo.status !== 'NOT_RECORDED') return false;
    if (filter.photo === 'available' && item.photo.status === 'NOT_RECORDED') return false;
    const p = item.profile;
    if (!matchFacet(p?.metal, filter.metal) || !matchFacet(p?.category, filter.category)
      || !matchFacet(p?.jewellery_type, filter.jewelleryType)
      || !matchFacet(p?.purity, filter.purity) || !matchFacet(p?.stone_origin, filter.stoneOrigin)
      || !matchFacet(p?.stone_shape, filter.stoneShape) || !matchFacet(p?.stone_colour, filter.stoneColour)
      || !matchFacet(p?.stone_clarity, filter.stoneClarity) || !matchFacet(p?.certificate_lab, filter.certificateLab)
      || !matchFacet(p?.collection, filter.collection) || !matchFacet(p?.location, filter.location)) return false;
    if (!inRange(item.fine_gold_g, filter.minGold, filter.maxGold)
      || !inRange(p?.gross_weight_g ?? null, filter.minGross, filter.maxGross)
      || !inRange(item.diamond_ct, filter.minDiamond, filter.maxDiamond)) return false;
    return !needle || [
      item.tag, item.owner_id, item.holder_id, item.outstanding_voucher,
      p?.category, p?.design_code, p?.collection, p?.hallmark, p?.location,
      p?.certificate_number,
    ].some(value => value?.toLocaleUpperCase('en-IN').includes(needle));
  });
}
function sortValue(item: StockRow, field: StockSort): string | bigint | null {
  const p = item.profile;
  switch (field) {
    case 'tag': return item.tag;
    case 'design': return p?.design_code ?? null;
    case 'category': return p?.category ?? null;
    case 'type': return p?.jewellery_type ?? null;
    case 'collection': return p?.collection ?? null;
    case 'metal': return p?.metal ?? null;
    case 'purity': return p?.purity ?? null;
    case 'gross': return decimalUnits(p?.gross_weight_g);
    case 'net': return decimalUnits(p?.net_weight_g);
    case 'gold': return decimalUnits(item.fine_gold_g);
    case 'diamond': return decimalUnits(item.diamond_ct);
    case 'stoneCount': return p?.stone_count == null ? null : BigInt(p.stone_count);
    case 'origin': return p?.stone_origin ?? null;
    case 'shape': return p?.stone_shape ?? null;
    case 'colour': return p?.stone_colour ?? null;
    case 'clarity': return p?.stone_clarity ?? null;
    case 'lab': return p?.certificate_lab ?? null;
    case 'certificate': return p?.certificate_number ?? null;
    case 'certificatePresent': return p?.certificate_number ? 1n : 0n;
    case 'hallmark': return p?.hallmark ?? null;
    case 'owner': return item.owner_id;
    case 'holder': return item.holder_id;
    case 'location': return p?.location ?? null;
    case 'custody': return item.custody;
    case 'onJangad': return item.outstanding_voucher ? 1n : 0n;
    case 'jangad': return item.outstanding_voucher;
    case 'photo': return item.photo.status === 'AVAILABLE' ? 2n
      : item.photo.status === 'RECORDED_PRIVATE' ? 1n : 0n;
    case 'cost': return BigInt(item.recorded_cost_paise);
    default: return null;
  }
}

function compareValue(a: string | bigint | null, b: string | bigint | null, direction: SortDirection): number {
  // Unknown values always go LAST, including on descending sorts.
  if (a == null || a === '') return b == null || b === '' ? 0 : 1;
  if (b == null || b === '') return -1;
  let compared = 0;
  if (typeof a === 'bigint' && typeof b === 'bigint') {
    compared = a < b ? -1 : a > b ? 1 : 0;
  } else if (typeof a === 'string' && typeof b === 'string') {
    // Numeric-aware collation orders SMD-2 before SMD-10 and 9K before 18K.
    compared = a.localeCompare(b, 'en-IN', { numeric: true, sensitivity: 'base' });
  }
  return direction === 'desc' ? -compared : compared;
}

// Only recognized *single* clarity grades get a grade order. Mixed, multi-stone
// or free-text descriptors are not assigned a fabricated aggregate grade.
const CLARITY_SEQUENCE = ['FL', 'IF', 'VVS1', 'VVS2', 'VS1', 'VS2', 'SI1', 'SI2', 'I1', 'I2', 'I3'] as const;
function clarityPosition(value: string): number | null {
  const canonical = value.trim().toUpperCase().replace(/[ -]/g, '');
  const index = CLARITY_SEQUENCE.findIndex(grade => grade === canonical);
  return index < 0 ? null : index;
}
function compareFieldValue(
  a: string | bigint | null, b: string | bigint | null, rule: SortRule,
): number {
  if (rule.field === 'clarity' && typeof a === 'string' && typeof b === 'string') {
    const left = clarityPosition(a);
    const right = clarityPosition(b);
    if (left !== null && right !== null) {
      return (rule.direction === 'desc' ? -1 : 1) * Math.sign(left - right);
    }
    // Grade-classified summaries appear before unranked free text in either
    // direction. This is a display grouping, NOT a verified quality judgement.
    if (left !== null) return -1;
    if (right !== null) return 1;
  }
  return compareValue(a, b, rule.direction);
}

/** Ordered priority sorting. Independent direction at each level; stable tag tie-break. */
export function sortStockDetailed(items: StockRow[], rules: ReadonlyArray<SortRule>): StockRow[] {
  const seen = new Set<StockSort>();
  const allowed = new Set<StockSort>(SORT_FIELDS.map(option => option.field));
  const selected = rules.filter(rule => {
    if (!allowed.has(rule.field) || (rule.direction !== 'asc' && rule.direction !== 'desc')
      || seen.has(rule.field) || seen.size >= MAX_SORT_LEVELS) return false;
    seen.add(rule.field);
    return true;
  });
  return [...items].sort((a, b) => {
    for (const rule of selected) {
      const compared = compareFieldValue(sortValue(a, rule.field), sortValue(b, rule.field), rule);
      if (compared !== 0) return compared;
    }
    return a.tag.localeCompare(b.tag, 'en-IN', { numeric: true, sensitivity: 'base' });
  });
}

/** Keep the older single-field call compatible while the UI moves to sort levels. */
export function sortStock(items: StockRow[], field: StockSort, descending: boolean): StockRow[] {
  return sortStockDetailed(items, [{ field, direction: descending ? 'desc' : 'asc' }]);
}
export function facets(items: StockRow[], key: 'metal' | 'category' | 'jewellery_type' | 'purity' | 'stone_origin'
  | 'stone_shape' | 'stone_colour' | 'stone_clarity' | 'certificate_lab' | 'collection' | 'location'): string[] {
  return [...new Set(items.map(item => item.profile?.[key]).filter((value): value is string => Boolean(value)))].sort();
}

import type { StockRow } from './types';

export type StockSort = 'tag' | 'cost' | 'gold' | 'diamond' | 'category' | 'purity' | 'holder' | 'location';
export type StockFilters = {
  query: string;
  custody: 'all' | 'own' | 'away';
  metal: string;
  category: string;
  jewelleryType: string;
  purity: string;
  stoneOrigin: string;
  photo: 'all' | 'missing' | 'available';
  minGold: string;
  maxGold: string;
  minDiamond: string;
  maxDiamond: string;
};
export const DEFAULT_FILTERS: StockFilters = {
  query: '', custody: 'all', metal: '', category: '', jewelleryType: '',
  purity: '', stoneOrigin: '', photo: 'all',
  minGold: '', maxGold: '', minDiamond: '', maxDiamond: '',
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
  if (!validRange(filter.minGold, filter.maxGold) || !validRange(filter.minDiamond, filter.maxDiamond)) return [];
  const needle = filter.query.trim().toLocaleUpperCase('en-IN');
  return items.filter(item => {
    if (filter.custody === 'own' && item.custody !== 'IN_OWNERS_CUSTODY') return false;
    if (filter.custody === 'away' && item.custody !== 'WITH_PARTY') return false;
    if (filter.photo === 'missing' && item.photo.status !== 'NOT_RECORDED') return false;
    if (filter.photo === 'available' && item.photo.status !== 'AVAILABLE') return false;
    const p = item.profile;
    if (!matchFacet(p?.metal, filter.metal) || !matchFacet(p?.category, filter.category)
      || !matchFacet(p?.jewellery_type, filter.jewelleryType)
      || !matchFacet(p?.purity, filter.purity) || !matchFacet(p?.stone_origin, filter.stoneOrigin)) return false;
    if (!inRange(item.fine_gold_g, filter.minGold, filter.maxGold)
      || !inRange(item.diamond_ct, filter.minDiamond, filter.maxDiamond)) return false;
    return !needle || [
      item.tag, item.owner_id, item.holder_id, item.outstanding_voucher,
      p?.category, p?.design_code, p?.collection, p?.hallmark, p?.location,
      p?.certificate_number,
    ].some(value => value?.toLocaleUpperCase('en-IN').includes(needle));
  });
}
function sortValue(item: StockRow, field: StockSort): string | bigint | null {
  if (field === 'tag') return item.tag;
  if (field === 'cost') return BigInt(item.recorded_cost_paise);
  if (field === 'gold') return decimalUnits(item.fine_gold_g);
  if (field === 'diamond') return decimalUnits(item.diamond_ct);
  if (field === 'holder') return item.holder_id;
  const p = item.profile;
  return field === 'category' ? p?.category ?? null
    : field === 'purity' ? p?.purity ?? null : p?.location ?? null;
}
export function sortStock(items: StockRow[], field: StockSort, descending: boolean): StockRow[] {
  return [...items].sort((a, b) => {
    const av = sortValue(a, field);
    const bv = sortValue(b, field);
    // Missing facts are ALWAYS last, never equivalent to zero.
    if (av === null && bv !== null) return 1;
    if (bv === null && av !== null) return -1;
    let diff = 0;
    if (av !== null && bv !== null) {
      if (typeof av === 'string' && typeof bv === 'string') diff = av.localeCompare(bv, 'en-IN');
      else if (typeof av === 'bigint' && typeof bv === 'bigint') diff = av < bv ? -1 : av > bv ? 1 : 0;
    }
    return diff === 0 ? a.tag.localeCompare(b.tag, 'en-IN') : descending ? -diff : diff;
  });
}
export function facets(items: StockRow[], key: 'metal' | 'category' | 'jewellery_type' | 'purity' | 'stone_origin'): string[] {
  return [...new Set(items.map(item => item.profile?.[key]).filter((value): value is string => Boolean(value)))].sort();
}

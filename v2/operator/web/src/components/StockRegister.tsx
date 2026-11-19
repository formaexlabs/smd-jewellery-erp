import { useEffect, useMemo, useRef, useState } from 'react';
import type { StockRow } from '../types';
import { formatPaise } from '../types';
import { DEFAULT_FILTERS, facets, filterStock, sortStock, validRange } from '../inventoryQuery';
import type { StockFilters, StockSort } from '../inventoryQuery';
import { StockPhotoPreview } from './StockPhotoPreview';

type Props = {
  stock: StockRow[];
  selectedTag: string | null;
  onSelect: (tag: string | null) => void;
};
const SORT_OPTIONS: { value: StockSort; label: string }[] = [
  { value: 'tag', label: 'Tag' }, { value: 'cost', label: 'Book cost' },
  { value: 'gold', label: 'Fine gold (g)' }, { value: 'gross', label: 'Gross weight (g)' },
  { value: 'diamond', label: 'Diamond (ct)' }, { value: 'stoneCount', label: 'Stone count' },
  { value: 'category', label: 'Category' }, { value: 'metal', label: 'Metal' },
  { value: 'purity', label: 'Purity' }, { value: 'collection', label: 'Collection' },
  { value: 'shape', label: 'Stone shape' }, { value: 'colour', label: 'Stone colour' },
  { value: 'clarity', label: 'Stone clarity' },
  { value: 'holder', label: 'Current holder' }, { value: 'location', label: 'Location' },
];
const label = (value: string | null | undefined) => value ? value.replaceAll('_', ' ') : 'Not recorded';

export function StockRegister({ stock, selectedTag, onSelect }: Props) {
  const [filters, setFilters] = useState<StockFilters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<StockSort>('tag');
  const [descending, setDescending] = useState(false);
  const [page, setPage] = useState(0);
  const [density, setDensity] = useState<'comfortable' | 'compact'>('compact');
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInput.current?.focus();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  const change = (key: keyof StockFilters, value: string) => {
    setFilters(previous => ({ ...previous, [key]: value }));
    setPage(0);
  };
  const preset = (next: Partial<StockFilters>) => {
    setFilters({ ...DEFAULT_FILTERS, ...next });
    setPage(0);
  };
  const filtered = useMemo(
    () => sortStock(filterStock(stock, filters), sort, descending),
    [stock, filters, sort, descending],
  );
  const pageSize = 40;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visible = useMemo(
    () => filtered.slice(safePage * pageSize, (safePage + 1) * pageSize),
    [filtered, safePage],
  );
  useEffect(() => {
    if (!visible.some(item => item.tag === selectedTag))
      onSelect(visible[0]?.tag ?? null);
  }, [visible, selectedTag, onSelect]);

  const badRange = !validRange(filters.minGold, filters.maxGold)
    || !validRange(filters.minGross, filters.maxGross)
    || !validRange(filters.minDiamond, filters.maxDiamond);
  const hasFilters = Object.entries(filters).some(([key, value]) =>
    value !== DEFAULT_FILTERS[key as keyof StockFilters]);
  const types = [
    { label: 'All stock', filter: {} },
    { label: 'Gold jewellery', filter: { metal: 'GOLD' } },
    { label: 'Diamond jewellery', filter: { jewelleryType: 'DIAMOND_STUDDED' } },
    { label: 'On Jangad', filter: { custody: 'away' } },
    { label: 'No photos', filter: { photo: 'missing' } },
  ] as const;

  const selectFilter = (key: 'metal' | 'category' | 'purity' | 'jewellery_type' | 'stone_origin'
    | 'stone_shape' | 'stone_colour' | 'stone_clarity' | 'certificate_lab' | 'collection' | 'location',
    stateKey: keyof StockFilters, title: string) =>
    <label className="control"><span>{title}</span>
      <select value={filters[stateKey]} onChange={e => change(stateKey, e.target.value)}>
        <option value="">All recorded</option>
        {facets(stock, key).map(value => <option value={value} key={value}>{label(value)}</option>)}
      </select></label>;

  return <section className="main-panel" aria-label="Jewellery stock register">
    <div className="panel-heading"><div>
      <h2>Stock register</h2>
      <p>One row per physical tag · recorded catalogue facts and custody</p>
    </div><span className="count">{filtered.length.toLocaleString('en-IN')} of {stock.length.toLocaleString('en-IN')} tags</span></div>

    <div className="quick-views" role="group" aria-label="Quick inventory views">
      {types.map(view => <button key={view.label} type="button"
        className={'quick-view ' + (JSON.stringify(filters) === JSON.stringify({ ...DEFAULT_FILTERS, ...view.filter }) ? 'active' : '')}
        onClick={() => preset(view.filter)}>{view.label}</button>)}
    </div>

    <div className="toolbar">
      <label className="search-input"><span className="sr-only">Search tag, design, owner, party, location or certificate</span>
        <input ref={searchInput} type="search" value={filters.query} onChange={e => change('query', e.target.value)}
          placeholder="Tag, design, party, hallmark or certificate…" aria-keyshortcuts="Control+K"/>
        <kbd>Ctrl K</kbd>
      </label>
      <label className="control"><span>Custody</span>
        <select value={filters.custody} onChange={e => change('custody', e.target.value)}>
          <option value="all">All custody</option><option value="own">With owner</option>
          <option value="away">With another party</option>
        </select>
      </label>
      <label className="control"><span>Sort by</span>
        <select value={sort} onChange={e => { setSort(e.target.value as StockSort); setPage(0); }}>
          {SORT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <button className="button subtle" type="button" onClick={() => setDescending(x => !x)}
        aria-label={descending ? 'Sort ascending' : 'Sort descending'}>{descending ? '↓ Desc' : '↑ Asc'}</button>
      <button className="button subtle" type="button" onClick={() => setDensity(x => x === 'compact' ? 'comfortable' : 'compact')}>
        {density === 'compact' ? 'Comfortable rows' : 'Compact rows'}</button>
    </div>

    <details className="advanced-filters">
      <summary>Gold & diamond filters <span className="filter-summary">Category · metal · purity · carats · photo</span></summary>
      <div className="advanced-grid">
        {selectFilter('jewellery_type', 'jewelleryType', 'Jewellery type')}
        {selectFilter('category', 'category', 'Category')}
        {selectFilter('metal', 'metal', 'Metal')}
        {selectFilter('purity', 'purity', 'Purity')}
        {selectFilter('stone_origin', 'stoneOrigin', 'Diamond origin')}
        {selectFilter('stone_shape', 'stoneShape', 'Stone shape')}
        {selectFilter('stone_colour', 'stoneColour', 'Stone colour')}
        {selectFilter('stone_clarity', 'stoneClarity', 'Stone clarity')}
        {selectFilter('certificate_lab', 'certificateLab', 'Certificate lab')}
        {selectFilter('collection', 'collection', 'Collection')}
        {selectFilter('location', 'location', 'Location')}
        <label className="control"><span>Photograph</span><select value={filters.photo} onChange={e => change('photo', e.target.value)}>
          <option value="all">All records</option><option value="available">Photo recorded</option>
          <option value="missing">Photo missing</option></select></label>
        <label className="control"><span>Min fine gold (g)</span><input inputMode="decimal" value={filters.minGold}
          onChange={e => change('minGold', e.target.value)} placeholder="0.0000"/></label>
        <label className="control"><span>Max fine gold (g)</span><input inputMode="decimal" value={filters.maxGold}
          onChange={e => change('maxGold', e.target.value)} placeholder="Unbounded"/></label>
        <label className="control"><span>Min gross weight (g)</span><input inputMode="decimal" value={filters.minGross}
          onChange={e => change('minGross', e.target.value)} placeholder="0.0000"/></label>
        <label className="control"><span>Max gross weight (g)</span><input inputMode="decimal" value={filters.maxGross}
          onChange={e => change('maxGross', e.target.value)} placeholder="Unbounded"/></label>
        <label className="control"><span>Min diamond (ct)</span><input inputMode="decimal" value={filters.minDiamond}
          onChange={e => change('minDiamond', e.target.value)} placeholder="0.0000"/></label>
        <label className="control"><span>Max diamond (ct)</span><input inputMode="decimal" value={filters.maxDiamond}
          onChange={e => change('maxDiamond', e.target.value)} placeholder="Unbounded"/></label>
      </div>
      <div className="filter-actions">
        <small>Only recorded facts match filters. Unknown purity, grade and weight are never assumed.</small>
        <button className="button subtle" type="button" onClick={() => preset({})}>Clear filters</button>
      </div>
    </details>
    {badRange && <p className="filter-error" role="alert">Enter valid four-decimal ranges with minimum no greater than maximum.</p>}

    <div className={'table-scroll ' + density}>
      <table className="stock-table"><thead><tr>
        <th scope="col">Photo</th><th scope="col">Tag & article</th>
        <th scope="col">Gold details</th><th scope="col">Diamond details</th>
        <th scope="col">Owner / holder</th><th scope="col">Custody</th>
        <th scope="col" className="num">Book cost</th>
      </tr></thead>
      <tbody>{visible.map(item => <tr key={item.tag} className={selectedTag === item.tag ? 'selected' : ''}>
        <td className="photo-cell"><button className="photo-button" type="button" onClick={() => onSelect(item.tag)}
          aria-label={'Inspect photo and details for ' + item.tag}>
          <StockPhotoPreview tag={item.tag} photo={item.photo}/></button></td>
        <td><button className="tag-link" type="button" aria-pressed={selectedTag === item.tag}
          onClick={() => onSelect(item.tag)}>{item.tag}</button>
          <span className="row-subtle">{label(item.profile?.category)}{item.profile?.design_code ? ' · ' + item.profile.design_code : ''}</span>
        </td>
        <td><strong className="row-quantity">{item.fine_gold_g === null ? 'Not recorded' : item.fine_gold_g + ' g fine'}</strong>
          <span className="row-subtle">{label(item.profile?.purity)}{item.profile?.gross_weight_g ? ' · ' + item.profile.gross_weight_g + ' g gross' : ''}</span>
        </td>
        <td><strong className="row-quantity">{item.diamond_ct === null ? 'Not recorded' : item.diamond_ct + ' ct'}</strong>
          <span className="row-subtle">{item.profile?.stone_count != null ? item.profile.stone_count + ' stones · ' : ''}{label(item.profile?.stone_origin)}</span>
        </td>
        <td><strong className="row-quantity">{item.owner_id}</strong><span className="row-subtle">Holder: {item.holder_id}</span></td>
        <td><span className={'status ' + (item.custody === 'WITH_PARTY' ? 'away' : 'own')}>
          {item.custody === 'WITH_PARTY' ? 'With party' : 'With owner'}</span>
          {item.outstanding_voucher && <span className="row-subtle">Jangad: {item.outstanding_voucher}</span>}</td>
        <td className="num">{formatPaise(item.recorded_cost_paise)}</td>
      </tr>)}</tbody></table>
      {visible.length === 0 && <div className="empty">
        <strong>{badRange ? 'Check the weight/carats range' : 'No matching articles'}</strong>
        <span>{hasFilters ? 'No recorded articles match the selected filters.' : 'No tagged articles available.'}</span>
        {hasFilters && <button className="text-action" type="button" onClick={() => preset({})}>Clear filters</button>}
      </div>}
    </div>
    <div className="pagination" aria-label="Stock pages"><span>
      Page {safePage + 1} of {pageCount} · {filtered.length} matching tags
    </span><div>
      <button className="button subtle" type="button" disabled={safePage === 0} onClick={() => setPage(p => Math.max(0, p - 1))}>Previous</button>
      <button className="button subtle" type="button" disabled={safePage + 1 >= pageCount} onClick={() => setPage(p => p + 1)}>Next</button>
    </div></div>
  </section>;
}

import { useMemo, useRef, useState, useEffect } from 'react';
import type { StockRow } from '../types';
import { formatPaise } from '../types';

type Props = {
  stock: StockRow[];
  selectedTag: string | null;
  onSelect: (tag: string | null) => void;
};

export function StockRegister({ stock, selectedTag, onSelect }: Props) {
  const [search, setSearch] = useState('');
  const [custody, setCustody] = useState<'all'|'own'|'away'>('all');
  const [sort, setSort] = useState<'tag'|'cost'>('tag');
  const [descending, setDescending] = useState(false);
  const [page, setPage] = useState(0);
  const [density, setDensity] = useState<'comfortable'|'compact'>('compact');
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

  const filtered = useMemo(() => {
    const needle = search.trim().toUpperCase();
    return stock.filter(item => {
      if (custody === 'own' && item.custody !== 'IN_OWNERS_CUSTODY') return false;
      if (custody === 'away' && item.custody !== 'WITH_PARTY') return false;
      return !needle || [item.tag, item.owner_id, item.holder_id, item.outstanding_voucher ?? '']
        .some(value => value.toUpperCase().includes(needle));
    }).sort((a, b) => {
      const base = sort === 'cost'
        ? (BigInt(a.recorded_cost_paise) > BigInt(b.recorded_cost_paise) ? 1
          : BigInt(a.recorded_cost_paise) < BigInt(b.recorded_cost_paise) ? -1
          : a.tag.localeCompare(b.tag))
        : a.tag.localeCompare(b.tag);
      return descending ? -base : base;
    });
  }, [stock, search, custody, sort, descending]);
  const size = 40;
  const pageCount = Math.max(1, Math.ceil(filtered.length / size));
  const safePage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(safePage * size, (safePage + 1) * size);
  // Keep the inspector tied to a row the operator can actually see.
  useEffect(() => {
    if (!visible.some(item => item.tag === selectedTag))
      onSelect(visible[0]?.tag ?? null);
  }, [visible, selectedTag, onSelect]);
  const updateFilter = (nextSearch: string, nextCustody: 'all'|'own'|'away') => {
    setSearch(nextSearch); setCustody(nextCustody); setPage(0);
  };

  return <section className="main-panel" aria-label="Jewellery stock register">
    <div className="panel-heading">
      <div><h2>Stock register</h2><p>Individual tags · Actual recorded quantities and custody</p></div>
      <span className="count">{filtered.length.toLocaleString('en-IN')} of {stock.length.toLocaleString('en-IN')} tags</span>
    </div>
    <div className="toolbar">
      <label className="search-input"><span className="sr-only">Search tags, owners or holders</span>
        <input ref={searchInput} type="search" placeholder="Tag, owner, holder or Jangad…"
          value={search} onChange={event => updateFilter(event.target.value, custody)} aria-keyshortcuts="Control+K"/>
        <kbd>Ctrl K</kbd></label>
      <label className="control"><span>Custody</span><select value={custody}
        onChange={event => updateFilter(search, event.target.value as 'all'|'own'|'away')}>
        <option value="all">All recorded stock</option><option value="own">With owner</option>
        <option value="away">With another party</option></select></label>
      <label className="control"><span>Sort</span><select value={sort}
        onChange={event => { setSort(event.target.value as 'tag'|'cost'); setPage(0); }}>
        <option value="tag">Tag</option><option value="cost">Recorded cost</option></select></label>
      <button className="button subtle" onClick={() => setDescending(value => !value)}
        aria-label={descending ? 'Sort ascending' : 'Sort descending'}>{descending ? '↓ Desc' : '↑ Asc'}</button>
      <button className="button subtle" onClick={() => setDensity(value => value === 'compact' ? 'comfortable' : 'compact')}
        aria-label="Toggle table row density">{density === 'compact' ? 'Comfortable' : 'Compact'} rows</button>
    </div>
    <div className={'table-scroll ' + density}>
      <table><thead><tr><th scope="col">Tag</th><th scope="col">Recorded gold</th>
        <th scope="col">Recorded diamond</th><th scope="col">Legal owner</th>
        <th scope="col">Current holder</th><th scope="col">Custody</th>
        <th scope="col">Book cost</th></tr></thead>
        <tbody>{visible.map(item => <tr key={item.tag} className={selectedTag === item.tag ? 'selected' : ''}>
          <td><button className="tag-link" type="button" aria-pressed={selectedTag === item.tag}
            onClick={() => onSelect(item.tag)}>{item.tag}</button></td>
          <td className="num">{item.fine_gold_g === null ? 'Not recorded' : item.fine_gold_g + ' g'}</td>
          <td className="num">{item.diamond_ct === null ? '—' : item.diamond_ct + ' ct'}</td>
          <td>{item.owner_id}</td><td>{item.holder_id}</td>
          <td><span className={'status ' + (item.custody === 'WITH_PARTY' ? 'away' : 'own')}>
            {item.custody === 'WITH_PARTY' ? 'With party' : 'With owner'}</span></td>
          <td className="num">{formatPaise(item.recorded_cost_paise)}</td>
        </tr>)}</tbody>
      </table>
      {visible.length === 0 && <div className="empty">
        <strong>No matching tags</strong><span>These filters returned no recorded pieces.</span>
        <button className="text-action" onClick={() => updateFilter('', 'all')}>Clear filters</button>
      </div>}
    </div>
    <div className="pagination" aria-label="Stock pages">
      <span>Page {safePage + 1} of {pageCount} · {filtered.length} matching tags</span>
      <div><button className="button subtle" disabled={safePage === 0} onClick={() => setPage(page => Math.max(0,page - 1))}>Previous</button>
        <button className="button subtle" disabled={safePage + 1 >= pageCount}
          onClick={() => setPage(page => page + 1)}>Next</button></div>
    </div>
  </section>;
}

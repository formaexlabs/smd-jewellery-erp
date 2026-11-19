import { useMemo, useState } from 'react';
import type { StockRow, VoucherLine } from '../types';
import { formatPaise } from '../types';

type Group = { id: string; party: string; status: string; source: string | null; lines: VoucherLine[] };
type Props = { stock: StockRow[]; lines: VoucherLine[] };

export function groupVouchers(lines: VoucherLine[]): Group[] {
  const grouped = new Map<string, Group>();
  for (const line of lines) {
    const group = grouped.get(line.voucher_id) ?? {
      id: line.voucher_id, party: line.party_id, status: line.status,
      source: line.source_ref, lines: [] as VoucherLine[],
    };
    group.lines.push(line);
    grouped.set(line.voucher_id, group);
  }
  return [...grouped.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function JangadReview({ stock, lines }: Props) {
  const groups = useMemo(() => groupVouchers(lines), [lines]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = groups.find(x => x.id === selectedId) ?? groups[0] ?? null;
  const articles = useMemo(() => new Map(stock.map(item => [item.tag, item])), [stock]);
  const outstanding = selected?.lines.filter(x => x.issued === 1 && x.returned !== 1) ?? [];
  const received = selected?.lines.filter(x => x.returned === 1).length ?? 0;
  const issued = selected?.lines.filter(x => x.issued === 1).length ?? 0;
  const cost = selected?.lines.reduce(
    (sum, line) => sum + BigInt(line.tag ? articles.get(line.tag)?.recorded_cost_paise ?? '0' : '0'), 0n,
  ) ?? 0n;
  const status = selected?.status ?? '';

  return <section className="workview">
    <header className="view-heading"><div><span className="eyebrow">INVENTORY MANAGEMENT / CUSTODY</span>
      <h1>Jangad & returns</h1><p>Read-only review of actual pilot voucher lines and recorded custody.</p></div>
      <span className="readonly-tag">Review only · No posting</span></header>
    <div className="jangad-layout">
      <section className="card-column">
        <div className="panel-heading"><div><h2>Returnable vouchers</h2><p>Recorded source documents</p></div>
          <span className="count">{groups.length} records</span></div>
        <div className="voucher-list" role="group" aria-label="Select a Jangad voucher">
          {groups.map(group => {
            const remaining = group.lines.filter(x => x.issued === 1 && x.returned !== 1).length;
            return <button key={group.id} type="button" className={'voucher-tile ' + (group.id === selected?.id ? 'current' : '')}
              aria-pressed={group.id === selected?.id} onClick={() => setSelectedId(group.id)}>
              <strong>{group.id}</strong><span>{group.party}</span>
              <small>{group.status} · {remaining} outstanding</small></button>;
          })}
        </div>
        {groups.length === 0 && <div className="empty">No Jangad vouchers exist in this pilot.</div>}
      </section>
      <section className="main-panel">
        <div className="panel-heading"><div><h2>{selected?.id ?? 'Select a voucher'}</h2>
          <p>{selected?.party ?? 'No party selected'} · {selected?.status ?? 'No status'}</p></div>
          <span className="count">₹0 returnable charge</span></div>
        {selected && <>
          <div className="effect-grid" aria-label="Jangad recorded consequences">
            <div><small>Issued</small><strong>{issued}</strong></div>
            <div><small>Returned</small><strong>{received}</strong></div>
            <div><small>Outstanding</small><strong>{outstanding.length}</strong></div>
            <div><small>Original cost remains owned</small><strong className="rupees">{formatPaise(cost.toString())}</strong></div>
          </div>
          <div className="note clear"><strong>Custody-only effect.</strong> Legal ownership and recorded book cost remain unchanged. No sale, receivable or cash posting is created by returnable Jangad.</div>
          <div className="review-bar"><h3>Voucher lines</h3><span>{selected.lines.filter(line => line.tag !== null).length} individual tags · {status}</span></div>
          <div className="table-scroll"><table><thead><tr>
            <th scope="col">Tag</th><th scope="col">Legal owner</th><th scope="col">Holder now</th>
            <th scope="col">Issue</th><th scope="col">Return</th>
          </tr></thead><tbody>{selected.lines.filter(l => l.tag !== null).map(line => {
            const article = articles.get(line.tag!);
            return <tr key={line.tag}><td className="mono">{line.tag}</td>
              <td>{article?.owner_id ?? 'Missing source'}</td>
              <td>{article?.holder_id ?? 'Missing source'}</td>
              <td>{line.issued ? 'Recorded' : 'Draft'}</td>
              <td>{line.returned ? 'Received' : line.issued ? 'Outstanding' : 'Not issued'}</td>
            </tr>;
          })}</tbody></table></div>
          <p className="inspector-note">Source reference: {selected.source ?? 'No issue source recorded'}. References are not digitally authenticated. Drafts and receipts cannot be posted from this screen.</p>
        </>}
      </section>
    </div>
  </section>;
}

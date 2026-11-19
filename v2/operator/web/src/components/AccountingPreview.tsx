import type { Movement, VoucherLine } from '../types';
import { groupVouchers } from './JangadReview';

type Props = { lines: VoucherLine[]; events: Movement[] };
export function AccountingPreview({ lines, events }: Props) {
  const vouchers = groupVouchers(lines);
  return <section className="workview">
    <header className="view-heading"><div><span className="eyebrow">ACCOUNTING / SOURCE CONSEQUENCES</span>
      <h1>Financial effect register</h1>
      <p>Documented Jangad effect only. Actual cash, metal ledgers and vouchers are not integrated in this slice.</p></div>
      <span className="readonly-tag">Read-only evidence</span></header>
    <div className="note warning"><strong>No general ledger is connected.</strong> A returnable ₹0 Jangad changes custody, not ownership, inventory value or receivables. This page does not represent a trial balance or statutory invoice.</div>
    <section className="main-panel"><div className="panel-heading"><div><h2>Returnable vouchers</h2>
      <p>Source-linked custody documents · money effect shown explicitly</p></div>
      <span className="count">{vouchers.length} vouchers</span></div>
      <div className="table-scroll"><table><thead><tr>
        <th scope="col">Voucher</th><th scope="col">Party</th><th scope="col">Status</th>
        <th scope="col">Custody events</th><th scope="col">Sales / receipts created</th>
      </tr></thead><tbody>{vouchers.map(voucher => <tr key={voucher.id}>
        <td className="mono">{voucher.id}</td><td>{voucher.party}</td>
        <td>{voucher.status}</td>
        <td>{events.filter(x => x.voucher_id === voucher.id).length}</td>
        <td className="num">₹0.00 · No posting</td></tr>)}</tbody></table></div>
      {vouchers.length === 0 && <div className="empty">No source vouchers available.</div>}
    </section>
    <div className="unavailable-grid">
      <section><strong>Money & metal ledgers</strong><span>Not wired into the v2 pilot.</span></section>
      <section><strong>Purchases, sales and rate fixing</strong><span>Require independent accounting acceptance.</span></section>
      <section><strong>Period close & reversals</strong><span>Require audited posting and authorization contracts.</span></section>
    </div>
  </section>;
}

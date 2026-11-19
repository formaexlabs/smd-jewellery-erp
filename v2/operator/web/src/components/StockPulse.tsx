import type { StockRow } from '../types';

type Props = { stock: StockRow[] };

export function StockPulse({ stock }: Props) {
  const owned = stock.filter(item => item.custody === 'IN_OWNERS_CUSTODY').length;
  const withParty = stock.filter(item => item.custody === 'WITH_PARTY').length;
  const onJangad = stock.filter(item => item.outstanding_voucher !== null).length;
  const noPhoto = stock.filter(item => item.photo.status === 'NOT_RECORDED').length;
  return <div className="stock-pulse" aria-label="Fictional stock snapshot totals">
    <span><strong>{stock.length.toLocaleString('en-IN')}</strong> Tagged articles</span>
    <span><strong>{owned.toLocaleString('en-IN')}</strong> With owner</span>
    <span><strong>{withParty.toLocaleString('en-IN')}</strong> With parties</span>
    <span><strong>{onJangad.toLocaleString('en-IN')}</strong> Outstanding Jangad</span>
    <span className="stock-pulse-muted"><strong>{noPhoto.toLocaleString('en-IN')}</strong> Without photograph</span>
  </div>;
}

import { useState } from 'react';
import type { Movement, StockRow } from '../types';
import { formatPaise } from '../types';

type Tab = 'overview' | 'movements' | 'documents';
type Props = { item: StockRow | null; movements: Movement[] };

function Field({ label, value }: { label: string; value: string }) {
  return <div className="detail-field"><dt>{label}</dt><dd>{value}</dd></div>;
}

export function ItemInspector({ item, movements }: Props) {
  const [tab, setTab] = useState<Tab>('overview');
  if (!item) return <aside className="inspector blank" aria-label="Stock item details">
    <div className="inspector-heading"><h2>Article inspector</h2><p>Select a stock tag to see its recorded details.</p></div>
    <div className="empty-inspector">No article selected</div></aside>;
  const history = movements.filter(event => event.tag === item.tag).sort((a,b) => b.sequence - a.sequence);
  const sources = [...new Map(history.map(x => [x.event_id, x])).values()];
  return <aside className="inspector" aria-label={'Stock details for ' + item.tag}>
    <div className="inspector-heading"><div className="eyebrow">SELECTED ARTICLE</div>
      <h2>{item.tag}</h2><p>Recorded position · Source-linked inspection</p></div>
    <div className="photo-blank" role="img" aria-label="No photograph stored for this item">
      <span className="camera-icon" aria-hidden="true">▧</span>
      <strong>Photo not attached</strong><small>The pilot database has no photo records yet.</small>
    </div>
    <div className="inspector-tabs" role="group" aria-label="Article detail sections">
      {(['overview','movements','documents'] as const).map(name=>
        <button key={name} type="button" aria-pressed={tab === name}
          className={tab === name ? 'active' : ''}
          onClick={() => setTab(name)}>{name === 'overview' ? 'Overview' : name === 'movements' ? 'Movements' : 'Sources'}</button>)}
    </div>
    {tab === 'overview' && <div className="inspector-body">
      <h3>Article information</h3><dl className="detail-grid">
        <Field label="Tag" value={item.tag}/>
        <Field label="Fine gold (recorded)" value={item.fine_gold_g === null ? 'Not recorded' : item.fine_gold_g + ' g'}/>
        <Field label="Diamond (recorded)" value={item.diamond_ct === null ? 'Not recorded' : item.diamond_ct + ' ct'}/>
        <Field label="Gross weight" value="Not recorded"/>
        <Field label="Purity / hallmark" value="Not recorded"/>
      </dl>
      <h3>Stock & custody</h3><dl className="detail-grid">
        <Field label="Legal owner" value={item.owner_id}/>
        <Field label="Physical holder" value={item.holder_id}/>
        <Field label="Availability" value={item.custody === 'WITH_PARTY' ? 'Out with party' : 'With owner'}/>
        <Field label="Outstanding Jangad" value={item.outstanding_voucher ?? 'None recorded'}/>
        <Field label="Recorded book cost" value={formatPaise(item.recorded_cost_paise)}/>
        <Field label="Location" value="Not recorded"/>
      </dl>
      <p className="inspector-note">The system does not estimate metal purity, gross weight, diamond origin or physical location from missing records.</p>
    </div>}
    {tab === 'movements' && <div className="inspector-body">
      <h3>Custody history</h3>
      {history.length === 0 ? <p className="muted">No recorded custody movements.</p> :
        <ol className="event-list">{history.map(event => <li key={event.event_id}>
          <span className="event-kind">{event.kind === 'ISSUE' ? 'Jangad issued' : 'Return received'}</span>
          <strong>{event.from_holder} → {event.to_holder}</strong>
          <small>Event #{event.sequence} · Voucher {event.voucher_id}</small>
          <small>Source reference: {event.source_ref}</small></li>)}</ol>}
      <p className="inspector-note">Dates and physical signatures are not stored in this pilot. Event order is authoritative only for this fictional database.</p>
    </div>}
    {tab === 'documents' && <div className="inspector-body">
      <h3>Recorded source references</h3>
      {sources.length ? <ul className="source-list">{sources.map(event => <li key={event.event_id}>
        <span className="source-ref">{event.source_ref}</span><small>{event.voucher_id} · {event.kind}</small>
        </li>)}</ul> : <p className="muted">No movement source references recorded.</p>}
      <p className="inspector-note">References are stored text, not verified scanned documents or proof of customer authorization.</p>
    </div>}
  </aside>;
}

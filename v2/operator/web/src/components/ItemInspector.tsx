import { useState } from 'react';
import type { Movement, StockRow } from '../types';
import { formatPaise } from '../types';
import { StockPhotoPreview } from './StockPhotoPreview';

type Tab = 'overview' | 'gold' | 'diamonds' | 'photos' | 'movements' | 'documents';
type Props = { item: StockRow | null; movements: Movement[] };
const fact = (v: string | null | undefined) => v ? v.replaceAll('_', ' ') : 'Not recorded';
function Field({ label, value }: { label: string; value: string }) {
  return <div className="detail-field"><dt>{label}</dt><dd>{value}</dd></div>;
}
export function ItemInspector({ item, movements }: Props) {
  const [tab, setTab] = useState<Tab>('overview');
  if (!item) return <aside className="inspector blank" aria-label="Stock item details">
    <div className="inspector-heading"><h2>Article inspector</h2><p>Select a tagged piece to see its recorded details.</p></div>
    <div className="empty-inspector">No article selected</div></aside>;

  const profile = item.profile;
  const history = movements.filter(event => event.tag === item.tag).sort((a,b) => b.sequence - a.sequence);
  const sources = [...new Map(history.map(x => [x.event_id, x])).values()];
  return <aside className="inspector" aria-label={'Stock details for ' + item.tag}>
    <div className="inspector-heading"><div className="eyebrow">SELECTED ARTICLE</div>
      <h2>{item.tag}</h2><p>{fact(profile?.category)} · {fact(profile?.design_code)}</p></div>
    <div className="inspector-photo">
      <StockPhotoPreview key={item.tag} tag={item.tag} photo={item.photo} large/>
      <small>{item.photo.status === 'AVAILABLE' ? 'Recorded primary photograph' : item.photo.status === 'RECORDED_PRIVATE' ? 'Private photo recorded; preview unavailable until secure media service exists' : 'No real photograph recorded for this piece'}</small>
    </div>
    <div className="inspector-tabs" role="group" aria-label="Article detail sections">
      {(['overview','gold','diamonds','photos','movements','documents'] as const).map(name =>
        <button key={name} type="button" aria-pressed={tab === name} className={tab === name ? 'active' : ''}
          onClick={() => setTab(name)}>{name === 'documents' ? 'Sources' : name.charAt(0).toUpperCase() + name.slice(1)}</button>)}
    </div>
    {tab === 'overview' && <div className="inspector-body">
      <h3>Jewellery identity</h3><dl className="detail-grid">
        <Field label="Tag" value={item.tag}/>
        <Field label="Type" value={fact(profile?.jewellery_type)}/>
        <Field label="Category" value={fact(profile?.category)}/>
        <Field label="Metal" value={fact(profile?.metal)}/>
        <Field label="Design code" value={fact(profile?.design_code)}/>
        <Field label="Collection" value={fact(profile?.collection)}/>
      </dl><h3>Stock & custody</h3><dl className="detail-grid">
        <Field label="Legal owner" value={item.owner_id}/>
        <Field label="Current holder" value={item.holder_id}/>
        <Field label="Custody" value={item.custody === 'WITH_PARTY' ? 'With party' : 'With owner'}/>
        <Field label="Outstanding Jangad" value={item.outstanding_voucher ?? 'None recorded'}/>
        <Field label="Location (recorded)" value={fact(profile?.location)}/>
        <Field label="Recorded book cost" value={formatPaise(item.recorded_cost_paise)}/>
      </dl><p className="inspector-note">Custody status is not a verified physical count. No location is inferred from the holder.</p>
    </div>}
    {tab === 'gold' && <div className="inspector-body">
      <h3>Precious metal details</h3><dl className="detail-grid">
        <Field label="Metal" value={fact(profile?.metal)}/>
        <Field label="Purity" value={fact(profile?.purity)}/>
        <Field label="Fine gold (recorded)" value={item.fine_gold_g === null ? 'Not recorded' : item.fine_gold_g + ' g'}/>
        <Field label="Net weight" value={profile?.net_weight_g ? profile.net_weight_g + ' g' : 'Not recorded'}/>
        <Field label="Gross weight" value={profile?.gross_weight_g ? profile.gross_weight_g + ' g' : 'Not recorded'}/>
        <Field label="Hallmark / HUID reference" value={fact(profile?.hallmark)}/>
      </dl><p className="inspector-note">Fine weight, purity, hallmarks and gross/net weights are independent recorded facts. No weight is recalculated or certified here.</p>
    </div>}
    {tab === 'diamonds' && <div className="inspector-body">
      <h3>Recorded diamond summary</h3><dl className="detail-grid">
        <Field label="Total recorded diamond" value={item.diamond_ct === null ? 'Not recorded' : item.diamond_ct + ' ct'}/>
        <Field label="Natural / lab-grown" value={fact(profile?.stone_origin)}/>
        <Field label="Stone count" value={profile?.stone_count == null ? 'Not recorded' : String(profile.stone_count)}/>
        <Field label="Shape" value={fact(profile?.stone_shape)}/>
        <Field label="Colour" value={fact(profile?.stone_colour)}/>
        <Field label="Clarity" value={fact(profile?.stone_clarity)}/>
        <Field label="Certificate lab" value={fact(profile?.certificate_lab)}/>
        <Field label="Certificate number" value={fact(profile?.certificate_number)}/>
      </dl><p className="inspector-note">This is a catalogue summary, not independently verified per-stone grading or a certificate check. Split parcels and individual stones need separate identities and evidence.</p>
    </div>}
    {tab === 'photos' && <div className="inspector-body">
      <h3>Article photographs</h3>
      <StockPhotoPreview key={'gallery-' + item.tag} tag={item.tag} photo={item.photo} large/>
      <p className="inspector-note">Only a recorded primary image can appear here. Multi-photo galleries, authenticated image capture, private encrypted storage and photo-inclusive backups are future release gates.</p>
    </div>}
    {tab === 'movements' && <div className="inspector-body">
      <h3>Custody history</h3>
      {history.length === 0 ? <p className="muted">No recorded custody movements.</p> :
        <ol className="event-list">{history.map(event => <li key={event.event_id}>
          <span className="event-kind">{event.kind === 'ISSUE' ? 'Jangad issued' : 'Return received'}</span>
          <strong>{event.from_holder} → {event.to_holder}</strong>
          <small>Event #{event.sequence} · Voucher {event.voucher_id}</small>
          <small>Source reference: {event.source_ref}</small></li>)}</ol>}
      <p className="inspector-note">Dates and physical signatures are not stored in this pilot. Event order is authoritative only for these fictional records.</p>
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

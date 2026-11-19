import { useEffect, useState } from 'react';
import { isPilotSnapshot } from './types';
import type { PilotSnapshot } from './types';
import { StockRegister } from './components/StockRegister';
import { ItemInspector } from './components/ItemInspector';
import { JangadReview } from './components/JangadReview';
import { AccountingPreview } from './components/AccountingPreview';

type Workspace = 'inventory' | 'accounting';
type Operation = 'stock' | 'jangad';

export default function App() {
  const [payload, setPayload] = useState<PilotSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<Workspace>('inventory');
  const [operation, setOperation] = useState<Operation>('stock');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch('/pilot-data.json', { cache: 'no-store', signal: abort.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Demo snapshot missing. Run the fictional data generator first.');
        return response.json() as Promise<unknown>;
      })
      .then(json => {
        if (!isPilotSnapshot(json)) throw new Error('Invalid or non-fictional pilot snapshot. Access denied.');
        setPayload(json);
        setSelectedTag(json.stock[0]?.tag ?? null);
      })
      .catch(reason => { if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : 'Cannot load the fictional data'); });
    return () => abort.abort();
  }, []);

  const selectedItem = payload?.stock.find(item => item.tag === selectedTag) ?? null;
  return <div className="shell">
    <aside className="rail" aria-label="Primary SMD workspaces">
      <div className="brand"><div className="brand-mark">SMD</div><span>JEWELLERY ERP <small>v2 PILOT</small></span></div>
      <div className="rail-label">WORKSPACES</div>
      <nav className="rail-navigation">
        <button type="button" className={workspace === 'inventory' ? 'active' : ''}
          aria-current={workspace === 'inventory' ? 'page' : undefined}
          onClick={() => setWorkspace('inventory')}>
          <span className="nav-symbol" aria-hidden="true">▦</span>Inventory Management</button>
        <button type="button" className={workspace === 'accounting' ? 'active' : ''}
          aria-current={workspace === 'accounting' ? 'page' : undefined}
          onClick={() => setWorkspace('accounting')}>
          <span className="nav-symbol" aria-hidden="true">≡</span>Accounting</button>
      </nav>
      <div className="rail-bottom"><span className="pulse" aria-hidden="true"></span>Offline fictional pilot
        <small>No real customer data · No posting</small></div>
    </aside>
    <div className="app-main">
      <header className="topbar"><div className="breadcrumbs">SMD <span>›</span>
        {workspace === 'inventory' ? 'Inventory Management' : 'Accounting'}
        <span>›</span>{workspace === 'accounting' ? 'Financial effect' : operation === 'stock' ? 'Stock register' : 'Jangad & returns'}</div>
        <div className="topbar-side"><span className="pill">DEMO DATA ONLY</span><span className="user-pill">FICTION · DEMO</span></div>
      </header>
      <main>
        <div className="test-warning" role="status"><strong>Isolated engineering pilot.</strong> Records are synthetic, credentials are fixtures, photographs and dates are not stored, and all screens are read-only.</div>
        {error ? <div className="error-state" role="alert"><strong>Cannot load SMD fictional stock</strong><p>{error}</p><code>python -m v2.operator.generate_demo</code></div>
          : !payload ? <div className="loading-state" role="status">Loading verified fictional SQLite snapshot…</div>
          : workspace === 'inventory' ? <>
              <div className="operation-tabs" role="group" aria-label="Inventory operations">
                <button type="button" className={operation === 'stock' ? 'active' : ''} aria-pressed={operation === 'stock'} onClick={() => setOperation('stock')}>Stock register</button>
                <button type="button" className={operation === 'jangad' ? 'active' : ''} aria-pressed={operation === 'jangad'} onClick={() => setOperation('jangad')}>Jangad & returns</button>
                <span className="operation-placeholder">Diamonds · Manufacturing · Count: later validated modules</span>
              </div>
              {operation === 'stock' ? <section className="workview">
                  <header className="view-heading"><div><span className="eyebrow">INVENTORY MANAGEMENT / STOCK</span>
                    <h1>Jewellery stock</h1><p>Search exact recorded tags and inspect their source-linked custody history.</p></div>
                    <span className="readonly-tag">Read-only stock · Pilot</span></header>
                  <div className="inventory-layout">
                    <StockRegister stock={payload.stock} selectedTag={selectedTag} onSelect={setSelectedTag}/>
                    <ItemInspector key={selectedTag ?? 'none'} item={selectedItem} movements={payload.movements}/>
                  </div>
                </section>
                : <JangadReview stock={payload.stock} lines={payload.voucher_lines}/>}
            </>
          : <AccountingPreview lines={payload.voucher_lines} events={payload.movements}/>}
      </main>
      <footer className="app-footer">SMD v2 engineering pilot · Tenant: {payload?.tenant_ref ?? '—'} · No real business transactions available</footer>
    </div>
  </div>;
}

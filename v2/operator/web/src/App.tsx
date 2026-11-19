import { useEffect, useState } from 'react';
import { isPilotSnapshot } from './types';
import type { PilotSnapshot } from './types';
import { StockRegister } from './components/StockRegister';
import { ItemInspector } from './components/ItemInspector';
import { JangadReview } from './components/JangadReview';
import { AccountingPreview } from './components/AccountingPreview';
import { StockPulse } from './components/StockPulse';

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
      <div className="brand"><div className="brand-mark">SMD</div><span>JEWELLERY <small>OPERATIONS DESK</small></span></div>
      <div className="rail-label">WORKSPACES</div>
      <nav className="rail-navigation">
        <button type="button" className={workspace === 'inventory' ? 'active' : ''}
          aria-current={workspace === 'inventory' ? 'page' : undefined}
          onClick={() => setWorkspace('inventory')}>
          <span className="nav-symbol" aria-hidden="true">01</span><span>Inventory <small>Stock & custody</small></span></button>
        <button type="button" className={workspace === 'accounting' ? 'active' : ''}
          aria-current={workspace === 'accounting' ? 'page' : undefined}
          onClick={() => setWorkspace('accounting')}>
          <span className="nav-symbol" aria-hidden="true">02</span><span>Accounting <small>Financial sources</small></span></button>
      </nav>
      <div className="rail-bottom"><span className="pulse" aria-hidden="true"></span>Local evaluation
        <small>Fictional records only</small><small>Read-only · No posting</small></div>
    </aside>
    <div className="app-main">
      <header className="topbar"><div className="breadcrumbs">SMD <span>›</span>
        {workspace === 'inventory' ? 'Inventory Management' : 'Accounting'}
        <span>›</span>{workspace === 'accounting' ? 'Financial effect' : operation === 'stock' ? 'Stock register' : 'Jangad & returns'}</div>
        <div className="topbar-side"><span className="topbar-mode">Wholesale workbench</span><span className="pill">FICTIONAL PILOT</span></div>
      </header>
      <main>
        <div className="test-warning" role="status"><strong>Evaluation only.</strong> This view contains fictional pieces, not live SMD inventory. Photo storage, secure operator access and financial posting are not connected.</div>
        {error ? <div className="error-state" role="alert"><strong>Cannot load SMD fictional stock</strong><p>{error}</p><code>python -m v2.operator.generate_demo</code></div>
          : !payload ? <div className="loading-state" role="status">Loading verified fictional SQLite snapshot…</div>
          : workspace === 'inventory' ? <>
              <div className="operation-tabs" role="group" aria-label="Inventory operations">
                <button type="button" className={operation === 'stock' ? 'active' : ''} aria-pressed={operation === 'stock'} onClick={() => setOperation('stock')}>Stock register</button>
                <button type="button" className={operation === 'jangad' ? 'active' : ''} aria-pressed={operation === 'jangad'} onClick={() => setOperation('jangad')}>Jangad & returns</button>
                <span className="operation-placeholder">Diamond desk · Manufacturing · Physical count: integration pending</span>
              </div>
              {operation === 'stock' ? <section className="workview">
                  <header className="view-heading"><div><span className="eyebrow">INVENTORY MANAGEMENT / STOCK</span>
                    <h1>Stock & design register</h1><p>Identify the piece, inspect its recorded metal and stone details, and trace its custody.</p></div>
                    <span className="readonly-tag">Read-only stock · Pilot</span></header>
                  <StockPulse stock={payload.stock}/>
                  <div className="inventory-layout">
                    <StockRegister stock={payload.stock} selectedTag={selectedTag} onSelect={setSelectedTag}/>
                    <ItemInspector key={selectedTag ?? 'none'} item={selectedItem} movements={payload.movements}/>
                  </div>
                </section>
                : <JangadReview stock={payload.stock} lines={payload.voucher_lines}/>}
            </>
          : <AccountingPreview lines={payload.voucher_lines} events={payload.movements}/>}
      </main>
      <footer className="app-footer"><span>SMD Jewellery · Operator workbench preview</span><span>Isolated tenant: {payload?.tenant_ref ?? '—'} · No live transactions</span></footer>
    </div>
  </div>;
}

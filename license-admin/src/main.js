import { createClient } from '@supabase/supabase-js';
import './styles.css';

const root = document.getElementById('app');
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const configured = Boolean(url && key && url.startsWith('https://'));
const supabase = configured ? createClient(url, key, {
  auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: false }
}) : null;

const state = {
  session: null, clients: [], busy: false, error: '', notice: '',
  query: '', mode: 'customers', selectedEmail: ''
};

function esc(value) {
  return String(value == null ? '' : value)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function termName(term) {
  if (term === 'PERMANENT') return 'Permanent';
  if (term === '6_MONTHS') return '6 months';
  if (term === '12_MONTHS') return '12 months';
  return 'Not assigned';
}

function expiryLabel(client) {
  if (client.term === 'PERMANENT') return 'Never expires';
  if (!client.expires_at) return 'Not activated';
  const value = new Date(client.expires_at);
  return Number.isFinite(value.getTime()) ?
    value.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) :
    'Invalid expiry';
}

function isActive(client) {
  return client.status === 'ACTIVE' &&
    (client.term === 'PERMANENT' || Boolean(client.expires_at && new Date(client.expires_at).getTime() > Date.now()));
}

function statusText(client) {
  if (client.status === 'SUSPENDED') return 'Suspended';
  if (client.status === 'PENDING') return 'Pending';
  return isActive(client) ? 'Active' : 'Expired';
}

function termOptions(selected) {
  return [['6_MONTHS','6 months'],['12_MONTHS','12 months'],['PERMANENT','Permanent']]
    .map(([value, label]) => '<option value="' + value + '"' + (selected === value ? ' selected' : '') + '>' + label + '</option>')
    .join('');
}

function topMessage() {
  return (state.error ? '<div class="notice notice-error" role="alert">' + esc(state.error) + '</div>' : '') +
    (state.notice ? '<div class="notice notice-success" role="status">' + esc(state.notice) + '</div>' : '');
}

function layoutStart() {
  return '<div class="shell"><aside class="sidebar">' +
    '<div class="logo"><div class="logo-glyph">◇</div><div><strong>Jewellery ERP</strong><small>Licence Manager</small></div></div>' +
    '<nav><button class="nav-button' + (state.mode === 'customers' ? ' selected' : '') + '" data-mode="customers">Client directory</button>' +
    '<button class="nav-button' + (state.mode === 'approve' ? ' selected' : '') + '" data-mode="approve">Approve new email</button>' +
    '<button class="nav-button' + (state.mode === 'renew' ? ' selected' : '') + '" data-mode="renew">Extend subscription</button>' +
    '<button class="nav-button' + (state.mode === 'brand' ? ' selected' : '') + '" data-mode="brand">Client branding</button></nav>' +
    '<div class="sidebar-end"><p>Private owner dashboard</p><button class="small-button" data-action="logout">Sign out</button></div>' +
    '</aside><main class="content"><header class="topbar"><div><span class="eyebrow">WHITE-LABEL CONTROL</span>' +
    '<h1>Subscriptions &amp; clients</h1><p>One complete-access plan. Manual cash collection. No online checkout.</p></div>' +
    '<span class="owner-pill">Owner access</span></header>' + topMessage();
}

function clientRows() {
  const query = state.query.toLowerCase();
  const filtered = state.clients.filter(c => !query ||
    String(c.email).includes(query) || String(c.business_name).toLowerCase().includes(query));
  if (!filtered.length) {
    return '<div class="empty"><div class="empty-icon">◇</div><h3>No matching jewellers</h3>' +
      '<p>Approve the first customer email to create an isolated licence record.</p></div>';
  }
  return '<div class="table-scroll"><table><thead><tr>' +
    '<th>Jeweller</th><th>Subscription</th><th>Validity</th><th>Status</th><th></th></tr></thead><tbody>' +
    filtered.map(c => '<tr><td><div class="name-cell"><span class="avatar">' +
      esc(String(c.business_name || '?').slice(0, 1).toUpperCase()) + '</span><div><strong>' +
      esc(c.business_name) + '</strong><small>' + esc(c.email) + '</small></div></div></td>' +
      '<td><span class="term">' + esc(termName(c.term)) + '</span></td>' +
      '<td>' + esc(expiryLabel(c)) + '</td>' +
      '<td><span class="status status-' + esc(statusText(c).toLowerCase()) + '">' +
      esc(statusText(c)) + '</span></td>' +
      '<td><button class="table-action" data-renew="' + esc(c.email) + '">Manage</button></td></tr>')
      .join('') + '</tbody></table></div>';
}

function directory() {
  const active = state.clients.filter(isActive).length;
  const permanent = state.clients.filter(c => c.status === 'ACTIVE' && c.term === 'PERMANENT').length;
  const expirySoon = state.clients.filter(c =>
    c.status === 'ACTIVE' && c.term !== 'PERMANENT' && c.expires_at &&
    new Date(c.expires_at).getTime() > Date.now() &&
    new Date(c.expires_at).getTime() < Date.now() + 30*86400000).length;
  return '<div class="metrics"><section class="metric"><span>Registered jewellers</span><strong>' + state.clients.length +
    '</strong><small>Whitelisted emails</small></section>' +
    '<section class="metric"><span>Active licences</span><strong>' + active +
    '</strong><small>Full access</small></section>' +
    '<section class="metric"><span>Permanent licences</span><strong>' + permanent +
    '</strong><small>No expiry date</small></section>' +
    '<section class="metric"><span>Expiring in 30 days</span><strong>' + expirySoon +
    '</strong><small>Cash collection follow-up</small></section></div>' +
    '<section class="panel"><div class="panel-head"><div><h2>Client directory</h2>' +
    '<p>Each entry belongs to a separate jewellery business.</p></div>' +
    '<button class="primary-button" data-mode="approve">+ Add jeweller</button></div>' +
    '<div class="toolbar"><label class="search-label"><span>Search clients</span>' +
    '<input name="search" type="search" placeholder="Search business or approved email…" value="' +
    esc(state.query) + '"></label><span class="muted-count">' +
    state.clients.length + ' records</span></div>' + clientRows() + '</section>';
}

function approveForm() {
  return '<section class="panel narrow"><div class="panel-head"><div><h2>Whitelist a jeweller</h2>' +
    '<p>Approve their email after collecting payment in person.</p></div></div>' +
    '<form data-form="approve" class="form-grid">' +
    '<label>Jeweller / business name<input name="business" required maxlength="160" autocomplete="organization" placeholder="e.g. SMD Jewellers"></label>' +
    '<label>Approved email<input name="email" type="email" required maxlength="254" autocomplete="off" placeholder="owner@jeweller.com"></label>' +
    '<label>Displayed brand name<input name="brand" maxlength="160" placeholder="Business name on the desktop"></label>' +
    '<label>Subscription period<select name="term">' + termOptions('12_MONTHS') + '</select></label>' +
    '<label>Cash receipt reference<input name="receipt" required maxlength="100" placeholder="Your unique receipt number"></label>' +
    '<label>Cash amount (₹, optional)<input name="amount" inputmode="decimal" type="number" min="0.01" step="0.01" placeholder="Amount received"></label>' +
    '<div class="form-foot"><p>No invoice gateway or automatic online charge will be created.</p>' +
    '<button class="primary-button" type="submit"' + (state.busy ? ' disabled' : '') + '>Whitelist &amp; activate</button></div></form></section>';
}

function selected() {
  return state.clients.find(c => c.email === state.selectedEmail) || null;
}

function clientSelect() {
  return '<label>Approved client email<select name="email" required>' +
    '<option value="">Choose a jeweller…</option>' +
    state.clients.map(c => '<option value="' + esc(c.email) + '"' +
      (c.email === state.selectedEmail ? ' selected' : '') + '>' +
      esc(c.business_name + ' — ' + c.email) + '</option>').join('') +
    '</select></label>';
}

function renewForm() {
  const c = selected();
  const current = c ? '<div class="selection-info"><strong>' + esc(c.business_name) + '</strong>' +
    '<span>Current: ' + esc(termName(c.term)) + ' · ' + esc(expiryLabel(c)) + '</span></div>' : '';
  return '<section class="panel narrow"><div class="panel-head"><div><h2>Extend subscription</h2>' +
    '<p>Choose the new duration once you receive the cash payment.</p></div></div>' +
    '<form data-form="renew" class="form-grid">' +
    clientSelect() + current +
    '<label>Extend by<select name="term">' + termOptions('12_MONTHS') + '</select></label>' +
    '<label>New cash receipt reference<input name="receipt" required maxlength="100" placeholder="Unique receipt number"></label>' +
    '<label>Cash received (₹, optional)<input name="amount" inputmode="decimal" type="number" min="0.01" step="0.01" placeholder="Cash amount"></label>' +
    '<div class="tip">For 6 or 12 months, remaining paid time is preserved. Permanent has no expiry. A permanent licence cannot be silently downgraded.</div>' +
    '<div class="form-foot"><p>Changes are recorded in an immutable payment history.</p>' +
    '<button class="primary-button" type="submit"' + (state.busy ? ' disabled' : '') + '>Apply subscription</button></div></form></section>';
}

function brandForm() {
  const c = selected();
  return '<section class="panel narrow"><div class="panel-head"><div><h2>Customer branding</h2>' +
    '<p>One ERP codebase, with client-specific identity.</p></div></div>' +
    '<form data-form="brand" class="form-grid">' + clientSelect() +
    '<label>Displayed business name<input name="brand" required maxlength="160" value="' +
      esc(c ? c.display_name : '') + '" placeholder="Business display name"></label>' +
    '<div class="colors"><label>Primary colour<input name="primary" type="color" value="' +
      esc(c ? c.primary_hex : '#172735') + '"></label>' +
    '<label>Accent colour<input name="accent" type="color" value="' +
      esc(c ? c.accent_hex : '#C2A068') + '"></label></div>' +
    '<div class="tip">Brand settings are stored now. Client EXE icon/logo distribution will be connected after secure tenant sign-in is implemented.</div>' +
    '<div class="form-foot"><p>Branding changes do not change subscription status.</p>' +
    '<button class="primary-button" type="submit"' + (state.busy ? ' disabled' : '') + '>Save branding</button></div></form></section>';
}

function signIn() {
  return '<div class="auth-layout"><div class="auth-illustration"><div class="auth-symbol">◇</div>' +
    '<div><span class="eyebrow">PRIVATE OPERATOR CONSOLE</span><h1>One licence.<br>Complete access.</h1>' +
    '<p>Approve jewellers, collect cash personally, and set their subscription to 6 months, 12 months, or Permanent.</p></div>' +
    '<small>Customer logins are not managed here. This sign-in is exclusively for the owner administrator.</small></div>' +
    '<div class="auth-content"><div class="auth-form"><h2>Owner sign in</h2>' +
    '<p>Secure administrator access to subscriptions and branding.</p>' + topMessage() +
    '<form data-form="login"><label>Administrator email<input type="email" name="email" autocomplete="username" required></label>' +
    '<label>Administrator password<input type="password" name="password" autocomplete="current-password" required></label>' +
    '<button class="primary-button wide" type="submit"' + (state.busy ? ' disabled' : '') + '>Sign in to dashboard</button></form>' +
    '<div class="auth-foot">No customer password, OTP, magic link or online payment process is provided by this portal.</div>' +
    '</div></div></div>';
}

function render() {
  if (!configured) {
    root.innerHTML = '<div class="setup"><div class="logo-glyph">◇</div><h2>Private dashboard is not configured</h2>' +
      '<p>Set the Supabase project URL and public publishable key in the hosting environment. Private admin credentials must remain server-side.</p></div>';
    return;
  }
  if (!state.session) {
    root.innerHTML = signIn();
    return;
  }
  root.innerHTML = layoutStart() +
    (state.mode === 'approve' ? approveForm() :
      state.mode === 'renew' ? renewForm() :
        state.mode === 'brand' ? brandForm() : directory()) +
    '<footer class="content-footer">Private owner tool · No public checkout · Customer business data is not exposed here.</footer></main></div>';
}

async function api(body) {
  const headers = { Authorization: 'Bearer ' + state.session.access_token };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/licenses', {
    method: body ? 'POST' : 'GET',
    headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store'
  });
  let payload;
  try { payload = await response.json(); } catch { throw new Error('Invalid licensing server response'); }
  if (!response.ok) throw new Error(payload.error || 'Request failed');
  return payload.data;
}

async function refresh() {
  const userId = state.session?.user?.id;
  const requestEpoch = state.authEpoch || 0;
  const requestSequence = state.refreshSequence = (state.refreshSequence || 0) + 1;
  if (!userId) { state.clients = []; return; }
  const records = await api();
  // Discard old reads after a user switch, sign-out, mutation, or newer read.
  if (state.session?.user?.id !== userId ||
      (state.authEpoch || 0) !== requestEpoch ||
      state.refreshSequence !== requestSequence) return;
  state.clients = Array.isArray(records) ? records : [];
}

function resetMessages() {
  state.error = '';
  state.notice = '';
}

root.addEventListener('click', async event => {
  const mode = event.target.closest('[data-mode]');
  if (mode) {
    resetMessages();
    state.mode = mode.dataset.mode;
    render();
    return;
  }
  const renew = event.target.closest('[data-renew]');
  if (renew) {
    state.selectedEmail = renew.dataset.renew;
    state.mode = 'renew';
    resetMessages();
    render();
    return;
  }
  if (event.target.closest('[data-action="logout"]')) {
    await supabase.auth.signOut();
    state.session = null;
    state.clients = [];
    resetMessages();
    render();
  }
});

root.addEventListener('input', event => {
  if (event.target.name === 'search') {
    state.query = event.target.value;
    const start = event.target.selectionStart;
    render();
    const field = root.querySelector('input[name="search"]');
    if (field) { field.focus(); try { field.setSelectionRange(start, start); } catch {} }
  }
});

root.addEventListener('change', event => {
  // Login email fields must never trigger a re-render and erase credentials.
  if (state.session && (state.mode === 'renew' || state.mode === 'brand') &&
      event.target.matches('select[name="email"]')) {
    state.selectedEmail = event.target.value;
    render();
  }
});

root.addEventListener('submit', async event => {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  if (state.busy) return;
  const values = Object.fromEntries(new FormData(form));
  const action = form.dataset.form;
  state.busy = true;
  // Invalidate in-flight directory loads before mutating licensing state.
  state.refreshSequence = (state.refreshSequence || 0) + 1;
  resetMessages();
  render();
  try {
    if (action === 'login') {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: String(values.email), password: String(values.password)
      });
      if (error || !data.session) throw new Error('Administrator credentials were not accepted');
      state.session = data.session;
      await refresh();
      state.notice = 'Signed in successfully';
      state.mode = 'customers';
    } else {
      const input = { action, ...values };
      if (action === 'approve' && !input.brand) input.brand = input.business;
      await api(input);
      await refresh();
      state.notice = action === 'brand' ? 'Client branding saved' :
        action === 'approve' ? 'Email whitelisted and subscription activated' : 'Subscription updated';
      state.mode = 'customers';
    }
  } catch (error) {
    state.error = error && error.message ? error.message : 'Request failed';
  } finally {
    state.busy = false;
    render();
  }
});

if (supabase) {
  // Update the bearer token without destroying half-filled forms when
  // Supabase emits TOKEN_REFRESHED or repeats SIGNED_IN for the same user.
  supabase.auth.onAuthStateChange((event, nextSession) => {
    const oldId = state.session?.user?.id || null;
    const newId = nextSession?.user?.id || null;
    state.session = nextSession;
    if (oldId === newId) return;
    state.authEpoch = (state.authEpoch || 0) + 1;
    const epoch = state.authEpoch;
    state.clients = [];
    state.selectedEmail = '';
    state.query = '';
    state.mode = 'customers';
    resetMessages();
    render();
    if (newId) {
      // Deferring avoids Supabase Auth callback reentrancy. Every response is
      // bound to the exact user/session epoch that initiated the load.
      setTimeout(() => {
        if (state.authEpoch !== epoch || state.session?.user?.id !== newId) return;
        refresh().then(() => {
          if (state.authEpoch === epoch && state.session?.user?.id === newId) render();
        }).catch(error => {
          if (state.authEpoch !== epoch || state.session?.user?.id !== newId) return;
          state.clients = [];
          state.error = error?.message || 'Unable to load client directory';
          render();
        });
      }, 0);
    }
  });
}

async function initialize() {
  if (!supabase) { render(); return; }
  const epoch = state.authEpoch || 0;
  const { data } = await supabase.auth.getSession();
  // Do not restore an old session if sign-out or user switch happened.
  if ((state.authEpoch || 0) !== epoch) return;
  state.session = data.session;
  const initialUserId = data.session?.user?.id;
  if (initialUserId) {
    try {
      await refresh();
    } catch (error) {
      if ((state.authEpoch || 0) !== epoch ||
          state.session?.user?.id !== initialUserId) return;
      state.clients = [];
      state.error = error.message || 'Could not fetch licenses';
    }
  }
  if ((state.authEpoch || 0) === epoch &&
      state.session?.user?.id === initialUserId) render();
}

initialize();

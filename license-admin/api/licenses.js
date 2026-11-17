import { createClient } from '@supabase/supabase-js';

let serviceClient;
function service() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Private service environment is not configured');
  }
  let endpoint;
  try { endpoint = new URL(SUPABASE_URL); } catch {
    throw new Error('Invalid Supabase URL');
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash) {
    throw new Error('Supabase admin API requires an HTTPS endpoint without credentials');
  }
  if (!serviceClient) {
    serviceClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
  }
  return serviceClient;
}

function send(res, status, data) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(status).json(data);
}

function clean(value, maxLength = 200) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength + 1) : '';
}

function isEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validTerm(value) {
  return ['6_MONTHS', '12_MONTHS', 'PERMANENT'].includes(value);
}

function amountOrNull(value) {
  if (value === '' || value === null || value === undefined) return null;
  if (typeof value !== 'string' && typeof value !== 'number') throw new Error('Invalid cash amount');
  const text = String(value);
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(text)) throw new Error('Invalid INR cash amount');
  const number = Number(text);
  if (!Number.isFinite(number) || number <= 0) throw new Error('Invalid INR cash amount');
  return number;
}

async function authorized(req) {
  const owner = process.env.LICENSE_ADMIN_USER_ID;
  const ownerEmail = String(process.env.LICENSE_ADMIN_EMAIL || '').trim().toLowerCase();
  if (!owner || !/^[0-9a-f-]{36}$/i.test(owner) || !isEmail(ownerEmail)) {
    return { error: 'Owner authorization is not configured', status: 503 };
  }
  const auth = req.headers.authorization || '';
  const match = /^Bearer ([A-Za-z0-9._-]+)$/.exec(auth);
  if (!match) return { error: 'Sign in to the owner portal', status: 401 };
  const client = service();
  const { data, error } = await client.auth.getUser(match[1]);
  if (error || !data.user) return { error: 'Invalid owner session', status: 401 };
  if (data.user.id !== owner ||
      String(data.user.email || '').trim().toLowerCase() !== ownerEmail ||
      !data.user.email_confirmed_at) {
    return { error: 'Only the licensed ERP administrator may access this portal', status: 403 };
  }
  return { client };
}

function safePost(req) {
  if (req.method !== 'POST') return true;
  const permittedOrigin = process.env.LICENSE_ADMIN_ORIGIN;
  if (!permittedOrigin || req.headers.origin !== permittedOrigin) return false;
  return /^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '');
}

function rpcParams(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid form');
  const email = clean(body.email, 254).toLowerCase();
  if (!isEmail(email)) throw new Error('Enter a valid approved email');
  const term = clean(body.term, 20);
  if (body.action !== 'brand' && !validTerm(term)) throw new Error('Select 6, 12 months or Permanent');
  const receipt = clean(body.receipt, 100);
  if (body.action !== 'brand' && (!receipt || receipt.length > 100)) {
    throw new Error('Enter a unique cash receipt reference');
  }
  const amount = body.action === 'brand' ? null : amountOrNull(body.amount);
  if (body.action === 'approve') {
    const business = clean(body.business, 160);
    const brand = clean(body.brand || business, 160);
    if (!business || business.length > 160 || !brand || brand.length > 160) {
      throw new Error('Enter a jeweller name (up to 160 characters)');
    }
    return { name: 'erp_portal_approve', args: {
      p_email: email, p_business_name: business, p_brand_name: brand,
      p_term: term, p_receipt: receipt, p_amount: amount
    } };
  }
  if (body.action === 'renew') {
    return { name: 'erp_portal_renew', args: {
      p_email: email, p_term: term, p_receipt: receipt, p_amount: amount
    } };
  }
  if (body.action === 'brand') {
    const name = clean(body.brand, 160);
    const primary = clean(body.primary, 7);
    const accent = clean(body.accent, 7);
    if (!name || !/^#[0-9a-fA-F]{6}$/.test(primary) || !/^#[0-9a-fA-F]{6}$/.test(accent)) {
      throw new Error('Brand name and both hex colours are required');
    }
    return { name: 'erp_portal_brand', args: {
      p_email: email, p_display_name: name,
      p_primary_hex: primary, p_accent_hex: accent
    } };
  }
  throw new Error('Unknown action');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return send(res, 405, { error: 'Method not allowed' });
  }
  if (!safePost(req)) return send(res, 403, { error: 'Cross-site request blocked' });
  try {
    const { client, error, status } = await authorized(req);
    if (!client) return send(res, status, { error });
    let name = 'erp_portal_clients', args = {};
    if (req.method === 'POST') {
      try {
        ({ name, args } = rpcParams(req.body));
      } catch (validationError) {
        return send(res, 400, { error: validationError.message });
      }
    }
    const result = await client.rpc(name, args);
    if (result.error) {
      // Never echo connection strings, SQL or customer data in error messages.
      const code = String(result.error.code || '');
      if (code === '23505') return send(res, 409, { error: 'Email or receipt already exists' });
      if (req.method === 'POST' && ['P0001', '23514', '22P02'].includes(code)) {
        return send(res, 400, { error: 'Licence request rejected; verify the email, subscription state, and cash receipt' });
      }
      // GET has no form input: permission problems and RPC/service outages
      // are infrastructure errors, not customer validation failures.
      return send(res, 503, { error: 'Private licence database is temporarily unavailable' });
    }
    return send(res, 200, { data: result.data });
  } catch {
    return send(res, 503, { error: 'Private licensing service is not available' });
  }
}

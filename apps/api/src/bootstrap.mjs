import 'dotenv/config';
import pg from 'pg';
import argon2 from 'argon2';
import {assertEmptyForFirstAdministrator} from './bootstrap-lock.mjs';
const { Pool } = pg;
const email = (process.env.SMD_ADMIN_EMAIL ?? '').trim().toLowerCase();
const password = process.env.SMD_ADMIN_PASSWORD ?? '';
const name = (process.env.SMD_ORG_NAME ?? '').trim();
if (!process.env.DATABASE_URL || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || name.length < 2) {
  console.error('Provide DATABASE_URL, SMD_ADMIN_EMAIL, SMD_ADMIN_PASSWORD (12+ chars), SMD_ORG_NAME.');
  process.exit(1);
}
const pool = new Pool({connectionString:process.env.DATABASE_URL});
const cx = await pool.connect();
try {
  await cx.query('BEGIN');
  // Serialize the zero-user check across independent Windows/setup processes.
  // Otherwise two concurrent bootstraps could both create an ADMIN.
  await assertEmptyForFirstAdministrator(cx);
  const hash = await argon2.hash(password, {type:argon2.argon2id});
  const org = await cx.query('INSERT INTO organisations(name) VALUES ($1) RETURNING id',[name]);
  const user = await cx.query('INSERT INTO users(email,password_hash) VALUES ($1,$2) RETURNING id',[email,hash]);
  await cx.query("INSERT INTO memberships(organisation_id,user_id,role) VALUES ($1,$2,'ADMIN')",[org.rows[0].id,user.rows[0].id]);
  await cx.query('COMMIT');
  console.log('Organisation and first administrator created. Clear SMD_ADMIN_PASSWORD from your environment.');
} catch(e) {
  await cx.query('ROLLBACK');
  console.error('Bootstrap failed:',e.message);
  process.exitCode=1;
} finally {
  cx.release(); await pool.end();
}

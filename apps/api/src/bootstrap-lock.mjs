// A PostgreSQL transaction-scoped guard for the one-time SMD bootstrap.
// All bootstrap processes must acquire this lock before counting users.
// The lock is database-local and automatically releases on COMMIT/ROLLBACK.
export const BOOTSTRAP_LOCK_KEYS=Object.freeze([20261119, 71402]);

export async function assertEmptyForFirstAdministrator(cx){
 if(!cx||typeof cx.query!=='function')
  throw new Error('An open PostgreSQL transaction is required');
 await cx.query('SELECT pg_advisory_xact_lock($1::int,$2::int)',BOOTSTRAP_LOCK_KEYS);
 const result=await cx.query('SELECT count(*)::int AS n FROM users');
 if(!result?.rows||result.rows.length!==1||
    !Number.isSafeInteger(result.rows[0].n)||result.rows[0].n!==0)
  throw new Error('Bootstrap refused: database already has users or could not be verified. Use an audited admin workflow instead.');
}

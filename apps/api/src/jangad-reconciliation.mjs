// Read-only tenant-scoped reconciliation of committed Jangad issue/return evidence.
// Physical custody is NOT an INR posting, payment, transfer of title or cloud proof.
// This is a single PostgreSQL statement snapshot; weights remain exact numeric text.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNSIGNED=/^(0|[1-9][0-9]*)$/;
const WEIGHT=/^(0|[1-9][0-9]*)\.[0-9]{3}$/;
const METALS=new Set(['GOLD','SILVER','PLATINUM']);
const nonnegative=(n,label)=>{
 if(typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)return n;
 if(typeof n==='string'&&UNSIGNED.test(n)&&BigInt(n)<=BigInt(Number.MAX_SAFE_INTEGER))
  return Number(n);
 throw Error('Jangad reconciliation has invalid '+label);
};
const gramText=(n,label)=>{
 if(typeof n!=='string'||!WEIGHT.test(n))throw Error('Invalid '+label+' measurement');
 return n;
};

// Unlike available stock, outstanding Jangad units remain owned until an
// explicit, separately authorized sale or other ownership-changing voucher.
export async function auditJangadCustody({db,organisationId}){
 if(!db||typeof db.query!=='function')throw Error('Read-only database required');
 if(typeof organisationId!=='string'||!UUID.test(organisationId))
  throw Error('Valid organisation required for custody reconciliation');
 const response=await db.query(`WITH evidence AS (
   SELECT l.voucher_id,l.item_id,l.stock_snapshot,v.sealed,
     (r.operation_id IS NOT NULL) AS returned,
     (a.item_id IS NOT NULL) AS reserved
   FROM smd_jangad_issue_lines l
   JOIN smd_jangad_vouchers v
    ON v.organisation_id=l.organisation_id AND v.id=l.voucher_id
   LEFT JOIN smd_jangad_returns r
    ON r.organisation_id=l.organisation_id AND r.voucher_id=l.voucher_id
      AND r.item_id=l.item_id
   LEFT JOIN smd_jangad_active_items a
    ON a.organisation_id=l.organisation_id AND a.voucher_id=l.voucher_id
      AND a.item_id=l.item_id
   WHERE l.organisation_id=$1
  ), totals AS (
   SELECT count(*)::bigint AS issued,
    count(*) FILTER(WHERE returned)::bigint AS returned,
    count(*) FILTER(WHERE reserved)::bigint AS outstanding,
    count(*) FILTER(WHERE returned=reserved)::bigint AS inconsistent,
    count(*) FILTER(WHERE NOT sealed)::bigint AS unsealed,
    count(*) FILTER(WHERE reserved AND CASE
     WHEN stock_snapshot->>'metal' IS NULL OR
       stock_snapshot->>'metal' NOT IN ('GOLD','SILVER','PLATINUM') OR
       COALESCE(stock_snapshot->>'grossWeightG','') !~
         '^(0|[1-9][0-9]*)[.][0-9]{3}$' OR
       COALESCE(stock_snapshot->>'deductionWeightG','') !~
         '^(0|[1-9][0-9]*)[.][0-9]{3}$' OR
       COALESCE(stock_snapshot->>'netMetalWeightG','') !~
         '^(0|[1-9][0-9]*)[.][0-9]{3}$' OR
       COALESCE(stock_snapshot->>'fineMetalWeightG','') !~
         '^(0|[1-9][0-9]*)[.][0-9]{3}$' OR
       COALESCE(stock_snapshot->>'purityPermille','') !~
         '^[0-9]{1,4}[.][0-9]$'
     THEN true
     ELSE
       (stock_snapshot->>'grossWeightG')::numeric <= 0 OR
       (stock_snapshot->>'deductionWeightG')::numeric < 0 OR
       (stock_snapshot->>'purityPermille')::numeric <= 0 OR
       (stock_snapshot->>'purityPermille')::numeric > 1000 OR
       (stock_snapshot->>'netMetalWeightG')::numeric <>
        (stock_snapshot->>'grossWeightG')::numeric -
        (stock_snapshot->>'deductionWeightG')::numeric OR
       (stock_snapshot->>'fineMetalWeightG')::numeric <>
        round((stock_snapshot->>'netMetalWeightG')::numeric *
          (stock_snapshot->>'purityPermille')::numeric / 1000,3)
     END)::bigint AS bad_measurements
   FROM evidence
  ), weights AS (
   SELECT stock_snapshot->>'metal' AS metal,
    count(*)::bigint AS pieces,
    SUM((stock_snapshot->>'grossWeightG')::numeric(18,3))::text AS gross_g,
    SUM((stock_snapshot->>'netMetalWeightG')::numeric(18,3))::text AS net_g,
    SUM((stock_snapshot->>'fineMetalWeightG')::numeric(18,3))::text AS fine_g
   FROM evidence WHERE reserved GROUP BY stock_snapshot->>'metal'
  ), actual AS (
   SELECT count(*)::bigint AS active_count FROM smd_jangad_active_items
   WHERE organisation_id=$1
  )
  SELECT totals.*,actual.active_count,
   COALESCE((SELECT jsonb_agg(to_jsonb(weights) ORDER BY weights.metal)
    FROM weights),'[]'::jsonb) AS metals
  FROM totals CROSS JOIN actual`,[organisationId]);
 if(response.rowCount!==1)throw Error('Jangad reconciliation SQL did not return totals');
 const row=response.rows[0],issued=nonnegative(row.issued,'issued'),
  returned=nonnegative(row.returned,'returned'),
  outstanding=nonnegative(row.outstanding,'outstanding'),
  active=nonnegative(row.active_count,'active count'),
  inconsistent=nonnegative(row.inconsistent,'inconsistent lines'),
  unsealed=nonnegative(row.unsealed,'unsealed vouchers'),
  badMeasurements=nonnegative(row.bad_measurements,'source measurements');
 if(inconsistent||unsealed||badMeasurements||
   outstanding!==active||issued!==returned+outstanding)
  throw Error('Jangad custody source and active reservations disagree');
 if(!Array.isArray(row.metals)||row.metals.length>METALS.size)
  throw Error('Invalid Jangad metal reconciliation groups');
 const seen=new Set();
 const metals=row.metals.map(m=>{
  if(!m||!METALS.has(m.metal)||seen.has(m.metal))
   throw Error('Invalid or duplicate Jangad metal group');
  seen.add(m.metal);
  const pieces=nonnegative(m.pieces,'metal piece count'),
   grossWeightG=gramText(m.gross_g,'gross'),
   netMetalWeightG=gramText(m.net_g,'net'),
   fineMetalWeightG=gramText(m.fine_g,'fine');
  if(pieces<1)throw Error('Jangad metal group cannot be empty');
  const mg=n=>BigInt(n.replace('.',''));
  if(mg(netMetalWeightG)>mg(grossWeightG)||
   mg(fineMetalWeightG)>mg(netMetalWeightG))
   throw Error('Jangad metal weights are inconsistent');
  return Object.freeze({metal:m.metal,pieces,grossWeightG,
   netMetalWeightG,fineMetalWeightG});
 });
 if(metals.reduce((sum,x)=>sum+x.pieces,0)!==outstanding)
  throw Error('Jangad metal totals differ from outstanding count');
 return Object.freeze({
  issued,returned,outstanding,metals,localOnly:true,
  cloudConfirmed:false,monetaryPosting:false
 });
}

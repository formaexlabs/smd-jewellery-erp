// Operator-facing decision gate for the development-only cloud QC pilot.
// A remote journal match is not enough: the local projected cache must
// independently match the immutable local journal at the SAME cursor.
export async function verifyPilotMirrorChain({readRemote,readLocal}){
 if(typeof readRemote!=='function'||typeof readLocal!=='function')
  throw Error('Cloud and local pilot integrity readers are required');
 const report=await readRemote();
 if(!report||report.pilotOnly!==true||
    report.realInventoryAffected!==false||
    typeof report.verified!=='boolean'||
    !Number.isSafeInteger(report.localCursor)||report.localCursor<0)
  throw Error('Untrusted or malformed cloud QC pilot audit result');

 if(!report.verified){
  if(!['CLOUD_AHEAD','AUDIT_BOUND_EXCEEDED','EMPTY_PILOT'].includes(report.reason))
   throw Error('Unrecognized unsuccessful cloud QC pilot audit result');
  return report;
 }
 if(report.reason!=='MIRROR_MATCHED_AT_SNAPSHOT'||report.localCursor===0||
    !Number.isSafeInteger(report.checkedEvents)||
    report.checkedEvents!==report.localCursor)
  throw Error('Cloud QC pilot audit cannot substantiate verification');

 const local=await readLocal();
 if(!local||local.pilotOnly!==true||
    local.realInventoryAffected!==false||
    local.consistent!==true||local.status!=='SHADOW_VERIFIED'||
    !Number.isSafeInteger(local.cursor)||local.cursor!==report.localCursor||
    !Number.isSafeInteger(local.events)||local.events!==report.localCursor)
  throw Error('Local projected QC cache was not verified at the cloud journal cursor');
 return {...report,localProjectionChecked:true};
}

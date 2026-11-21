// Human-readable titles only. Physical custody != sale, ownership transfer,
// or a fresh receipt. Keep those distinct in the audit timeline.
const safeText=value=>typeof value==='string'&&value.trim()!==''&&value.length<=200
 ?value:null;
export function stockHistoryTitle(event){
 if(!event||typeof event!=='object')return 'Unverified stock history evidence';
 switch(event.type){
 case 'RECEIVED':
  return safeText(event.location_after)
   ?'Stock received · '+event.location_after:'Unverified stock history evidence';
 case 'RELOCATED':
  return safeText(event.location_after)
   ?'Relocated · '+event.location_after:'Unverified stock history evidence';
 case 'VOIDED':
  return 'Receipt voided';
 case 'JANGAD_ISSUED':
  return safeText(event.party_name)&&safeText(event.voucher_code)
   ?'Issued on Jangad · '+event.party_name+' · '+event.voucher_code
   :'Unverified Jangad custody evidence';
 case 'JANGAD_RETURNED':
  return safeText(event.party_name)&&safeText(event.voucher_code)
   ?'Returned from Jangad · '+event.party_name+' · '+event.voucher_code
   :'Unverified Jangad custody evidence';
 default:return 'Unverified stock history evidence';
 }
}

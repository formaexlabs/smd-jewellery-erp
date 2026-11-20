// Human-readable titles only. Physical custody != sale, ownership transfer,
// or a fresh receipt. Keep those distinct in the audit timeline.
const text=(value,label)=>{
 if(typeof value!=='string'||value.trim()===''||value.length>200)
  throw Error('Stock history is missing '+label);
 return value;
};
export function stockHistoryTitle(event){
 if(!event||typeof event!=='object')throw Error('Invalid stock history event');
 switch(event.type){
 case 'RECEIVED':
  return 'Stock received · '+text(event.location_after,'receipt location');
 case 'RELOCATED':
  return 'Relocated · '+text(event.location_after,'destination');
 case 'VOIDED':
  return 'Receipt voided';
 case 'JANGAD_ISSUED':
  return 'Issued on Jangad · '+text(event.party_name,'custody party')+
    ' · '+text(event.voucher_code,'voucher');
 case 'JANGAD_RETURNED':
  return 'Returned from Jangad · '+text(event.party_name,'custody party')+
    ' · '+text(event.voucher_code,'voucher');
 default:throw Error('Unknown stock history event type');
 }
}

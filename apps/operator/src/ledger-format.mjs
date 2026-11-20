// Exact ledger display units. Never convert financial atoms into Number.
// A minus sign represents the stored signed delta/balance, not a
// source-voucher inference about debit/credit or customer ownership.
const units=Object.freeze({
 INR_PAISE:Object.freeze({places:2,prefix:'₹',suffix:''}),
 GOLD_FINE_MG:Object.freeze({places:3,prefix:'',suffix:' g fine gold'}),
 SILVER_FINE_MG:Object.freeze({places:3,prefix:'',suffix:' g fine silver'}),
 PLATINUM_FINE_MG:Object.freeze({places:3,prefix:'',suffix:' g fine platinum'}),
 STONE_1E4_CT:Object.freeze({places:4,prefix:'',suffix:' ct'})
});
export const ledgerUnitLabels=Object.freeze({
 INR_PAISE:'INR · paise ledger',
 GOLD_FINE_MG:'Gold · fine milligrams',
 SILVER_FINE_MG:'Silver · fine milligrams',
 PLATINUM_FINE_MG:'Platinum · fine milligrams',
 STONE_1E4_CT:'Stones · 1/10,000 carat'
});
export function formatLedgerAtoms(atoms,unit){
 const spec=units[unit];
 if(!spec)throw Error('Unsupported accounting unit');
 if(typeof atoms!=='string'||atoms.length>65||
    !/^-?(0|[1-9][0-9]*)$/.test(atoms)||atoms==='-0')
  throw Error('Invalid exact accounting balance');
 const negative=atoms.startsWith('-');
 const magnitude=BigInt(negative?atoms.slice(1):atoms);
 const factor=10n**BigInt(spec.places);
 const whole=(magnitude/factor).toString();
 const fraction=(magnitude%factor).toString().padStart(spec.places,'0');
 return (negative?'-':'')+spec.prefix+whole+'.'+fraction+spec.suffix;
}

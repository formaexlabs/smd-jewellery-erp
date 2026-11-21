// Pure job selection and source-lot pagination invariants for the Windows ERP.
export function canUseJobDetail(selectedJobId,detailJobId){
 return typeof selectedJobId==='string'&&selectedJobId.length>0&&
   selectedJobId===detailJobId;
}
export function canApplyJobDetail({requestedJobId,selectedJobId,
 requestSequence,currentSequence,alive}){
 return Boolean(alive&&canUseJobDetail(selectedJobId,requestedJobId)&&
   requestSequence===currentSequence);
}
export function makeLotSearchParams({search='',cursor=null,limit=50}={}){
 if(!Number.isInteger(limit)||limit<1||limit>100)
  throw Error('Invalid source lot page limit');
 if(typeof search!=='string'||search.trim().length>120)
  throw Error('Invalid bullion search');
 const q=new URLSearchParams({limit:String(limit)});
 if(search.trim())q.set('q',search.trim());
 if(cursor!==null){
  if(typeof cursor!=='string'||!/^[A-Za-z0-9_-]+$/.test(cursor))
   throw Error('Invalid bullion continuation cursor');
  q.set('cursor',cursor);
 }
 return q.toString();
}

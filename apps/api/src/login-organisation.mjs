// Membership choice happens ONLY after a password has been verified.
// It must never silently select an arbitrary first business.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function resolveLoginOrganisation(memberships,requestedOrganisationId){
 if(!Array.isArray(memberships))throw Error('Unverified organisation memberships');
 const seen=new Set();
 const organisations=memberships.map(row=>{
  const id=row?.organisation_id;
  const name=row?.organisation_name;
  if(typeof id!=='string'||!UUID.test(id)||
     typeof name!=='string'||name.trim().length<1||name.length>200||
     seen.has(id.toLowerCase()))
   throw Error('Invalid or duplicate local membership evidence');
  seen.add(id.toLowerCase());
  return {id,name};
 });
 if(organisations.length===0)return {kind:'deny'};
 if(requestedOrganisationId){
  const selected=organisations.find(o=>o.id.toLowerCase()===requestedOrganisationId.toLowerCase());
  return selected?{kind:'selected',organisationId:selected.id}:{kind:'deny'};
 }
 if(organisations.length===1)
  return {kind:'selected',organisationId:organisations[0].id};
 return {kind:'choice',organisations};
}

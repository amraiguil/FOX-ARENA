export function createMediaHandler(env, request = fetch) {
 return async (req,res) => {
  res.setHeader('Cache-Control','private, no-store');
  const fail=(status,error)=>res.status(status).json({error});
  if(req.method!=='GET')return fail(405,'Method not allowed.');
  const url=(env.SUPABASE_URL||env.VITE_SUPABASE_URL||'').replace(/\/$/,'');const key=env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key)return fail(503,'Media delivery is not connected yet.');
  const {id,part}=req.query||{};
  if(!/^[0-9a-f-]{36}$/i.test(id||'')||!['cover','asset','page'].includes(part))return fail(400,'Invalid release.');
  const page=Number(req.query?.page);
  if(part==='page'&&(!/^(?:[0-9]|1[0-5])$/.test(String(req.query?.page??''))||!Number.isInteger(page)))return fail(400,'Invalid chapter page.');
  const headers={apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'};
  try{
   const response=await request(`${url}/rest/v1/media?id=eq.${id}&select=status,cover,asset,pages`,{headers});
   if(!response.ok)return fail(502,'Media could not be loaded.');const item=(await response.json())[0];if(!item)return fail(404,'Release not found.');
   if(item.status!=='published'){
    const token=/^Bearer (\S+)$/.exec(req.headers.authorization||'')?.[1];if(!token)return fail(404,'Release not found.');
    const verified=await request(`${url}/auth/v1/user`,{headers:{apikey:key,Authorization:`Bearer ${token}`}});if(!verified.ok)return fail(403,'Administrator access required.');
    const actor=await verified.json();if(actor.app_metadata?.role!=='admin'||(actor.banned_until&&Date.parse(actor.banned_until)>Date.now()))return fail(403,'Administrator access required.');
   }
   // Support files uploaded before migration to the private bucket.
   const file=part==='page'?item.pages?.[page]||'':item[part]||'';const prefix=`${url}/storage/v1/object/public/media/`;
   const path=file.startsWith('storage://media/')?file.slice(16):file.startsWith(prefix)?file.slice(prefix.length):'';
   if(!path||path.split('/').some(s=>s==='..'||s==='.'||!s))return fail(404,'Media file not found.');
   const signed=await request(`${url}/storage/v1/object/sign/media/${path.split('/').map(encodeURIComponent).join('/')}`,{method:'POST',headers,body:JSON.stringify({expiresIn:3600})});
   if(!signed.ok)return fail(502,'Media could not be opened.');const data=await signed.json();
   if(typeof data.signedURL!=='string')return fail(502,'Invalid media destination.');
   const destination=new URL(data.signedURL.startsWith('/object/')?`${url}/storage/v1${data.signedURL}`:data.signedURL,`${url}/storage/v1/`);
   if(destination.origin!==new URL(url).origin)return fail(502,'Invalid media destination.');
   if(req.query?.preview==='1')return res.status(200).json({url:destination.href});
   return res.redirect(302,destination.href);
  }catch{return fail(502,'Media is temporarily unavailable.');}
 };
}
export default createMediaHandler(process.env);

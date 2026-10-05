// This module runs only on Vercel. The service key must never enter the browser bundle.
export function createAdminHandler(env, request = fetch) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const reply = (status, value) => res.status(status).json(value);
    if (!['GET', 'POST'].includes(req.method)) {res.setHeader('Allow', 'GET, POST');return reply(405, {error:'Method not allowed.'});}
    const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return reply(503, {error:'Member management has not been connected yet.'});
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];
    if (!token) return reply(401, {error:'Please log in.'});
    const headers = {apikey:key, Authorization:`Bearer ${key}`, 'Content-Type':'application/json'};
    try {
      const verified = await request(`${url}/auth/v1/user`, {headers:{apikey:key,Authorization:`Bearer ${token}`}});
      if (!verified.ok) return reply(401, {error:'Your session expired. Please log in again.'});
      const actor = await verified.json();
      if (actor.app_metadata?.role !== 'admin' || (actor.banned_until && Date.parse(actor.banned_until)>Date.now())) return reply(403, {error:'Administrator access is required.'});
      const owner = !!env.FOX_OWNER_EMAIL && actor.email?.toLowerCase() === env.FOX_OWNER_EMAIL.toLowerCase();
      if (req.method === 'GET') {
        const page = Math.max(1, Math.min(10000, Number(req.query?.page) || 1));
        const response = await request(`${url}/auth/v1/admin/users?page=${Math.floor(page)}&per_page=25`, {headers});
        if (!response.ok) return reply(502, {error:'Could not load members. Please try again.'});
        const data = await response.json();
        const users = (data.users || []).map(u=>({id:u.id,email:u.email||'',name:u.user_metadata?.display_name||u.user_metadata?.full_name||'',role:u.app_metadata?.role==='admin'?'admin':'member',created_at:u.created_at,last_sign_in_at:u.last_sign_in_at,banned_until:u.banned_until,provider:u.app_metadata?.provider||'email'}));
        return reply(200, {users,hasMore:users.length===25,owner});
      }
      if (!owner) return reply(403, {error:'Only the site owner can change member access. Set FOX_OWNER_EMAIL on the server.'});
      const body = typeof req.body==='string'?JSON.parse(req.body):req.body;
      if (!body || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id) || !['promote','demote','suspend','restore'].includes(body.action)) return reply(400, {error:'Invalid member action.'});
      if (body.id===actor.id) return reply(409, {error:'You cannot change your own administrator access.'});
      const targetResponse = await request(`${url}/auth/v1/admin/users/${body.id}`, {headers});
      if (!targetResponse.ok) return reply(404, {error:'Member not found.'});
      const target = await targetResponse.json();
      if (target.email?.toLowerCase()===env.FOX_OWNER_EMAIL.toLowerCase()) return reply(409, {error:'The owner account is protected.'});
      const update = body.action==='suspend'?{ban_duration:'876000h'}:body.action==='restore'?{ban_duration:'none'}:{app_metadata:{...target.app_metadata,role:body.action==='promote'?'admin':'member'}};
      const response = await request(`${url}/auth/v1/admin/users/${body.id}`, {method:'PUT',headers,body:JSON.stringify(update)});
      if (!response.ok) return reply(502, {error:'Could not update member access. Please try again.'});
      return reply(200, {ok:true});
    } catch {return reply(500, {error:'The member service is unavailable. Please try again.'});}
  };
}
export default createAdminHandler(process.env);

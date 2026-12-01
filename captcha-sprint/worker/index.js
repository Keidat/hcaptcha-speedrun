const TTL = 30 * 60 * 1000;
const json = (data, status = 200) => Response.json(data, {status});
const list = value => (value || '').split(',').map(x => x.trim()).filter(Boolean);
const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), x => x.toString(16).padStart(2, '0')).join('');
const testKey = '10000000-ffff-ffff-ffff-000000000001';

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (!origin || !list(env.ALLOWED_ORIGINS).includes(origin)) return json({error:'origin_denied'}, 403);
    const headers = {'Access-Control-Allow-Origin':origin, 'Vary':'Origin', 'Cache-Control':'no-store', 'Access-Control-Allow-Methods':'POST, OPTIONS', 'Access-Control-Allow-Headers':'Content-Type'};
    let response;
    if (request.method === 'OPTIONS') response = new Response(null, {status:204});
    else if (request.method !== 'POST') response = json({error:'method_not_allowed'},405);
    else if (!request.headers.get('Content-Type')?.startsWith('application/json')) response = json({error:'json_required'},415);
    else if (!env.HCAPTCHA_SECRET || !env.HCAPTCHA_SITEKEY || env.HCAPTCHA_SITEKEY.includes('REPLACE') || env.HCAPTCHA_SITEKEY === testKey || !list(env.ALLOWED_HOSTNAMES).length) response = json({error:'server_not_configured'},503);
    else {
      try {
        response = await env.ARENA.get(env.ARENA.idFromName('personal-arena-v1')).fetch(request);
      } catch { response = json({error:'server_unavailable'},503); }
    }
    const result = new Response(response.body, response);
    for (const [key,value] of Object.entries(headers)) result.headers.set(key,value);
    return result;
  }
};

// A single durable coordinator makes token claims and round updates serial.
// Intended for small personal deployments, not a public high-traffic leaderboard.
export class Arena {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  async fetch(request) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const path = new URL(request.url).pathname;
      if (!['/start','/status','/verify'].includes(path)) return json({error:'not_found'},404);
      const reader = request.body?.getReader();
      if (!reader) return json({error:'invalid_body'},400);
      let size = 0, chunks = [];
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 20000) { await reader.cancel(); return json({error:'body_too_large'},413); }
        chunks.push(value);
      }
      let body;
      try { const bytes = new Uint8Array(size); let offset=0; for(const part of chunks){bytes.set(part,offset);offset+=part.length;} body=JSON.parse(new TextDecoder().decode(bytes)); } catch { return json({error:'invalid_body'},400); }
      if (!body || typeof body !== 'object') return json({error:'invalid_body'},400);
      const now = Date.now(), storage = this.ctx.storage;
      if (!(await storage.getAlarm())) await storage.setAlarm(now + TTL);
      const ipHash = await digest(request.headers.get('CF-Connecting-IP') || 'local');
      if (path === '/start') {
        const key = 'rate:'+ipHash, rate = await storage.get(key);
        if (rate && now - rate.at < 30000) return json({error:'cooldown'},429);
        await storage.put(key,{at:now,expires:now+TTL});
        const id = crypto.randomUUID();
        const game = {id,origin:request.headers.get('Origin'),started:now,expires:now+TTL,round:0,splits:[],lastAttempt:0};
        await storage.put('game:'+id,game);
        return json(this.snapshot(game,now));
      }
      if (typeof body.id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.id)) return json({error:'invalid_session'},400);
      const game = await storage.get('game:'+body.id);
      if (!game || now >= game.expires) return json({error:'session_expired'},410);
      if (game.origin !== request.headers.get('Origin')) return json({error:'origin_denied'},403);
      if (path === '/status') return json(this.snapshot(game,now));
      if (game.round === 10) return json(this.snapshot(game,now));
      if (!Number.isInteger(body.round) || body.round !== game.round + 1) return json({error:'round_conflict'},409);
      if (typeof body.token !== 'string' || !body.token || body.token.length > 16000) return json({error:'invalid_token'},400);
      if (now - game.lastAttempt < 1500) return json({error:'cooldown'},429);
      const tokenKey = 'token:'+await digest(body.token);
      if (await storage.get(tokenKey)) return json({error:'token_reused'},409);
      // Claim BEFORE contacting hCaptcha. A timeout must require a fresh token.
      await storage.put(tokenKey,{expires:now+TTL});
      game.lastAttempt = now;
      await storage.put('game:'+game.id,game);
      const form = new URLSearchParams({secret:this.env.HCAPTCHA_SECRET,response:body.token,sitekey:this.env.HCAPTCHA_SITEKEY});
      const ip = request.headers.get('CF-Connecting-IP');
      if (ip) form.set('remoteip',ip);
      let verdict;
      try {
        const response = await fetch('https://api.hcaptcha.com/siteverify',{method:'POST',body:form,signal:AbortSignal.timeout(10000)});
        if (!response.ok) return json({error:'verification_unavailable'},503);
        verdict = await response.json();
      } catch { return json({error:'verification_unavailable'},503); }
      if (verdict.success !== true) return json({error:'verification_failed'},422);
      if (!list(this.env.ALLOWED_HOSTNAMES).includes(verdict.hostname)) return json({error:'hostname_mismatch'},403);
      const finished = Date.now();
      if (finished >= game.expires) return json({error:'session_expired'},410);
      game.round++;
      game.splits.push(finished-game.started);
      await storage.put('game:'+game.id,game);
      return json(this.snapshot(game,finished));
    });
  }
  snapshot(game, now) { return {id:game.id,round:game.round,splits:game.splits,elapsedMs:game.round===10?game.splits[9]:now-game.started,complete:game.round===10}; }
  async alarm() {
    const now=Date.now(), rows=await this.ctx.storage.list();
    const expired=[...rows].filter(([,v])=>v.expires<=now).map(([k])=>k);
    for(let i=0;i<expired.length;i+=128) await this.ctx.storage.delete(expired.slice(i,i+128));
    if(rows.size>expired.length) await this.ctx.storage.setAlarm(now+TTL);
  }
}

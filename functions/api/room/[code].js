// © Ian Macialek. All rights reserved.
// Only answer requests coming from this site's own pages, so other sites can't use up your free limits.
function fromOwnSite(request) {
  const host = new URL(request.url).host;
  const src = request.headers.get('Origin') || request.headers.get('Referer');
  if (!src) return false;
  try { return new URL(src).host === host; } catch (e) { return false; }
}
// Shared party room: phones add songs to an inbox; the big screen collects them.
// Also keeps a rough daily count of storage saves so extras can pause before the free limit.
const LIMIT = 1000;          // Cloudflare KV free plan: about 1,000 saves per day (resets 00:00 UTC)
const SAVER_AT = 800;        // above this, cheers pause
const STRICT_AT = 920;       // above this, phone "now singing" updates pause too (songs still get added)
const FLUSH_EVERY = 20;      // report this room's saves to the daily total every 20 saves (keeps overhead tiny)

const clean = (s, n) => String(s || '').replace(/[<>]/g, '').slice(0, n);
const json = (d, st = 200) => new Response(JSON.stringify(d), { status: st, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const today = () => new Date().toISOString().slice(0, 10);
const modeFor = (u) => (u >= STRICT_AT ? 'strict' : u >= SAVER_AT ? 'saver' : 'normal');

export async function onRequest({ request, env, params }) {
  if (!fromOwnSite(request)) return json({ error: 'not-allowed' }, 403);
  if (!env.KARAOKE) return json({ error: 'storage-not-linked' }, 503);
  const code = clean(params.code, 12).toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) return json({ error: 'bad-room' }, 400);
  const key = 'room:' + code, uKey = 'usage:' + today();
  const load = async () => {
    const r = (await env.KARAOKE.get(key, { type: 'json' })) || { inbox: [], state: { now: null, queue: [] } };
    if (r.wd !== today()) { r.wd = today(); r.w = 0; r.seen = 0; }
    return r;
  };
  const usageNow = async (r) => (parseInt(await env.KARAOKE.get(uKey), 10) || 0) + (r.w || 0);
  const save = async (r) => {
    r.w = (r.w || 0) + 1;
    if (r.w >= FLUSH_EVERY) {
      const total = (parseInt(await env.KARAOKE.get(uKey), 10) || 0) + r.w + 1;
      await env.KARAOKE.put(uKey, String(total), { expirationTtl: 60 * 60 * 48 });
      r.w = 0; r.seen = total;
    }
    await env.KARAOKE.put(key, JSON.stringify(r), { expirationTtl: 60 * 60 * 24 });
  };

  if (request.method === 'GET') {
    const r = await load();
    const used = (r.seen || 0) + (r.w || 0);
    return json({ inbox: r.inbox, state: r.state, cheer: r.cheer, usage: { used, limit: LIMIT, mode: modeFor(used) } });
  }
  if (request.method !== 'POST') return json({ error: 'method' }, 405);

  const body = await request.json().catch(() => ({}));
  const room = await load();
  const used = await usageNow(room);
  room.seen = used - (room.w || 0);
  const mode = modeFor(used);
  if (used >= LIMIT) return json({ error: 'daily-limit', mode: 'limit' }, 429);

  if (body.action === 'add') {
    if (room.inbox.length >= 50) return json({ error: 'full' }, 429);
    const item = { uid: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), singer: clean(body.singer, 40) || 'Guest', title: clean(body.title, 120) || 'Song', id: /^[A-Za-z0-9_-]{11}$/.test(body.id || '') ? body.id : null };
    room.inbox.push(item); await save(room); return json({ ok: true, uid: item.uid, mode });
  }
  if (body.action === 'cheer') {
    if (mode !== 'normal') return json({ error: 'paused', mode }, 429);
    const add = Math.max(1, Math.min(50, parseInt(body.count, 10) || 1));
    const emo = Array.from(String(body.emo || '')).filter((c) => ['😂', '❤', '🔥', '🎸', '️'].includes(c)).join('').slice(0, 40);
    const claps = Math.max(0, Math.min(50, parseInt(body.claps, 10) || 0));
    room.cheer = { n: ((room.cheer && room.cheer.n) || 0) + add, last: add, claps, emo, from: clean(body.singer, 40) || 'Someone' };
    await save(room); return json({ ok: true, mode });
  }
  if (body.action === 'ack') {
    const ids = new Set(body.uids || []); room.inbox = room.inbox.filter((i) => !ids.has(i.uid)); await save(room); return json({ ok: true, mode });
  }
  if (body.action === 'state') {
    if (mode === 'strict') return json({ error: 'paused', mode }, 429);
    const s = body.state || {};
    room.state = { now: s.now ? { singer: clean(s.now.singer, 40), title: clean(s.now.title, 120) } : null, queue: (s.queue || []).slice(0, 40).map((q) => ({ singer: clean(q.singer, 40), title: clean(q.title, 120) })) };
    await save(room); return json({ ok: true, mode });
  }
  return json({ error: 'action' }, 400);
}

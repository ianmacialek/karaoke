// Shared party room: phones add songs to an inbox; the big screen collects them.
const clean = (s, n) => String(s || '').replace(/[<>]/g, '').slice(0, n);
const json = (d, st = 200) => new Response(JSON.stringify(d), { status: st, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function onRequest({ request, env, params }) {
  if (!env.KARAOKE) return json({ error: 'storage-not-linked' }, 503);
  const code = clean(params.code, 12).toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) return json({ error: 'bad-room' }, 400);
  const key = 'room:' + code;
  const load = async () => (await env.KARAOKE.get(key, { type: 'json' })) || { inbox: [], state: { now: null, queue: [] } };
  const save = (r) => env.KARAOKE.put(key, JSON.stringify(r), { expirationTtl: 60 * 60 * 24 });

  if (request.method === 'GET') return json(await load());
  if (request.method !== 'POST') return json({ error: 'method' }, 405);

  const body = await request.json().catch(() => ({}));
  const room = await load();
  if (body.action === 'add') {
    if (room.inbox.length >= 50) return json({ error: 'full' }, 429);
    const item = { uid: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), singer: clean(body.singer, 40) || 'Guest', title: clean(body.title, 120) || 'Song', id: /^[A-Za-z0-9_-]{11}$/.test(body.id || '') ? body.id : null };
    room.inbox.push(item); await save(room); return json({ ok: true, uid: item.uid });
  }
  if (body.action === 'cheer') {
    const add = Math.max(1, Math.min(50, parseInt(body.count, 10) || 1));
    room.cheer = { n: ((room.cheer && room.cheer.n) || 0) + add, last: add, from: clean(body.singer, 40) || 'Someone' };
    await save(room); return json({ ok: true });
  }
  if (body.action === 'ack') {
    const ids = new Set(body.uids || []); room.inbox = room.inbox.filter((i) => !ids.has(i.uid)); await save(room); return json({ ok: true });
  }
  if (body.action === 'state') {
    const s = body.state || {};
    room.state = { now: s.now ? { singer: clean(s.now.singer, 40), title: clean(s.now.title, 120) } : null, queue: (s.queue || []).slice(0, 40).map((q) => ({ singer: clean(q.singer, 40), title: clean(q.title, 120) })) };
    await save(room); return json({ ok: true });
  }
  return json({ error: 'action' }, 400);
}

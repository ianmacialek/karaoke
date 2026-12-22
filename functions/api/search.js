// Searches YouTube with the key stored in Cloudflare (YT_KEY), so guests never see it.
export async function onRequest({ request, env }) {
  const h = { 'content-type': 'application/json', 'cache-control': 'no-store' };
  if (!env.YT_KEY) return new Response(JSON.stringify({ error: 'no-key' }), { status: 501, headers: h });
  const u = new URL(request.url);
  const q = (u.searchParams.get('q') || '').slice(0, 100);
  if (!q) return new Response(JSON.stringify({ error: 'no-query' }), { status: 400, headers: h });
  const api = 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=5&q=' + encodeURIComponent(q) + '&key=' + env.YT_KEY;
  const r = await fetch(api, { headers: { Referer: u.origin + '/' } });
  const d = await r.json();
  if (d.error) return new Response(JSON.stringify({ error: d.error.message }), { status: 502, headers: h });
  const items = (d.items || []).map((i) => ({ id: i.id.videoId, title: i.snippet.title, channel: i.snippet.channelTitle }));
  return new Response(JSON.stringify({ items }), { headers: h });
}

// Recipe import helper (PLAN REC-3): a Cloudflare Worker you run in your own free account.
// Browsers can't read other websites, so the app asks this helper instead:
//   GET https://<your-helper>/?url=https://some.site/recipe  →  { "jsonld": [ ...the page's JSON-LD blocks... ] }
// It only fetches pages (GET), only returns the page's structured recipe data (never the page itself), and
// gives up on pages that are too big or too slow. Paste this whole file into a new Worker. See docs/IMPORT_HELPER.md.

const MAX_BYTES = 3 * 1024 * 1024;   // 3 MB of HTML is plenty for any recipe page
const TIMEOUT_MS = 10_000;
// Set ALLOWED_ORIGIN (a Worker variable) to your app's address, e.g. https://you.github.io, to let only it use the helper.

function reply(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  });
}

/** The page's <script type="application/ld+json"> blocks, parsed; blocks that aren't JSON are left out. */
export function jsonLdBlocks(html) {
  const out = [];
  const re = /<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    const body = m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, '');
    try { out.push(JSON.parse(body)); } catch {
      try { out.push(JSON.parse(body.replace(/[\u0000-\u001f]+/g, ' '))); } catch { /* not JSON */ }
    }
  }
  return out;
}

async function readCapped(res) {
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); throw new Error('page too big'); }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return new TextDecoder().decode(all);
}

export default {
  async fetch(request, env = {}) {
    const origin = env.ALLOWED_ORIGIN || '*';
    if (request.method === 'OPTIONS') return reply({}, 204, origin);
    if (request.method !== 'GET') return reply({ error: 'only GET' }, 405, origin);
    const caller = request.headers.get('origin');
    if (env.ALLOWED_ORIGIN && caller && caller !== env.ALLOWED_ORIGIN) return reply({ error: 'not allowed' }, 403, origin);

    let target;
    try { target = new URL(new URL(request.url).searchParams.get('url') || ''); } catch { return reply({ error: 'no url' }, 400, origin); }
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return reply({ error: 'web pages only' }, 400, origin);

    let page;
    try {
      page = await fetch(target.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': 'Mozilla/5.0 (compatible; RecipeImportHelper/1.0)' },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch { return reply({ error: 'page didn’t answer' }, 502, origin); }
    if (!page.ok) return reply({ error: `page answered ${page.status}` }, 502, origin);
    if (!/html|xml/i.test(page.headers.get('content-type') || 'text/html')) return reply({ error: 'not a web page' }, 502, origin);

    let html;
    try { html = await readCapped(page); } catch (e) { return reply({ error: e instanceof Error ? e.message : 'unreadable page' }, 502, origin); }
    return reply({ jsonld: jsonLdBlocks(html) }, 200, origin);
  }
};

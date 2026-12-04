import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JavaScript, pasted as-is into a Cloudflare Worker
import helper, { jsonLdBlocks } from './recipe-helper.js';

const call = (q: string, init: RequestInit = {}, env = {}) =>
  helper.fetch(new Request(`https://helper.example/${q}`, init), env) as Promise<Response>;
const page = '<html><head><script type="application/ld+json">{"@type":"Recipe","name":"Soup"}</script></head><body>secret page text</body></html>';

const html = { headers: { 'content-type': 'text/html; charset=utf-8' } };
afterEach(() => vi.unstubAllGlobals());

describe('recipe import helper', () => {
  it('returns only the JSON-LD of the page', async () => {
    const got: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => { got.push(u); return new Response(page, { headers: { 'content-type': 'text/html' } }); });
    const res = await call('?url=https%3A%2F%2Fsite.example%2Fsoup');
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ jsonld: [{ '@type': 'Recipe', name: 'Soup' }] });
    expect(body).not.toContain('secret page text');
    expect(got).toEqual(['https://site.example/soup']);
  });

  it('refuses what it should', async () => {
    vi.stubGlobal('fetch', async () => new Response(page, html));
    expect((await call('?url=file%3A%2F%2F%2Fetc%2Fpasswd')).status).toBe(400);
    expect((await call('')).status).toBe(400);
    expect((await call('?url=https%3A%2F%2Fa.example', { method: 'POST', body: 'x' })).status).toBe(405);
    const only = { ALLOWED_ORIGIN: 'https://me.github.io' };
    expect((await call('?url=https%3A%2F%2Fa.example', { headers: { origin: 'https://other.example' } }, only)).status).toBe(403);
    const ok = await call('?url=https%3A%2F%2Fa.example', { headers: { origin: 'https://me.github.io' } }, only);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://me.github.io');
  });

  it('gives up on big pages and failed fetches', async () => {
    vi.stubGlobal('fetch', async () => new Response('x'.repeat(3 * 1024 * 1024 + 10), html));
    expect(await (await call('?url=https%3A%2F%2Fa.example')).json()).toEqual({ error: 'page too big' });
    vi.stubGlobal('fetch', async () => new Response('gone', { status: 404 }));
    expect(await (await call('?url=https%3A%2F%2Fa.example')).json()).toEqual({ error: 'page answered 404' });
    vi.stubGlobal('fetch', async () => new Response('{}', { headers: { 'content-type': 'application/pdf' } }));
    expect(await (await call('?url=https%3A%2F%2Fa.example')).json()).toEqual({ error: 'not a web page' });
    vi.stubGlobal('fetch', async () => { throw new Error('dns'); });
    expect((await call('?url=https%3A%2F%2Fa.example')).status).toBe(502);
  });
});

describe('the helper and the app read JSON-LD the same way', () => {
  // The helper is pasted into a Worker on its own, so it keeps its own copy of the reader.
  it('gives the same blocks for every import fixture', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const { jsonLdBlocks: app } = await import('../src/domain/importer');
    const dir = new URL('../src/domain/import-fixtures/', import.meta.url);
    const names = readdirSync(dir).filter((f) => f.endsWith('.html'));
    expect(names.length).toBeGreaterThan(0);
    for (const f of names) {
      const html = readFileSync(new URL(f, dir), 'utf8');
      expect(jsonLdBlocks(html), f).toEqual(app(html));
    }
  });
});

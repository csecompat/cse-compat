/**
 * Regression tests for Serper paging: found live — Serper capped num=20 to
 * 10 results, so window-slicing returned an empty page 2. Page-aligned
 * requests must use Serper's native {num, page}.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { serperAdapter } from '../src/adapters/serper';
import { formatGoogleResponse } from '../src/googleFormat';
import type { SearchRequest } from '../src/types';

const REQ = (start: number, num: number): SearchRequest => ({
  q: 'best pizza new york',
  cx: 'abc',
  start,
  num,
  safe: 'off',
  siteRestrictEndpoint: false,
});

function organicPage(pageStart: number, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    title: `Result ${pageStart + i}`,
    link: `https://r${pageStart + i}.example/`,
    snippet: `snippet ${pageStart + i}`,
    position: i + 1,
  }));
}

/** Mock Serper that honors {num, page} but CAPS num at 10 (observed live). */
function mockSerper() {
  const calls: Array<{ num: number; page: number }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      const num = Math.min(body.num ?? 10, 10); // the live cap
      const page = body.page ?? 1;
      calls.push({ num: body.num, page });
      return new Response(JSON.stringify({ organic: organicPage((page - 1) * num + 1, num) }), { status: 200 });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

const CREDS = { apiKey: 'k' };
const SIGNAL = new AbortController().signal;

describe('serper paging vs the num cap', () => {
  it('page 2 (start=11, num=10) uses native page=2 and returns 10 results', async () => {
    const calls = mockSerper();
    const res = await serperAdapter.search(REQ(11, 10), CREDS, SIGNAL);
    expect(calls).toEqual([{ num: 10, page: 2 }]);
    expect(res.results).toHaveLength(10);
    expect(res.results[0].title).toBe('Result 11');
    expect(res.hasMore).toBe(true);
  });

  it('page 1 stays a single page=1 request', async () => {
    const calls = mockSerper();
    const res = await serperAdapter.search(REQ(1, 10), CREDS, SIGNAL);
    expect(calls).toEqual([{ num: 10, page: 1 }]);
    expect(res.results[0].title).toBe('Result 1');
  });

  it('aligned num=5 pages map correctly (start=6 -> page 2 of size 5)', async () => {
    const calls = mockSerper();
    const res = await serperAdapter.search(REQ(6, 5), CREDS, SIGNAL);
    expect(calls).toEqual([{ num: 5, page: 2 }]);
    expect(res.results).toHaveLength(5);
    expect(res.results[0].title).toBe('Result 6');
  });

  it('unaligned window (start=4, num=10) stitches two pages', async () => {
    const calls = mockSerper();
    const res = await serperAdapter.search(REQ(4, 10), CREDS, SIGNAL);
    expect(calls.length).toBe(2);
    expect(res.results).toHaveLength(10);
    expect(res.results[0].title).toBe('Result 4');
    expect(res.results[9].title).toBe('Result 13');
  });

  function mockPages(pages: Record<number, number>) {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body));
        bodies.push(body);
        const page = body.page ?? 1;
        return new Response(JSON.stringify({ organic: organicPage((page - 1) * 10 + 1, pages[page] ?? 0) }), { status: 200 });
      }),
    );
    return bodies;
  }

  it('a short page is not the end: nextPage points at the next aligned page', async () => {
    mockPages({ 1: 7, 2: 10 });
    const res = await serperAdapter.search(REQ(1, 10), CREDS, SIGNAL);
    expect(res.results).toHaveLength(7);
    const body = formatGoogleResponse(res, REQ(1, 10)) as { queries: { nextPage?: Array<{ startIndex: number }> } };
    expect(body.queries.nextPage?.[0].startIndex).toBe(11);
  });

  it('following nextPage walks every short page once, then stops', async () => {
    mockPages({ 1: 7, 2: 10, 3: 9 });
    const seen: string[] = [];
    let start: number | undefined = 1;
    let requests = 0;
    while (start !== undefined) {
      requests++;
      const req = REQ(start, 10);
      const body = formatGoogleResponse(await serperAdapter.search(req, CREDS, SIGNAL), req) as {
        items?: Array<{ link: string }>;
        queries: { nextPage?: Array<{ startIndex: number }> };
      };
      seen.push(...(body.items ?? []).map((i) => i.link));
      start = body.queries.nextPage?.[0].startIndex;
    }
    expect(seen).toHaveLength(26);
    expect(new Set(seen).size).toBe(26);
    expect(requests).toBe(4); // three pages, then one empty page
  });

  it('never offers a page past the 100-result cap', async () => {
    mockPages({ 10: 10 });
    const res = await serperAdapter.search(REQ(91, 10), CREDS, SIGNAL);
    const body = formatGoogleResponse(res, REQ(91, 10)) as { queries: Record<string, unknown> };
    expect(body.queries.nextPage).toBeUndefined();
  });

  it('unaligned start after a short page still reaches page 2', async () => {
    mockPages({ 1: 7, 2: 10 });
    const res = await serperAdapter.search(REQ(8, 10), CREDS, SIGNAL);
    expect(res.results[0].title).toBe('Result 11');
    expect(res.hasMore).toBe(true);
  });

  it('an empty page ends the results', async () => {
    mockPages({});
    const res = await serperAdapter.search(REQ(11, 10), CREDS, SIGNAL);
    expect(res.results).toHaveLength(0);
    expect(res.hasMore).toBe(false);
  });

  it('sends filters upstream, and sends none by default', async () => {
    const bodies = mockPages({ 1: 10 });
    await serperAdapter.search(REQ(1, 10), CREDS, SIGNAL);
    await serperAdapter.search(
      { ...REQ(1, 10), safe: 'active', lr: 'lang_de', cr: 'countryDE' },
      CREDS,
      SIGNAL,
    );
    expect(bodies[0]).toEqual({ q: 'best pizza new york', num: 10 });
    expect(bodies[1]).toMatchObject({ safe: 'active', lr: 'lang_de', cr: 'countryDE' });
  });
});

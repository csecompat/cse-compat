/**
 * Serper-style Google SERP adapter (BYOK).
 *
 * Paging: Serper caps/normalizes `num` on some plans (observed: num=20
 * returns 10), so prefix-window fetching silently breaks page 2. Instead:
 *  - Page-aligned requests (start = 1 + k*num — how Google clients actually
 *    paginate) map directly onto Serper's native {num, page}.
 *  - Unaligned requests fetch the two adjacent pages and slice across them.
 *  - A short page is NOT the last page: Serper routinely returns 7-9 results
 *    for num=10 with a full page after it (observed live). It sends no
 *    "more results" flag either, so only an empty page ends the results.
 */
import { ProviderError } from '../types';
import type { NormalizedResponse, ProviderAdapter, ProviderCredentials, SearchRequest } from '../types';
import { effectiveQuery } from '../params';

export const serperAdapter: ProviderAdapter = {
  name: 'serper',

  async search(req: SearchRequest, creds: ProviderCredentials, signal: AbortSignal): Promise<NormalizedResponse> {
    const firstIndex = req.start - 1;
    const q = effectiveQuery(req);
    const page = Math.floor(firstIndex / req.num) + 1;
    const offset = firstIndex % req.num;

    if (offset === 0) {
      // Page-aligned: one native {num, page} request.
      const organic = await fetchPage(q, req, creds, signal, req.num, page);
      return toResponse(req, organic.slice(0, req.num), firstIndex, organic.length > 0);
    }

    // Unaligned: the window spans exactly two Serper pages of size num. Page 2
    // is needed even when page 1 is short, because a short page is not the end.
    const [a, b] = await Promise.all([
      fetchPage(q, req, creds, signal, req.num, page),
      fetchPage(q, req, creds, signal, req.num, page + 1),
    ]);
    const window = [...a.slice(offset, req.num), ...b.slice(0, offset)];
    return toResponse(req, window, firstIndex, b.length > 0);
  },
};

async function fetchPage(
  q: string,
  req: SearchRequest,
  creds: ProviderCredentials,
  signal: AbortSignal,
  num: number,
  page: number,
): Promise<SerperOrganic[]> {
  const payload: Record<string, unknown> = { q, num };
  if (page > 1) payload.page = page;
  if (req.gl) payload.gl = req.gl.toLowerCase();
  if (req.hl) payload.hl = req.hl;
  if (req.safe === 'active') payload.safe = 'active';
  if (req.lr) payload.lr = req.lr;
  if (req.cr) payload.cr = req.cr;
  // dateRestrict and sort are deliberately not sent: with a date filter, Serper
  // returns opaque google.com/goto links instead of real URLs (seen live, 2026-12-26).

  let resp: Response;
  try {
    resp = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'X-API-KEY': creds.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (e) {
    throw new ProviderError('serper', `network error: ${(e as Error).message}`);
  }

  if (resp.status === 401 || resp.status === 403) {
    throw new ProviderError('serper', `credential rejected (${resp.status})`, resp.status, true);
  }
  if (resp.status === 429) {
    throw new ProviderError('serper', 'upstream quota exhausted (429)', 429, false, true);
  }
  if (!resp.ok) {
    let detail = '';
    try {
      const j = (await resp.json()) as { message?: unknown };
      if (typeof j.message === 'string') detail = `: ${j.message.slice(0, 120)}`;
    } catch {
      // non-JSON error body: status code alone is enough
    }
    throw new ProviderError('serper', `HTTP ${resp.status}${detail}`, resp.status, false, false, resp.status === 400);
  }

  let data: SerperResponse;
  try {
    data = (await resp.json()) as SerperResponse;
  } catch {
    throw new ProviderError('serper', 'malformed JSON from upstream');
  }
  return data.organic ?? [];
}

function toResponse(
  req: SearchRequest,
  slice: SerperOrganic[],
  firstIndex: number,
  hasMore: boolean,
): NormalizedResponse {
  return {
    provider: 'serper',
    results: slice.map((r) => ({
      title: r.title ?? '',
      link: r.link ?? '',
      snippet: r.snippet ?? '',
    })),
    totalResultsLowerBound: firstIndex + slice.length,
    hasMore,
  };
}

interface SerperOrganic {
  title?: string;
  link?: string;
  snippet?: string;
  position?: number;
}

interface SerperResponse {
  organic?: SerperOrganic[];
}

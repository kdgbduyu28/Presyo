// Fetching the price JSON, with a copy kept on the device for the small files.
// Pure (no RN imports) so it runs under node --test.

/** `missing`: the site has no such file, as opposed to being out of reach. */
export class LoadError extends Error {
  missing: boolean;
  constructor(message: string, missing = false) {
    super(message);
    this.missing = missing;
  }
}

type Reply = { ok: boolean; status: number; text: () => Promise<string> };

export type LoaderOptions = {
  fetch: (path: string) => Promise<Reply>;
  /** may this file be kept for offline use? */
  keep: (path: string, size: number) => boolean;
  read: (path: string) => Promise<string | null>;
  write: (path: string, body: string) => Promise<void>;
};

export function createLoader({ fetch, keep, read, write }: LoaderOptions) {
  const cache = new Map<string, Promise<unknown>>();

  async function download(path: string): Promise<unknown> {
    const r = await fetch(path);
    if (!r.ok) throw new LoadError(`${r.status} ${path}`, r.status === 404);
    const body = await r.text();
    // The host answers an unknown path with the app's own page (HTML, status 200).
    if (/^\s*</.test(body)) throw new LoadError(`404 ${path}`, true);
    const data: unknown = JSON.parse(body);
    // Only after it parsed: a broken reply must not replace the last good copy.
    if (keep(path, body.length)) write(path, body).catch(() => {});
    return data;
  }

  async function saved(path: string): Promise<{ data: unknown } | null> {
    if (!keep(path, 0)) return null;
    try {
      const raw = await read(path);
      return raw ? { data: JSON.parse(raw) } : null;
    } catch {
      return null;
    }
  }

  return function load<T>(path: string): Promise<T> {
    let p = cache.get(path);
    if (!p) {
      p = download(path).catch(async (e) => {
        const copy = await saved(path);
        if (copy) return copy.data;
        throw e;
      });
      p.catch(() => cache.delete(path)); // so the next call tries again
      cache.set(path, p);
    }
    return p as Promise<T>;
  };
}

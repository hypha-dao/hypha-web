/**
 * While Privy completes a returning sign-in on the lightweight page
 * (`oauth-return-route.ts`), the browser is told which files the page it goes
 * back to is made of, so it has them when it gets there.
 *
 * Why: the lightweight page shares little with the app, so going back was a
 * second cold start: the app's scripts and styles were only asked for after
 * the sign-in had completed, and on a slow connection the person waited
 * longer for a usable page than before the lightweight page existed.
 *
 * How: the page it goes back to is requested once, as a document, and read
 * as text. Every script and stylesheet of the build it names (`/_next/static`,
 * files whose name is a hash of their content and that are the same for
 * every visitor) becomes a `<link rel="preload">`. Nothing is run, parsed as
 * a page or shown, and nothing from that answer is kept: only addresses of
 * static files are taken from it. Going back is unchanged: the same address,
 * a fresh request, the app's own code deciding what happens next.
 *
 * If any of it fails, nothing is preloaded and going back works as before.
 *
 * No imports: plain browser code, testable with a fake `fetch` and document.
 */

/** Reading stops here: the files are named in the first part of a page. */
export const WARMUP_MAX_HTML_CHARS = 4_000_000;
/** More files than any page of the app has; a bound, not a target. */
export const WARMUP_MAX_ASSETS = 400;

/** Long enough for any file address; what is kept between two parts of the text. */
const CARRY_CHARS = 512;

/**
 * A script or stylesheet of the build: as a full path in a tag
 * (`/_next/static/chunks/a.js?dpl=...`) or as the page's data names the
 * scripts of its components (`static/chunks/a.js`).
 */
const ASSET_PATTERN =
  /(\/_next\/)?static\/(?:chunks|css)\/[A-Za-z0-9_\-.~%/@()[\]]+?\.(?:js|css)(\?dpl=[A-Za-z0-9_\-.]+)?(?![A-Za-z0-9_\-.~%/@])/g;

const DEPLOYMENT_PATTERN = /[?&]dpl=([A-Za-z0-9_\-.]+)/;

export type WarmupAsset = { href: string; as: 'script' | 'style' };

/** The address the browser will ask for: each character encoded once. */
function normalizePath(path: string): string | null {
  try {
    return encodeURI(decodeURI(path));
  } catch {
    return null;
  }
}

/**
 * Finds the build's scripts and stylesheets in a page's text, part by part.
 * `push` returns the files not returned before.
 */
export function createAssetCollector() {
  const seen = new Set<string>();
  let carry = '';
  let deployment: string | null = null;

  return {
    push(part: string): WarmupAsset[] {
      const text = carry + part;
      carry = text.slice(-CARRY_CHARS);
      if (deployment === null) {
        deployment = DEPLOYMENT_PATTERN.exec(text)?.[1] ?? null;
      }
      const found: WarmupAsset[] = [];
      for (const match of text.matchAll(ASSET_PATTERN)) {
        const [whole, prefix, query] = match;
        const bare = query ? whole.slice(0, -query.length) : whole;
        const path = normalizePath(prefix ? bare : `/_next/${bare}`);
        if (!path || path.includes('..')) continue;
        if (seen.has(path)) continue;
        if (seen.size >= WARMUP_MAX_ASSETS) break;
        seen.add(path);
        // The page's data names a file without the deployment the tags carry.
        const suffix = query ?? (deployment ? `?dpl=${deployment}` : '');
        found.push({
          href: `${path}${suffix}`,
          as: path.endsWith('.css') ? 'style' : 'script',
        });
      }
      return found;
    },
  };
}

type WarmupDocument = Pick<Document, 'createElement'> & {
  head: Pick<HTMLHeadElement, 'appendChild'>;
};

export type WarmupOptions = {
  fetch?: typeof fetch;
  document?: WarmupDocument;
};

/**
 * Starts preloading what `path` (a path on this site) is made of. Returns a
 * function that stops reading. Never throws and never rejects.
 */
export function warmReturnDestination(
  path: string,
  options: WarmupOptions = {},
): () => void {
  let stopped = false;
  let controller: AbortController | null = null;
  try {
    const fetchImpl = options.fetch ?? globalThis.fetch;
    const doc = options.document ?? globalThis.document;
    if (typeof fetchImpl !== 'function' || !doc?.head) return () => undefined;
    if (!path.startsWith('/') || path.startsWith('//')) return () => undefined;
    controller =
      typeof AbortController === 'function' ? new AbortController() : null;

    const addLinks = (assets: WarmupAsset[]) => {
      for (const asset of assets) {
        const link = doc.createElement('link');
        link.rel = 'preload';
        link.as = asset.as;
        link.href = asset.href;
        // Behind everything the sign-in itself still asks for.
        link.setAttribute('fetchpriority', 'low');
        doc.head.appendChild(link);
      }
    };

    void (async () => {
      const response = await fetchImpl(
        path.split('#')[0] as string,
        {
          credentials: 'same-origin',
          headers: { Accept: 'text/html' },
          signal: controller?.signal,
          priority: 'low',
        } as RequestInit,
      );
      if (stopped || !response.ok) return;
      const type = response.headers.get('content-type') ?? '';
      if (!type.includes('text/html')) return;

      const collector = createAssetCollector();
      const reader = response.body?.getReader?.();
      if (!reader) {
        const text = await response.text();
        if (stopped) return;
        addLinks(collector.push(text.slice(0, WARMUP_MAX_HTML_CHARS)));
        return;
      }
      const decoder = new TextDecoder();
      let read = 0;
      while (!stopped && read < WARMUP_MAX_HTML_CHARS) {
        const { done, value } = await reader.read();
        if (done) break;
        const part = decoder.decode(value, { stream: true });
        read += part.length;
        addLinks(collector.push(part));
      }
      if (read >= WARMUP_MAX_HTML_CHARS) controller?.abort();
    })().catch(() => undefined);
  } catch {
    // Going back works without this.
  }
  return () => {
    stopped = true;
    try {
      controller?.abort();
    } catch {
      // Nothing to stop.
    }
  };
}

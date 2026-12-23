/**
 * Worker entries are bundled into the application and started from blob URLs.
 *
 * The MCP App page forbids network requests (its content policy allows blob
 * workers only), so a separate worker file could not be fetched at runtime.
 * The build bundles every worker entry and hands the source to this bridge,
 * which turns it into a blob URL when the studio asks for a worker.
 */
const sources = new Map<string, string>();
const urls = new Map<string, string>();

/** Called by the generated worker module that the build inlines. */
export function registerWorkerSource(name: string, source: string) {
  sources.set(name, source);
}

/** A stable blob URL for one bundled worker entry. */
export function workerUrl(name: string): string {
  const cached = urls.get(name);
  if (cached) return cached;
  const source = sources.get(name);
  if (!source) throw new Error(`Worker "${name}" is not available.`);
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  urls.set(name, url);
  return url;
}

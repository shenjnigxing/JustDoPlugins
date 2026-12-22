const EXTERNAL_ORIGIN = String.raw`https?:\\/\\/(?!(?:127\\.0\\.0\\.1|localhost)(?::|\\/))`;
const EXTERNAL_HTML_ASSET = new RegExp(
  String.raw`<(?:script|link)[^>]+(?:src|href)=["']${EXTERNAL_ORIGIN}`,
  'i',
);
const EXTERNAL_CSS_ASSET = new RegExp(
  String.raw`(?:@import\\s+(?:url\\()?\\s*|url\\(\\s*)["']?${EXTERNAL_ORIGIN}`,
  'i',
);

/** A plugin namespace makes an esbuild input virtual instead of a real file. */
export const isVirtualModule = file => {
  const head = file.replaceAll('\\\\', '/').split('/')[0];
  return head.includes(':') && !/^[A-Za-z]:$/.test(head);
};

/** Validate only browser-loaded CSS and static HTML, never bundled JavaScript. */
export function assertNoExternalBrowserAssets(css, template) {
  const shell = `<!doctype html><html><head><style>${css}</style></head><body>${template}</body></html>`;
  if (EXTERNAL_HTML_ASSET.test(shell) || EXTERNAL_CSS_ASSET.test(css))
    throw new Error('External browser asset detected.');
};

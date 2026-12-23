// The vendored studio was built with Vite, which understands two import
// suffixes plain TypeScript does not know: `?url` (an asset the build inlines
// as a data URL) and `?raw` (a file read as text). The plugin build resolves
// both, so the imports type-check here as well.
//
// This file is a global script: it has no import or export, which makes the
// module declarations below visible to the whole program.
declare module '*?url' {
  const url: string;
  export default url;
}

declare module '*?raw' {
  const content: string;
  export default content;
}

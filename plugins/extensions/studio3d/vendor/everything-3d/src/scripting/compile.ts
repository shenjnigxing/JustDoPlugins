/**
 * Compiling source text into a function without `eval`.
 *
 * The plugin page runs under a content policy that allows inline scripts but
 * refuses `unsafe-eval`, so `new Function` and `eval` are rejected by the
 * browser. A classic inline script is allowed and runs synchronously when it
 * is inserted into the document, so the source is compiled that way: the
 * script assigns the finished function to a temporary global, which is read
 * back here.
 *
 * The compiled function keeps the semantics of `new Function`: the names
 * become its parameters and the body runs in the global scope, so a
 * `//# sourceURL` pragma still names it in stack traces.
 */
let counter = 0;

/** Parameter names have to be plain identifiers; anything else is dropped. */
function parameterNames(names: string[]): string[] {
  return names.filter(name => /^[A-Za-z_$][\w$]*$/.test(name) && name !== 'eval' && name !== 'arguments');
}

/**
 * Compile source text into a function of the given parameters.
 *
 * Throws a SyntaxError when the source does not compile; the message is the
 * one the browser reports for the source.
 */
export function compileFunction<A extends unknown[] = unknown[], R = unknown>(
  names: string[],
  body: string,
): (...args: A) => R {
  const key = `__p3d_compiled_${++counter}`;
  const signature = parameterNames(names).join(',');
  let failure = '';
  // A script that does not parse is reported as an error event on the window
  // while it is inserted; it is captured here so the message can be used.
  const onError = (event: ErrorEvent) => {
    if (!failure) failure = event.message || 'SyntaxError';
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const script = document.createElement('script');
  script.textContent = `globalThis[${JSON.stringify(key)}] = (function (${signature}) {\n${body}\n});`;
  window.addEventListener('error', onError, true);
  try {
    document.head.append(script);
  } catch (error) {
    if (!failure) failure = error instanceof Error ? error.message : String(error);
  } finally {
    script.remove();
    window.removeEventListener('error', onError, true);
  }
  const compiled = (globalThis as unknown as Record<string, unknown>)[key];
  delete (globalThis as unknown as Record<string, unknown>)[key];
  if (typeof compiled !== 'function')
    throw new SyntaxError(
      failure
        .replace(/^Uncaught\s+/, '')
        .replace(/^Failed to execute 'append' on 'Element':\s*/, ''),
    );
  return compiled as (...args: A) => R;
}

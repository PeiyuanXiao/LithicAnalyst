/**
 * The app's entries in the browser's storage (localStorage) begin with its name, `lithicanalyst:`. On the web the development version is
 * at the release's address, in the folder `dev/` (scripts/webApp.ts), and a browser has one storage for both: there they begin with
 * `lithicanalyst-dev:`, so that neither version reads or clears what the other has written. A file opened from the disk goes by the
 * usual name wherever it lies. The script in index.html that sets the appearance before the first frame has the same rule.
 */
export function storagePrefix(at: Pick<Location, 'protocol' | 'pathname'> | undefined): string {
  return at && at.protocol !== 'file:' && /\/dev\/[^/]*$/.test(at.pathname) ? 'lithicanalyst-dev:' : 'lithicanalyst:';
}

/** This page's (in Node, where there is no page, the usual one). */
export const STORAGE = storagePrefix(globalThis.location);

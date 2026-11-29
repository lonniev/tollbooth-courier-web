/**
 * Trusted Types for the one script URL this page loads by hand: the passkey
 * key holder's Worker. The CSP requires Trusted Types for scripts and allows
 * only the `courier-worker` policy, which accepts a same-origin built asset
 * and nothing else.
 */

export const WORKER_POLICY = "courier-worker";

export function isWorkerAsset(url: string, origin: string): boolean {
  let u: URL;
  try { u = new URL(url, origin); } catch { return false; }
  return u.origin === origin && /^\/assets\/[\w.-]+\.js$/.test(u.pathname) && !u.search && !u.hash;
}

interface TrustedTypesLike {
  createPolicy(name: string, rules: { createScriptURL(input: string): string }): { createScriptURL(input: string): unknown };
}

let policy: { createScriptURL(input: string): unknown } | undefined;

/** The Worker URL as the browser's Trusted Types demand, or the plain URL where there are none. */
export function trustedWorkerUrl(url: string, origin: string = location.origin): string {
  const tt = (globalThis as { trustedTypes?: TrustedTypesLike }).trustedTypes;
  if (!tt) {
    if (!isWorkerAsset(url, origin)) throw new TypeError("Not the key holder's script.");
    return url;
  }
  policy ??= tt.createPolicy(WORKER_POLICY, {
    createScriptURL(input) {
      if (!isWorkerAsset(input, origin)) throw new TypeError("Not the key holder's script.");
      return input;
    },
  });
  return policy.createScriptURL(url) as string;
}

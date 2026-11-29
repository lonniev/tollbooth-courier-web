/**
 * Passkey enrolment without leftovers (review finding L2).
 *
 * Before: ask the browser whether it can do WebAuthn PRF at all, so a patron
 * whose browser cannot is sent to an extension or a bunker before a passkey
 * is made. After: if enrolment fails once the passkey exists (PRF turned out
 * unavailable, or anything later), tell the browser's passkey manager that
 * credential is unknown, so it is not offered again.
 */

import { PasskeySigner, PrfUnsupportedError, type Credentials, type PasskeyOptions } from "@tollbooth-dpyc/web";

export type PrfSupport = "yes" | "no" | "unknown";

interface PkcStatics {
  getClientCapabilities?: () => Promise<Record<string, boolean | undefined>>;
  signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void>;
}

const pkc = () => (globalThis as { PublicKeyCredential?: PkcStatics }).PublicKeyCredential;

export async function prfSupport(statics: PkcStatics | undefined = pkc()): Promise<PrfSupport> {
  if (!statics) return "no";
  const caps = await statics.getClientCapabilities?.().catch(() => undefined);
  const prf = caps?.["extension:prf"];
  return prf === true ? "yes" : prf === false ? "no" : "unknown";
}

function base64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** `credentials`, remembering the id of every passkey it creates. */
export function recording(credentials: Credentials): Credentials & { created: string[] } {
  const created: string[] = [];
  return {
    created,
    get: (o) => credentials.get(o),
    async create(o) {
      const cred = await credentials.create(o);
      if (cred) created.push(base64Url(new Uint8Array((cred as PublicKeyCredential).rawId)));
      return cred;
    },
  };
}

export type EnrollOptions = PasskeyOptions & { nsec?: string; rpId: string; credentials: Credentials };

/** `PasskeySigner.enroll`, retracting the passkey it made when enrolment then fails. */
export async function enrollPasskey(opts: EnrollOptions, statics: PkcStatics | undefined = pkc()) {
  const credentials = recording(opts.credentials);
  try {
    return await PasskeySigner.enroll({ ...opts, credentials });
  } catch (e) {
    for (const credentialId of credentials.created) {
      await statics?.signalUnknownCredential?.({ rpId: opts.rpId, credentialId }).catch(() => undefined);
    }
    throw e;
  }
}

export { PrfUnsupportedError };

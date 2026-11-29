/**
 * The DPYC community registry: who is a member, in what role, and whether
 * active. The same file and the same fail-closed reading as tollbooth-dpyc's
 * `DPYCRegistry`: a fetch, parse or shape error is an error, never a pass.
 *
 * The courier page asks it one question (review finding M1): is the key that
 * signed this request's attestation an active DPYC member, and what is its
 * registered name? A link's `op` can be written by anyone; the registry
 * cannot.
 */

import { nip19 } from "nostr-tools";

export const REGISTRY_URL =
  "https://raw.githubusercontent.com/lonniev/dpyc-community/main/members/read-only-lookup-cache.json";

export interface Member {
  npub: string;
  role: string;
  status: string;
  displayName: string;
}

export class RegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RegistryError";
  }
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** The member list from the registry JSON: a bare list, or `{ members: [...] }`. */
export function parseRegistry(data: unknown): Member[] {
  const list = isObj(data) ? data.members : data;
  if (!Array.isArray(list)) throw new RegistryError("The DPYC registry is not a member list.");
  return list.filter(isObj).filter((m) => typeof m.npub === "string").map((m) => ({
    npub: m.npub as string,
    role: typeof m.role === "string" ? m.role : "member",
    status: typeof m.status === "string" ? m.status : "unknown",
    displayName: typeof m.display_name === "string" && m.display_name.trim() ? m.display_name.trim() : (m.npub as string),
  }));
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export async function fetchRegistry(fetcher: Fetcher = (u, i) => fetch(u, i)): Promise<Member[]> {
  let res: Response;
  try {
    res = await fetcher(REGISTRY_URL, { credentials: "omit", cache: "no-cache", referrerPolicy: "no-referrer" });
  } catch {
    throw new RegistryError("The DPYC registry could not be reached.");
  }
  if (!res.ok) throw new RegistryError(`The DPYC registry answered ${res.status}.`);
  let data: unknown;
  try { data = await res.json(); } catch { throw new RegistryError("The DPYC registry is not JSON."); }
  return parseRegistry(data);
}

/** The member a hex pubkey belongs to, active or not; undefined when it is not in the registry. */
export function memberFor(members: readonly Member[], pubkeyHex: string): Member | undefined {
  const npub = nip19.npubEncode(pubkeyHex);
  return members.find((m) => m.npub === npub);
}

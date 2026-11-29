/** One registry read per visit; a failed read is forgotten so "Try again" reads afresh. */

import { fetchRegistry, type Member } from "./registry.ts";

let pending: Promise<Member[]> | undefined;

export function registry(): Promise<Member[]> {
  pending ??= fetchRegistry().catch((e) => { pending = undefined; throw e; });
  return pending;
}

/** The page's one key-holder Worker, started on first use and kept for the visit. */

import type { KeyChannel } from "@tollbooth-dpyc/web";
import workerUrl from "@tollbooth-dpyc/web/passkey-worker?worker&url";
import { guardedChannel } from "./keyChannel.ts";
import { trustedWorkerUrl } from "./workerUrl.ts";

let channel: KeyChannel | undefined;

export function keyHolder(): KeyChannel {
  // The dev server serves the Worker from a module path, and sends no CSP.
  const url = import.meta.env.DEV ? workerUrl : trustedWorkerUrl(workerUrl);
  return (channel ??= guardedChannel(new Worker(url, { type: "module", name: "courier-key-holder" })));
}

/**
 * The channel to the passkey key holder, made to fail instead of hang
 * (review finding L3). The SDK's `workerChannel` listens only for answers: a
 * Worker that never loads (a CSP or network failure) or that crashes leaves
 * every call pending for ever. This one rejects every waiting call, and every
 * later one, once the Worker reports `error` or `messageerror`, and stops it.
 */

import { workerChannel, type HolderRequest, type HolderResponse, type KeyChannel } from "@tollbooth-dpyc/web";

export class KeyHolderStoppedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KeyHolderStoppedError";
  }
}

/** The part of a Worker this needs. */
export type WorkerLike = Pick<Worker, "addEventListener" | "postMessage" | "terminate">;

export function guardedChannel(worker: WorkerLike): KeyChannel {
  const inner = workerChannel(worker as Worker);
  let stopped: KeyHolderStoppedError | null = null;
  const waiting = new Set<(e: Error) => void>();
  const stop = (why: string) => {
    if (stopped) return;
    stopped = new KeyHolderStoppedError(`The key holder stopped (${why}). Reload the page to try again.`);
    for (const reject of waiting) reject(stopped);
    waiting.clear();
    worker.terminate();
  };
  worker.addEventListener("error", (e) => stop((e as ErrorEvent).message || "it did not load"));
  worker.addEventListener("messageerror", () => stop("it sent an unreadable answer"));
  return {
    call(req: HolderRequest, transfer?: Transferable[]): Promise<HolderResponse> {
      if (stopped) return Promise.reject(stopped);
      return new Promise((resolve, reject) => {
        waiting.add(reject);
        inner.call(req, transfer).then(
          (res) => { waiting.delete(reject); resolve(res); },
          (err) => { waiting.delete(reject); reject(err); },
        );
      });
    },
  };
}

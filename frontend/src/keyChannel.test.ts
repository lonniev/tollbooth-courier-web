// The guarded channel over the SDK's real key holder, in a stand-in Worker that can fail the ways a real one does.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createKeyHolder, type HolderRequest } from "@tollbooth-dpyc/web";
import { guardedChannel, KeyHolderStoppedError, type WorkerLike } from "./keyChannel.ts";

/** A Worker stand-in running the SDK's key holder, as worker.ts does; `silent` drops requests unanswered. */
function fakeWorker(opts: { silent?: boolean } = {}) {
  const target = new EventTarget();
  const holder = createKeyHolder();
  let terminated = false;
  const worker: WorkerLike & { fail(type: "error" | "messageerror", message?: string): void; terminated(): boolean } = {
    addEventListener: target.addEventListener.bind(target) as WorkerLike["addEventListener"],
    postMessage(data: { id: number; req: HolderRequest }) {
      if (opts.silent || terminated) return;
      void holder.handle(data.req).then((res) => target.dispatchEvent(new MessageEvent("message", { data: { id: data.id, res } })));
    },
    terminate() { terminated = true; },
    fail(type: "error" | "messageerror", message?: string) {
      const e = type === "error" ? Object.assign(new Event("error"), { message }) : new Event("messageerror");
      target.dispatchEvent(e);
    },
    terminated: () => terminated,
  } as never;
  return worker;
}

describe("the guarded key-holder channel", () => {
  it("passes requests and answers through to the holder", async () => {
    const channel = guardedChannel(fakeWorker());
    assert.deepEqual(await channel.call({ op: "status" }), { ok: true, unlocked: false });
    const staged = await channel.call({ op: "stage" });
    assert.equal(staged.ok, true);
  });

  it("a Worker that fails to load rejects the call waiting on it, every later call, and is stopped", async () => {
    const worker = fakeWorker({ silent: true });
    const channel = guardedChannel(worker);
    const waiting = channel.call({ op: "status" });
    worker.fail("error", "Refused to load the script");
    await assert.rejects(waiting, (e: unknown) => e instanceof KeyHolderStoppedError && /Refused to load the script/.test(e.message));
    await assert.rejects(channel.call({ op: "status" }), KeyHolderStoppedError);
    assert.equal(worker.terminated(), true);
  });

  it("an unreadable answer stops it too", async () => {
    const worker = fakeWorker({ silent: true });
    const channel = guardedChannel(worker);
    const waiting = channel.call({ op: "lock" });
    worker.fail("messageerror");
    await assert.rejects(waiting, /unreadable answer/);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isWorkerAsset, trustedWorkerUrl } from "./workerUrl.ts";

const origin = "https://courier.tollbooth-dpyc.com";

describe("the key holder's Worker URL", () => {
  it("is a built same-origin asset, and nothing else", () => {
    assert.equal(isWorkerAsset("/assets/worker-CIuKvRBw.js", origin), true);
    assert.equal(isWorkerAsset(`${origin}/assets/worker-CIuKvRBw.js`, origin), true);
    for (const bad of [
      "https://evil.example/assets/worker.js", "/assets/worker.js?x=1", "/assets/worker.js#a", "/worker.js",
      "/assets/../evil.js", "data:text/javascript,1", "blob:https://courier.tollbooth-dpyc.com/1", "javascript:1",
    ]) assert.equal(isWorkerAsset(bad, origin), false, bad);
  });

  it("goes through the courier-worker Trusted Types policy, which refuses anything else", () => {
    const made: string[] = [];
    (globalThis as { trustedTypes?: unknown }).trustedTypes = {
      createPolicy(name: string, rules: { createScriptURL(i: string): string }) {
        made.push(name);
        return { createScriptURL: (i: string) => ({ trusted: rules.createScriptURL(i) }) };
      },
    };
    try {
      assert.deepEqual(trustedWorkerUrl("/assets/worker-a.js", origin), { trusted: "/assets/worker-a.js" });
      assert.throws(() => trustedWorkerUrl("https://evil.example/w.js", origin), /Not the key holder's script/);
      trustedWorkerUrl("/assets/worker-b.js", origin);
      assert.deepEqual(made, ["courier-worker"], "one policy, made once");
    } finally {
      delete (globalThis as { trustedTypes?: unknown }).trustedTypes;
    }
  });
});

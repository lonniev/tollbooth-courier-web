// L2: the passkey made for an enrolment that then fails is reported to the browser as unknown.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inThreadChannel, memoryVault, PrfUnsupportedError, type Credentials } from "@tollbooth-dpyc/web";
import { enrollPasskey, prfSupport } from "./passkeySetup.ts";

const RAW_ID = new Uint8Array([0xfb, 0xff, 0x01, 0x02, 0x03]);
const RAW_ID_B64URL = "-_8BAgM";

/** An authenticator that makes a passkey but has no PRF at create or get. */
function noPrfAuthenticator(): Credentials & { made: number; got: number } {
  const authenticator = {
    made: 0,
    got: 0,
    async create() {
      authenticator.made++;
      return { rawId: RAW_ID.buffer, getClientExtensionResults: () => ({ prf: { enabled: false } }) } as unknown as Credential;
    },
    async get() {
      authenticator.got++;
      return { rawId: RAW_ID.buffer, getClientExtensionResults: () => ({}) } as unknown as Credential;
    },
  };
  return authenticator;
}

describe("passkey enrolment", () => {
  it("with no PRF: fails with PrfUnsupportedError, stores nothing, and retracts the passkey it made", async () => {
    const signalled: unknown[] = [];
    const vault = memoryVault();
    const credentials = noPrfAuthenticator();
    await assert.rejects(
      enrollPasskey({ channel: inThreadChannel(), vault, rpId: "tollbooth-dpyc.com", credentials },
        { signalUnknownCredential: async (o) => { signalled.push(o); } }),
      PrfUnsupportedError,
    );
    assert.equal(credentials.made, 1);
    assert.equal(credentials.got, 1);
    assert.deepEqual(signalled, [{ rpId: "tollbooth-dpyc.com", credentialId: RAW_ID_B64URL }]);
    assert.deepEqual(await vault.list(), []);
  });

  it("a failure before any passkey exists retracts nothing", async () => {
    const signalled: unknown[] = [];
    const credentials: Credentials = { create: async () => { throw new DOMException("The user cancelled.", "NotAllowedError"); }, get: async () => null };
    await assert.rejects(
      enrollPasskey({ channel: inThreadChannel(), vault: memoryVault(), rpId: "tollbooth-dpyc.com", credentials },
        { signalUnknownCredential: async (o) => { signalled.push(o); } }),
      /cancelled/,
    );
    assert.deepEqual(signalled, []);
  });

  it("asks the browser for PRF support up front, and says unknown when it cannot tell", async () => {
    assert.equal(await prfSupport({ getClientCapabilities: async () => ({ "extension:prf": true }) }), "yes");
    assert.equal(await prfSupport({ getClientCapabilities: async () => ({ "extension:prf": false }) }), "no");
    assert.equal(await prfSupport({ getClientCapabilities: async () => ({}) }), "unknown");
    assert.equal(await prfSupport({}), "unknown");
    assert.equal(await prfSupport({ getClientCapabilities: async () => { throw new Error("x"); } }), "unknown");
    assert.equal(await prfSupport(undefined), "no");
  });
});

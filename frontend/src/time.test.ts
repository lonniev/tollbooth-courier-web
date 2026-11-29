import assert from "node:assert/strict";
import { it } from "node:test";
import { untilText } from "./time.ts";

it("says how far an expiry is, either way", () => {
  assert.equal(untilText(1000 + 600, 1000), "in 10 minutes");
  assert.equal(untilText(1000 + 30, 1000), "in 1 minute");
  assert.equal(untilText(1000 - 120, 1000), "2 minutes ago");
  assert.equal(untilText(1000 + 3 * 3600, 1000), "in 3 hours");
  assert.equal(untilText(1000 + 47 * 3600, 1000), "in 47 hours");
  assert.equal(untilText(1000 + 5 * 86400, 1000), "in 5 days");
});

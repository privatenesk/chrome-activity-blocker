process.env.TZ = "Europe/Berlin";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../stats.js");

test("lastNDays liefert auch bei Zeitumstellung jeden Kalendertag einmal", () => {
  assert.deepEqual(BlockerStats.lastNDays(4, new Date(2026, 2, 31, 12).getTime()),
    ["2026-03-28", "2026-03-29", "2026-03-30", "2026-03-31"]);
  assert.deepEqual(BlockerStats.lastNDays(4, new Date(2026, 9, 27, 0, 30).getTime()),
    ["2026-10-24", "2026-10-25", "2026-10-26", "2026-10-27"]);
});

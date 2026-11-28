import { test } from "node:test";
import assert from "node:assert/strict";
import { baseName, formatSize, formatTime, parseDuration, planParts } from "../src/plan.js";

test("parties égales : 150 s en 60 s max → 3 × 50 s", () => {
  const p = planParts(150, 60, true);
  assert.equal(p.length, 3);
  assert.deepEqual(p.map((x) => x.duration), [50, 50, 50]);
  assert.deepEqual(p.map((x) => x.start), [0, 50, 100]);
});

test("parties pleines : 150 s → 60 + 60 + 30", () => {
  assert.deepEqual(planParts(150, 60, false).map((x) => x.duration), [60, 60, 30]);
});

test("aucune partie ne dépasse la limite", () => {
  for (const d of [1, 59.9, 60, 60.2, 61, 119, 125.37, 3600]) {
    for (const equal of [true, false]) {
      const p = planParts(d, 60, equal);
      assert.ok(p.every((x) => x.duration <= 60.001), `${d} ${equal}`);
      const total = p.reduce((s, x) => s + x.duration, 0);
      assert.ok(Math.abs(total - d) < 0.01, `total ${d}`);
    }
  }
});

test("un reste minuscule est équilibré", () => {
  assert.deepEqual(planParts(60, 60, false).map((x) => x.duration), [60]);
  assert.deepEqual(planParts(120.3, 60, false).map((x) => x.duration), [60, 59.3, 1]);
  assert.deepEqual(planParts(60.2, 60, true).map((x) => x.duration), [30.1, 30.1]);
});

test("lecture de la durée ffmpeg", () => {
  assert.equal(parseDuration("  Duration: 00:02:30.04, start: 0.000000"), 150.04);
  assert.equal(parseDuration("rien"), null);
});

test("formats", () => {
  assert.equal(formatTime(75.4), "1:15");
  assert.equal(formatSize(1572864), "1,5 Mo");
  assert.equal(baseName("Vacances été 2026.MOV"), "Vacances_ete_2026");
  assert.equal(baseName("***.mp4"), "video");
});

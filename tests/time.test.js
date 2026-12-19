import { test } from "node:test";
import assert from "node:assert/strict";
import { workedMs, breakMs, sumWorked, hhmm, decHours, isOnBreak } from "../src/lib/time.js";
import { buildCSV } from "../src/lib/export.js";

const H = 3600e3, M = 60e3;
const base = new Date("2026-03-02T09:00:00").getTime();
const at = (ms) => new Date(base + ms).toISOString();

test("jornada tancada amb una pausa", () => {
  const e = { clock_in: at(0), clock_out: at(8.5 * H), breaks: [{ start: at(4 * H), end: at(4 * H + 45 * M) }] };
  assert.equal(breakMs(e), 45 * M);
  assert.equal(workedMs(e), 7 * H + 45 * M);
  assert.equal(hhmm(workedMs(e)), "7:45");
  assert.equal(decHours(workedMs(e)), "7,75");
});

test("jornada oberta compta fins ara i la pausa oberta descompta", () => {
  const e = { clock_in: at(0), clock_out: null, breaks: [{ start: at(2 * H), end: null }] };
  const now = base + 3 * H;
  assert.equal(workedMs(e, now), 2 * H);
  assert.equal(breakMs(e, now), 1 * H);
  assert.ok(isOnBreak(e));
});

test("diverses entrades se sumen", () => {
  const a = { clock_in: at(0), clock_out: at(4 * H), breaks: [] };
  const b = { clock_in: at(5 * H), clock_out: at(8 * H), breaks: [] };
  assert.equal(sumWorked([a, b]), 7 * H);
});

test("CSV amb BOM, separador ; i camps escapats", () => {
  const emps = [{ id: "1", name: "Laia Puig" }];
  const csv = buildCSV([{ employee_id: "1", clock_in: at(0), clock_out: at(H), breaks: [], note: 'Reunió; "externa"', source: "admin" }], emps);
  assert.ok(csv.startsWith("\uFEFF"));
  const line = csv.split("\r\n")[1];
  assert.match(line, /^Laia Puig;/);
  assert.match(line, /"Reunió; ""externa"""/);
  assert.match(line, /;1:00;1,00;/);
  assert.match(line, /Administració$/);
});

"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../model.js");

const at = (c, name) => c.vms.find((v) => v.name === name).host;
const kinds = (events) => events.map((e) => e.kind);

test("a failed host's VMs restart elsewhere when there is room", () => {
  const c = C.SCENARIOS.roomy();
  const events = C.fail(c, 1);
  assert.deepEqual(kinds(events), ["failed", "restarted", "restarted"]);
  assert.ok(at(c, "db") > 1 && at(c, "web-1") > 1);
});

test("high priority restarts first and low priority is left behind", () => {
  const c = C.cluster([10, 10], 0, [["low", 8, "low", 1], ["high", 2, "high", 1], ["other", 2, "normal", 2]]);
  const events = C.fail(c, 1);
  assert.equal(events[1].vm, "high");
  assert.equal(at(c, "high"), 2);
  assert.equal(at(c, "low"), null);
});

test("admission control refuses a power-on that would eat the reserve", () => {
  const c = C.cluster([10, 10], 50, [["a", 8, "normal", 1], ["b", 4, "normal", null]]);
  assert.deepEqual(kinds(C.powerOn(c, 2)), ["refused"]);
  c.reserve = 40;
  assert.deepEqual(kinds(C.powerOn(c, 2)), ["started"]);
});

test("failover may use the reserve", () => {
  const c = C.cluster([10, 10], 50, [["a", 5, "normal", 1], ["b", 5, "normal", 2]]);
  assert.deepEqual(kinds(C.fail(c, 1)), ["failed", "restarted"]);
  assert.equal(C.used(c, 2), 10);
});

test("maintenance moves everything or nothing", () => {
  const c = C.SCENARIOS.packed();
  const before = JSON.stringify(c);
  assert.deepEqual(kinds(C.maintenance(c, 1)), ["blocked"]);
  assert.equal(JSON.stringify(c), before);
  const roomy = C.SCENARIOS.roomy();
  assert.equal(kinds(C.maintenance(roomy, 1)).at(-1), "maintenance");
  assert.equal(C.used(roomy, 1), 0);
});

test("a returning host picks up stranded VMs", () => {
  const c = C.SCENARIOS.packed();
  C.fail(c, 1);
  assert.ok(c.vms.some((v) => v.failed));
  C.bringBack(c, 1);
  assert.ok(c.vms.every((v) => v.host));
});

test("balancing narrows the gap and stops", () => {
  const c = C.SCENARIOS.uneven();
  const gap = () => Math.max(...c.hosts.map((h) => C.load(c, h))) - Math.min(...c.hosts.map((h) => C.load(c, h)));
  const before = gap();
  C.balance(c);
  assert.ok(gap() < before);
  assert.deepEqual(kinds(C.balance(c)), ["balanced"]);
});

test("the scenarios tell the story they promise", () => {
  const roomy = C.SCENARIOS.roomy(), packed = C.SCENARIOS.packed();
  assert.ok([1, 2, 3].every((h) => C.survives(roomy, h)));
  assert.ok([1, 2, 3].every((h) => !C.survives(packed, h)));
});

test("no host is ever filled past its memory", () => {
  for (const make of Object.values(C.SCENARIOS))
    for (const [a, b] of [[1, 2], [2, 3], [3, 1]]) {
      const c = make();
      for (const step of [() => C.fail(c, a), () => C.balance(c), () => C.fail(c, b), () => C.bringBack(c, a), () => C.balance(c)]) {
        step();
        for (const h of c.hosts) assert.ok(C.free(c, h) >= 0);
      }
    }
});

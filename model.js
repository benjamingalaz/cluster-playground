/* The rules of the cluster, with no page attached. Works in a browser and in Node.
   Every action returns a list of events: { kind, vm?, from?, to?, ... }. */
"use strict";

const PRIORITY = { high: 0, normal: 1, low: 2 };

const clone = (x) => JSON.parse(JSON.stringify(x));
const vmsOn = (c, id) => c.vms.filter((v) => v.host === id);
const used = (c, id) => vmsOn(c, id).reduce((sum, v) => sum + v.mem, 0);
const free = (c, h) => h.mem - used(c, h.id);
const load = (c, h) => used(c, h.id) / h.mem;
const online = (c) => c.hosts.filter((h) => h.on);

/** The running host with the most room for this VM, or undefined. */
function pickHost(c, vm, except) {
  return online(c)
    .filter((h) => h.id !== except && free(c, h) >= vm.mem)
    .sort((a, b) => free(c, b) - free(c, a) || a.id - b.id)[0];
}

/** Memory that new VMs may use, after setting the failover reserve aside. */
function capacity(c) {
  const total = online(c).reduce((sum, h) => sum + h.mem, 0);
  return { total, usable: total * (1 - c.reserve / 100), used: online(c).reduce((sum, h) => sum + used(c, h.id), 0) };
}

/** Admission control guards power-ons: it protects the reserve. */
function powerOn(c, id) {
  const vm = c.vms.find((v) => v.id === id);
  if (vm.host) return [];
  const cap = capacity(c);
  if (cap.used + vm.mem > cap.usable + 1e-9) return [{ kind: "refused", vm: vm.name }];
  const h = pickHost(c, vm);
  if (!h) return [{ kind: "noroom", vm: vm.name }];
  vm.host = h.id;
  return [{ kind: "started", vm: vm.name, to: h.id }];
}

/** Restarts VMs that went down with a host. The reserve exists for this, so it may be used. */
function restart(c) {
  const events = [];
  const waiting = c.vms.filter((v) => !v.host && v.failed)
    .sort((a, b) => PRIORITY[a.priority] - PRIORITY[b.priority] || b.mem - a.mem || a.id - b.id);
  for (const vm of waiting) {
    const h = pickHost(c, vm);
    if (h) {
      vm.host = h.id;
      vm.failed = false;
      events.push({ kind: "restarted", vm: vm.name, to: h.id });
    } else {
      events.push({ kind: "stranded", vm: vm.name });
    }
  }
  return events;
}

/** A host dies without warning. Its VMs stop, then restart elsewhere if they fit. */
function fail(c, hostId) {
  const h = c.hosts.find((x) => x.id === hostId);
  if (!h.on) return [];
  h.on = false;
  const lost = vmsOn(c, hostId);
  for (const vm of lost) {
    vm.host = null;
    vm.failed = true;
  }
  return [{ kind: "failed", from: hostId, count: lost.length }, ...restart(c)];
}

/** Planned work: VMs move while running. All of them fit elsewhere, or nothing happens. */
function maintenance(c, hostId) {
  const h = c.hosts.find((x) => x.id === hostId);
  if (!h.on) return [];
  const plan = clone(c);
  const events = [];
  for (const vm of vmsOn(plan, hostId).sort((a, b) => b.mem - a.mem || a.id - b.id)) {
    const to = pickHost(plan, vm, hostId);
    if (!to) return [{ kind: "blocked", from: hostId, vm: vm.name }];
    vm.host = to.id;
    events.push({ kind: "moved", vm: vm.name, from: hostId, to: to.id });
  }
  c.vms = plan.vms;
  h.on = false;
  return [...events, { kind: "maintenance", from: hostId }];
}

function bringBack(c, hostId) {
  const h = c.hosts.find((x) => x.id === hostId);
  if (h.on) return [];
  h.on = true;
  return [{ kind: "back", to: hostId }, ...restart(c)];
}

/** Moves one VM at a time from the busiest host to the calmest, while it helps. */
function balance(c) {
  const events = [];
  for (let step = 0; step < 50; step++) {
    const hosts = online(c).sort((a, b) => load(c, b) - load(c, a) || a.id - b.id);
    if (hosts.length < 2) break;
    const [from, to] = [hosts[0], hosts[hosts.length - 1]];
    const gap = load(c, from) - load(c, to);
    let best = null;
    for (const vm of vmsOn(c, from.id)) {
      if (vm.mem > free(c, to)) continue;
      const after = Math.abs(load(c, from) - vm.mem / from.mem - load(c, to) - vm.mem / to.mem);
      if (after < gap - 1e-9 && (!best || after < best.after)) best = { vm, after };
    }
    if (!best) break;
    best.vm.host = to.id;
    events.push({ kind: "moved", vm: best.vm.name, from: from.id, to: to.id });
  }
  return events.length ? events : [{ kind: "balanced" }];
}

/** Would every running VM restart if this host died right now? */
function survives(c, hostId) {
  return !fail(clone(c), hostId).some((e) => e.kind === "stranded");
}

/** vms: [name, GB, priority, host id or null] */
function cluster(hostMem, reserve, vms) {
  return {
    reserve,
    hosts: hostMem.map((mem, i) => ({ id: i + 1, mem, on: true })),
    vms: vms.map(([name, mem, priority, host], i) => ({ id: i + 1, name, mem, priority, host, failed: false })),
  };
}

const SCENARIOS = {
  roomy: () => cluster([64, 64, 64], 34, [
    ["db", 24, "high", 1], ["web-1", 12, "normal", 1], ["web-2", 12, "normal", 2], ["mail", 16, "normal", 2],
    ["files", 16, "normal", 3], ["dns", 8, "high", 3], ["test", 12, "low", 3], ["ci", 16, "low", null], ["wiki", 8, "low", null],
  ]),
  packed: () => cluster([64, 64, 64], 0, [
    ["db", 32, "high", 1], ["web-1", 16, "normal", 1], ["ci", 12, "low", 1], ["web-2", 16, "normal", 2], ["mail", 24, "normal", 2],
    ["test", 16, "low", 2], ["files", 24, "normal", 3], ["dns", 8, "high", 3], ["wiki", 24, "low", 3],
  ]),
  uneven: () => cluster([64, 64, 64], 25, [
    ["db", 24, "high", 1], ["web-1", 12, "normal", 1], ["mail", 16, "normal", 1], ["ci", 8, "low", 1],
    ["web-2", 12, "normal", 2], ["dns", 8, "high", 3], ["files", 16, "normal", null],
  ]),
};

const api = { SCENARIOS, balance, bringBack, capacity, cluster, fail, free, load, maintenance, powerOn, survives, used };
if (typeof module !== "undefined") module.exports = api;
else globalThis.Cluster = api;

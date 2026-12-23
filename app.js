"use strict";
const $ = (id) => document.getElementById(id);
const C = Cluster;
let c = C.SCENARIOS.roomy();
let log = [];
let moved = new Set();

const TEXT = {
  failed: (e) => `Host ${e.from} died. ${e.count} ${e.count === 1 ? "machine" : "machines"} went down with it.`,
  restarted: (e) => `${e.vm} restarted on host ${e.to}, after a short outage.`,
  stranded: (e) => `${e.vm} fits nowhere. It stays down.`,
  moved: (e) => `${e.vm} moved from host ${e.from} to host ${e.to} without stopping.`,
  maintenance: (e) => `Host ${e.from} is empty and safe to work on.`,
  blocked: (e) => `Host ${e.from} cannot be emptied: no room for ${e.vm} elsewhere. Nothing was moved.`,
  back: (e) => `Host ${e.to} is back.`,
  started: (e) => `${e.vm} started on host ${e.to}.`,
  refused: (e) => `Admission control refused ${e.vm}: it would use memory reserved for failures.`,
  noroom: (e) => `${e.vm} fits on no single host, even though the cluster has free memory in total.`,
  balanced: () => "Already as even as single moves can make it.",
};
const BAD = ["failed", "stranded", "blocked", "refused", "noroom"];

const vmBlock = (v, style = "") => `<div class="vm ${v.priority}${moved.has(v.name) ? " moved" : ""}"${style}><span>${v.name}</span><span>${v.mem} GB</span></div>`;

function draw() {
  $("reserve").value = c.reserve;
  $("rv").textContent = `${c.reserve}%`;
  $("hosts").innerHTML = c.hosts.map((h) => `
    <article class="host${h.on ? "" : " off"}">
      <header><b>Host ${h.id}</b><span>${h.on ? `${C.used(c, h.id)} / ${h.mem} GB` : "offline"}</span></header>
      <div class="mem">${c.vms.filter((v) => v.host === h.id).map((v) => vmBlock(v, ` style="height:calc(${(v.mem / h.mem) * 100}% - 2px)"`)).join("")}</div>
      <div class="row">${h.on
        ? `<button data-do="fail" data-h="${h.id}" aria-label="Kill host ${h.id}">Kill</button><button class="quiet" data-do="maintenance" data-h="${h.id}" aria-label="Empty host ${h.id}">Empty</button>`
        : `<button data-do="bringBack" data-h="${h.id}" aria-label="Bring host ${h.id} back">Bring back</button>`}</div>
    </article>`).join("");
  const off = c.vms.filter((v) => !v.host);
  $("none").hidden = off.length > 0;
  $("down").innerHTML = off.map((v) => `<button class="vm ${v.priority}" data-on="${v.id}">Start ${v.name} (${v.mem} GB)</button>`).join("");
  $("log").innerHTML = log.map((e) => `<li class="${BAD.includes(e.kind) ? "bad" : ""}">${TEXT[e.kind](e)}</li>`).join("") || `<li>Nothing yet. Kill a host.</li>`;
  const hosts = c.hosts.filter((h) => h.on);
  const risky = hosts.filter((h) => !C.survives(c, h.id)).map((h) => h.id);
  $("verdict").textContent = !hosts.length ? "No hosts left. That is a bad day."
    : risky.length ? `Not safe: losing host ${risky.join(" or ")} would leave machines down.`
    : "Safe: any one host can die and everything restarts.";
}

function act(events, focus) {
  log = [...events, ...log].slice(0, 40);
  moved = new Set(events.filter((e) => e.to && e.vm).map((e) => e.vm));
  draw();
  if (focus) document.querySelector(focus)?.focus();
}

$("hosts").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) act(C[b.dataset.do](c, +b.dataset.h), `[data-h="${b.dataset.h}"]`);
};
$("down").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) act(C.powerOn(c, +b.dataset.on), "#down button, #balance");
};
$("balance").onclick = () => act(C.balance(c));
$("reserve").oninput = (e) => { c.reserve = +e.target.value; draw(); };
$("scenarios").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  for (const x of $("scenarios").children) x.classList.toggle("quiet", x !== b);
  c = C.SCENARIOS[b.dataset.s]();
  log = [];
  moved = new Set();
  draw();
};
draw();

// SJ-Controller Pro · SunjooAn
const { setTimeout: sleep } = require("node:timers/promises");
const assert = (v, msg) => {
  if (!v) throw Error(msg);
  return v;
};
const num = (x, min, max) => {
  const n = Number(x);
  assert(
    Number.isInteger(n) && n >= min && n <= max,
    "범위 " + min + "~" + max,
  );
  return n;
};
const types = [
  "camera",
  "atem",
  "scene",
  "visible",
  "transition",
  "mic",
  "live",
  "dsk",
  "media",
  "mute",

  "cancel",
  "wait",
];
function legacy(s) {
  const t = s.target || "1";
  return {
    type: "camera",
    target: /^[1-8]$/.test(t) ? "me" : t,
    mes: { [/^[1-8]$/.test(t) ? t : 1]: Number(s.camera || 2) },
    camera: Number(s.camera || 2),
  };
}
function commands(a) {
  if (["cut", "mix"].includes(a.target)) return [{ action: a.target }];
  if (a.target && a.target !== "me")
    return [
      { action: "select", group: a.target, camera: num(a.camera, 1, 16) },
    ];
  return Object.entries(a.mes || {}).map(([me, c]) => ({
    action: "select",
    me: num(me, 1, 8),
    camera: num(c, 1, 16),
  }));
}
function actions(s, p) {
  const list = s.steps || [legacy(s)];
  return list
    .filter(
      (x) =>
        x.enabled !== false &&
        x.type !== "mode" && x.type !== "audio" &&
        (!x.when ||
          (["obs", "atem", "both"].includes(x.when) && x.when === p.mode)),
    )
    .flatMap((x) => {
      if (
        p.obsEnabled === false &&
        !["atem", "wait", "cancel"].includes(x.type)
      )
        return [];
      assert(types.includes(x.type), "알 수 없는 액션");
      const a = x.mapId
        ? assert(
            p.maps?.find((m) => m.id === x.mapId),
            "매핑 없음",
          )
        : x;
      if (a.type === "audio") return [];
      return a.type === "camera" && a.link
        ? [
            { ...a, confirm: x.confirm },
            {
              ...a.link,
              type: "atem",
              confirm: x.confirm,
              delay: a.link.delay || 0,
            },
          ]
        : [{ ...a, confirm: x.confirm }];
    });
}
function compile(s, p) {
  const groups = [{ ms: 0, list: [] }];
  for (const a of actions(s, p)) {
    if (a.type === "wait") {
      groups.push({ ms: num(a.ms, 0, 86400000), list: [] });
      continue;
    }
    if (
      p.mode === "none" ||
      (p.mode === "obs" && a.type === "atem") ||
      (p.devices &&
        a.type === "atem" &&
        !p.devices.some((d) => d.id === (a.device || "1"))) ||
      (p.mode === "atem" && !["atem", "mode", "cancel"].includes(a.type))
    )
      continue;
    if (a.type === "camera") assert(commands(a).length, "ME 선택 필요");
    groups.at(-1).list.push(a);
  }
  return groups;
}
async function run(s, p, send, signal, wait = sleep) {
  const groups = compile(s, p);
  const errors = [];
  for (const g of groups) {
    signal.throwIfAborted();
    if (g.ms) await wait(g.ms, null, { signal });
    const results = await Promise.allSettled(
      g.list.map(async (a) => {
        if (a.delay) await wait(num(a.delay, 0, 86400000), null, { signal });
        signal.throwIfAborted();
        return send(a, signal);
      }),
    );
    for (const r of results)
      if (r.status === "rejected") errors.push(r.reason.message);
    signal.throwIfAborted();
    if (errors.length && s.failure === "stop") break;
  }
  if (errors.length) throw Error(errors.join(" / "));
}
class Runner {
  jobs = new Map();
  cancel(key) {
    for (const [k, v] of this.jobs)
      if (!key || k === key) {
        v.ctrl.abort();
        this.jobs.delete(k);
      }
  }
  start(key, s, p, send) {
    let j = this.jobs.get(key);
    if (j && s.repeat === "ignore") return j.pending;
    if (!j || s.repeat !== "queue") {
      this.cancel(key);
      j = { ctrl: new AbortController(), pending: Promise.resolve() };
      this.jobs.set(key, j);
    }
    const result = j.pending
      .catch(() => {})
      .then(() => run(s, p, send, j.ctrl.signal))
      .finally(() => {
        if (this.jobs.get(key)?.pending === result) this.jobs.delete(key);
      });
    j.pending = result;
    return result;
  }
}
module.exports = {
  assert,
  num,
  legacy,
  actions,
  commands,
  compile,
  run,
  Runner,
};

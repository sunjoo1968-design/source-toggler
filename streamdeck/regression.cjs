const { Catalog } = require("./catalog.cjs"),
  { Equipment } = require("./control.cjs"),
  assert = require("node:assert/strict");
async function delayedMedia(){
  const unit=new Equipment();unit.obs=new (require("node:events").EventEmitter)();
  let calls=0;
  unit.call=async type=>type==="GetCurrentSceneTransitionCursor"?{transitionCursor:++calls===1?0.5:1}:{};
  await unit.triggerAndWait({transitionName:"Fade"},10);
  assert.equal(calls,2);assert.ok(unit.lastQuick.elapsed>=130);
  assert.equal(unit.obs.listenerCount("SceneTransitionEnded"),0);
  console.log("PASS delayed media transition cursor and timeout cleanup");
}
delayedMedia().catch(e=>{console.error(e);process.exitCode=1;});
async function macroGuard(){
  const unit=new Equipment();let count=0;unit.p={};
  const mock={state:{macro:{macroProperties:[{isUsed:true}],macroPlayer:{}}},macroRun:async()=>{count++;}};
  unit.devices.set("1",{atem:mock,online:true});
  const fire=()=>unit.atem({op:"macro",macro:1},new AbortController().signal);
  await Promise.all([fire(),fire(),fire()]);await fire();
  assert.equal(count,1);
  unit.devices.get("1").macroLocks.clear();mock.state.macro.macroPlayer={isRunning:true,macroIndex:0};
  await fire();assert.equal(count,1);
  console.log("PASS ATEM macro in-flight and running guard");
}
macroGuard().catch(e=>{console.error(e);process.exitCode=1;});
const eq = new Equipment(),
  cat = new Catalog(eq);
eq.p = {};
eq.obs = { ready: true };
const cam = { name: "센터", id: "1", device: "cam", kind: "camera" },
  mic = { name: "마이크", id: "2", device: "mic", kind: "audio" };
cat.data = {
  time: 1,
  collection: "A",
  banks: { 1: { sources: [cam], cameras: ["센터"] } },
  inputRows: [mic],
};
const steps = [
  { type: "camera", target: "me", mes: { 1: 1 } },
  { type: "mic", source: mic.name },
];
cat.bind({ steps });
cat.data = {
  time: 2,
  collection: "B",
  banks: {
    1: {
      sources: [null, { ...cam, id: "3", name: "CAM" }],
      cameras: ["와이드", "CAM"],
    },
  },
  inputRows: [{ ...mic, id: "4", name: "MIC" }],
};
assert.equal(cat.resolve(steps[0]).mes[1], 2);
assert.equal(cat.resolve(steps[1]).source, "MIC");
cat.data.inputRows.push({ ...mic, id: "5", name: "MIC2" });
assert.throws(() => cat.resolve(steps[1]));
eq.p.aliases = [{ collection: "B", from: "마이크", to: "MIC2" }];
assert.throws(() => cat.resolve(steps[1]));
assert.throws(() => cat.resolve({ ...steps[1], type: "media" }));
async function test() {
  let count = 0,
    name = "Fade",
    warning;
  eq.report = (x) => (warning = x);
  eq.call = async (op, data) => {
    if (op === "GetStudioModeEnabled") return { studioModeEnabled: true };
    if (op === "GetCurrentSceneTransition")
      return { transitionName: name, transitionDuration: 80 };
    if (op === "SetCurrentSceneTransition") {
      if (data.transitionName === "Fade") throw Error("restore");
      name = data.transitionName;
    }
    if (op === "TriggerStudioModeTransition") count++;
  };
  const fire = () =>
    eq.quick({ name: "Swipe", restore: true }, new AbortController().signal);
  await Promise.all([fire(), fire()]);
  assert.equal(count, 1);
  assert.match(warning, /복원/);
  assert.equal(eq.transition, false);
  eq.call = async () => {
    throw Error("trigger");
  };
  await assert.rejects(fire, /trigger/);
  console.log(
    "PASS collection remap, ambiguous inputs, media isolation, transition lock and cleanup",
  );
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
const { compile } = require("./engine.cjs");
const linked = {
  steps: [
    {
      type: "camera",
      target: "me",
      mes: { 1: 1 },
      link: { device: "1", op: "macro", macro: 1 },
    },
  ],
};
assert.equal(
  compile(linked, {
    mode: "atem",
    obsEnabled: false,
    devices: [{ id: "1" }],
  })[0].list.length,
  0,
);
assert.equal(
  compile(linked, { mode: "both", obsEnabled: true, devices: [{ id: "1" }] })[0]
    .list.length,
  2,
);

const original = {
  steps: [
    { type: "transition", name: "밀어내기" },
    { type: "scene", scene: "뉴스" },
    { type: "visible", scope: "named", scene: "뉴스", sources: ["로고"] },
    { type: "media", source: "영상" },
    { type: "dsk", op: "effect", effect: "밀어내기" },
  ],
};
function snapshot(collection, prefix, id) {
  return {
    time: 4,
    collection,
    transitions: [
      { name: "밀어내기", kind: "swipe_transition", id: prefix + "t" },
    ],
    sceneRows: [{ name: "뉴스", id: prefix + "s" }],
    media: [{ name: "영상", id: prefix + "m", kind: "ffmpeg_source" }],
    tree: {
      뉴스: [{ name: "로고", uuid: prefix + "logo", kind: "image_source", id }],
    },
  };
}
cat.data = snapshot("A", "1", 1);
cat.bind(original);
const saved = JSON.stringify(original);
for (const [n, prefix, id] of [
  ["B", "2", 88],
  ["A", "3", 7],
]) {
  cat.data = snapshot(n, prefix, id);
  const list = original.steps.map((a) => cat.resolve(a));
  assert.equal(list[2].picks[0].id, id);
  assert.equal(list[2].picks[0].uuid, prefix + "logo");
  assert.equal(JSON.stringify(original), saved);
}
cat.data.transitions.push({ ...cat.data.transitions[0], id: "duplicate" });
assert.throws(() => cat.resolve(original.steps[0]));
cat.data.transitions = [
  { name: "밀어내기", kind: "fade_transition", id: "wrong" },
];
assert.throws(() => cat.resolve(original.steps[0]));
console.log(
  "PASS collection A-B-A, refreshed IDs, unique matching, kind guard",
);
async function transitionBurst() {
  const { EventEmitter } = require("node:events");
  const device = new Equipment(),
    events = (device.obs = new EventEmitter()),
    sent = [];
  let name = "Fade",
    duration = 300;
  device.call = async (op, data) => {
    switch (op) {
      case "GetStudioModeEnabled":
        return { studioModeEnabled: true };
      case "GetCurrentSceneTransition":
        return {
          transitionName: name,
          transitionDuration: name === "Cut" ? null : duration,
          transitionFixed: name === "Cut",
        };
      case "SetCurrentSceneTransition":
        name = data.transitionName;
        break;
      case "SetCurrentSceneTransitionDuration":
        duration = data.transitionDuration;
        break;
      case "TriggerStudioModeTransition":
        sent.push(name);
        break;
      default:
        throw Error(op);
    }
  };
  const fire = (name, signal = new AbortController().signal) =>
    device.quick(
      { name, ms: name === "Swipe" ? 180 : 0, restore: true },
      signal,
    );
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const end = async (transitionName) => {
    events.emit("SceneTransitionEnded", { transitionName });
    await tick();
  };
  const cut = fire("Cut");
  await tick();
  const second = fire("Cut");
  await end("Cut");
  assert.deepEqual(sent, ["Cut", "Cut"]);
  const fade = fire("Fade");
  await end("Cut");
  const skipped = fire("Wipe"),
    last = fire("Swipe");
  await end("Wipe");
  assert.deepEqual(sent, ["Cut", "Cut", "Fade"]);
  await end("Fade");
  assert.equal(duration, 180);
  await end("Swipe");
  await Promise.all([cut, second, fade, skipped, last]);
  assert.deepEqual(sent, ["Cut", "Cut", "Fade", "Swipe"]);
  assert.equal(duration, 300);
  assert.equal(name, "Fade");
  const active = fire("Fade");
  await tick();
  const ac = new AbortController();
  const canceled = assert.rejects(fire("Swipe", ac.signal), {
    name: "AbortError",
  });
  ac.abort();
  await end("Fade");
  await Promise.all([active, canceled]);
  const closing = fire("Fade");
  await tick();
  const old = assert.rejects(fire("Swipe"), /장면 모음/);
  device.catalog.collectionChanged("B");
  await end("Fade");
  await Promise.all([closing, old]);
  assert.deepEqual(sent.slice(4), ["Fade", "Fade"]);
  assert.equal(events.listenerCount("SceneTransitionEnded"), 0);
  assert.equal(device.transition, false);
  console.log(
    "PASS rapid cuts, last effect, event filtering, duration restore, cancel, collection switch, listener cleanup",
  );
}
transitionBurst().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
async function delayedTransitionState() {
  const device = new Equipment();
  let name = "Fade",
    requested = "",
    reads = 0;
  device.call = async (op, data) => {
    if (op === "GetStudioModeEnabled") return { studioModeEnabled: true };
    if (op === "SetCurrentSceneTransition") {
      requested = data.transitionName;
      reads = 0;
      return;
    }
    if (op === "GetCurrentSceneTransition") {
      if (requested && ++reads === 3) {
        name = requested;
        requested = "";
      }
      return {
        transitionName: name,
        transitionDuration: 300,
        transitionFixed: name === "Cut",
      };
    }
    if (op === "TriggerStudioModeTransition") {
      assert.equal(name, "Cut");
      return;
    }
    throw Error(op);
  };
  await device.quick(
    { name: "Cut", restore: true },
    new AbortController().signal,
  );
  assert.equal(name, "Fade");
  console.log("PASS delayed OBS transition selection and restoration");
}
delayedTransitionState().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

async function directRegression() {
  const {Equipment}=require("./control.cjs");
  const dev=new Equipment(), ws=new (require("events").EventEmitter)();
  dev.obs=ws;ws.ready=true;
  let sent=0;
  const a={type:"transition",name:"Fade",quickMode:"direct"},signal=new AbortController().signal;
  const rows=dev.catalog.data.quickBindings=[{key:"OBSBasic.QuickTransition.2",name:"Fade",ms:300}];
  ws.call=async(type,data)=>{
    if(type==="GetStudioModeEnabled")return {studioModeEnabled:true};
    assert.equal(type,"TriggerHotkeyByName");
    assert.equal(data.hotkeyName,rows[0].key);sent++;
    ws.emit("SceneTransitionEnded",{transitionName:"Fade"});
  };
  for(let i=0;i<1000;i++)await dev.quick(a,signal);
  assert.equal(sent,1000);
  assert.equal(ws.listenerCount("SceneTransitionEnded"),0);
  rows.push({...rows[0],key:"OBSBasic.QuickTransition.5",ms:500});
  await assert.rejects(async()=>dev.quick(a,signal),/중복/);
  await dev.quick({...a,ms:300},signal);
  dev.catalog.collectionChanged("B");
  await assert.rejects(async()=>dev.quick(a,signal),/연결 확인/);
  assert.equal(sent,1001);
  console.log("PASS direct quick 1000, duration, ambiguity, generation, listener cleanup");
}
directRegression().catch(e=>{console.error(e);process.exitCode=1});

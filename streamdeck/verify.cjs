const assert = require("node:assert/strict");
const { run, Runner, compile, legacy, commands } = require("./engine.cjs");
const { Equipment } = require("./control.cjs");
const wait = (n) => new Promise((r) => setTimeout(r, n));
const signal = new AbortController().signal;
async function tests() {
  const camera = {
    type: "camera",
    mes: { 1: 2, 2: 3 },
    link: { op: "macro", macro: 3 },
  };
  const s = {
    steps: [
      camera,
      { type: "dsk" },
      { type: "wait", ms: 37 },
      { type: "visible" },
      { type: "live" },
      { type: "wait", ms: 1, enabled: false },
      { type: "audio" },
    ],
  };
  const p = { mode: "both" };
  assert.deepEqual(
    compile(s, p).map((g) => g.list.length),
    [3, 2],
  );
  assert.deepEqual(
    commands(camera).map((x) => x.camera),
    [2, 3],
  );
  assert.equal(commands(legacy({ target: "A", camera: 2 }))[0].group, "A");
  assert.equal(compile(s, { mode: "atem" })[0].list.length, 1);
  assert.equal(compile(s, { mode: "obs" })[0].list.length, 2);
  assert.equal(
    compile({ steps: Array(100).fill({ type: "live" }) }, p)[0].list.length,
    100,
  );
  assert.throws(() => compile({ steps: [{ type: "wait", ms: -1 }] }, p));
  assert.equal(
    compile({ steps: [{ type: "live", when: "commerce" }] }, p)[0].list.length,
    0,
  );
  const events = [];
  await run(
    s,
    p,
    async (a) => {
      events.push(a.type);
      await wait(10);
      events.push("ok");
    },
    signal,
    async (ms) => events.push(ms),
  );
  assert.deepEqual(events.slice(0, 7), [
    "camera",
    "atem",
    "dsk",
    "ok",
    "ok",
    "ok",
    37,
  ]);
  const r = new Runner(),
    late = { steps: [{ type: "wait", ms: 40 }, { type: "dsk" }] };
  let total = 0;
  const go = () => total++;
  const prev = r.start("cam", late, p, go).catch((e) => e.name);
  await wait(4);
  await r.start("cam", { steps: [camera] }, p, go);
  assert.equal(await prev, "AbortError");
  assert.equal(total, 2);
  for (const repeat of ["queue", "ignore"]) {
    total = 0;
    await Promise.all(
      [1, 2].map(() => r.start("a", { ...late, repeat }, p, go)),
    );
    assert.equal(total, repeat === "queue" ? 2 : 1);
  }
  const media = new Equipment();
  for (const [state,expected] of [["PLAYING","STOP"],["PAUSED","PLAY"],["STOPPED","RESTART"],["ENDED","RESTART"]]) {
    media.call=async(op,d)=>op==="GetMediaInputStatus"?{mediaState:"OBS_MEDIA_STATE_"+state}:d.mediaAction;
    assert.equal(await media.execute({type:"media",source:"video",op:"PLAY_STOP"},signal),"OBS_WEBSOCKET_MEDIA_INPUT_ACTION_"+expected);
  }
  assert.equal(compile({steps:[{type:"audio"}]},p)[0].list.length,0);
  console.log("PASS media play/stop and retired audio");
  const eq = new Equipment(),
    log = [];
  eq.call = async (op, d) => {
    log.push([op, d]);
    if (d?.requestType === "get_downstream_keyers") return {responseData:{downstream_keyers:[{name:"DSK 2",scenes:[{name:"자막"}]}]}};
    return {
      sceneItems: [
        { sourceName: "테스트", sceneItemId: 4, sceneItemEnabled: false },
      ],
      studioModeEnabled: true,
      transitions: [
        { transitionName: "페이드", transitionKind: "fade_transition" },
      ],
      transitionName: "Fade",
      transitionDuration: 200,
    };
  };
  await eq.execute(
    {
      type: "visible",
      op: "toggle",
      scope: "named",
      scene: "LIVE",
      sources: ["테스트"],
    },
    signal,
  );
  assert.equal(log.at(-1)[1].sceneItemEnabled, true);
  await eq.execute({ type: "media", source: "미디어", op: "RESTART" }, signal);
  assert.equal(
    log.at(-1)[1].mediaAction,
    "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART",
  );
  await eq.execute({ type: "live", op: "focusNext" }, signal);
  assert.equal(log.at(-1)[1].requestData.event_data.command, "focusNext");
  await eq.execute(
    { type: "dsk", op: "on", name: "DSK 1", scene: "자막" },
    signal,
  );
  assert.equal(log.at(-1)[1].requestType, "dsk_select_scene");
  assert.equal(log.at(-2)[1].requestData.transition_type, "show");
  assert.equal(log.at(-1)[1].requestData.dsk_name,"DSK 2");
  assert.equal(log.at(-2)[1].requestData.dsk_name,"DSK 2");
  let current = "";
  eq.vendor = async (_, op, data) => {
    log.push([op, data]);
    if (op === "get_downstream_keyers") return {downstream_keyers:[{name:"B", scenes:[{name:"자막"}]}]};
    if (op === "dsk_get_scene") return { scene: current };
    if (op === "dsk_select_scene") current = data.scene;
  };
  const toggle = {
    type: "dsk",
    op: "toggle",
    scene: "자막",
    name: "A",
    ms: 80,
  };
  await Promise.all([eq.execute(toggle, signal), eq.execute(toggle, signal)]);
  assert.equal(current, "");
  assert.deepEqual(
    log
      .filter(([op]) => op === "dsk_set_transition")
      .map(([, d]) => [d.transition_type, d.transition, d.transition_duration]),
    [
      ["show", "페이드", 80],
      ["hide", "페이드", 80],
    ],
  );
  assert(log.filter(([op])=>op==="dsk_select_scene").every(([,d])=>d.dsk_name==="B"));
  await assert.rejects(eq.execute({...toggle,scene:"없는 자막"},signal),/오버레이 없음/);
  assert.equal(toggle.name,"A");
  console.log("PASS DSK channel move, missing overlay, fade in/out, rapid press queue");
  console.log("PASS engine, modes, queue, cancellation, actions");
}
async function packageTest() {
  const ws = require("ws"),
    udp = require("dgram").createSocket("udp4");
  const { spawn } = require("child_process");
  const path = require("path");
  const id = "com.sunjooan.sj-controller",
    action = id + ".combo",
    context = "test";
  const dir = process.argv[2] || id + ".sdPlugin";
  const deck = new ws.WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise((ok, no) => {
    udp.on("error", no);
    udp.bind(9910, "127.0.0.1", ok);
  });
  let wire = [],
    responses = [],
    peer,
    child;
  try {
    function packet(flag, index, ack, data = Buffer.alloc(0)) {
      const b = Buffer.alloc(12 + data.length);
      b.writeUInt16BE(flag * 2048 + b.length);
      b.writeUInt16BE(123, 2);
      b.writeUInt16BE(ack, 4);
      b.writeUInt16BE(index, 10);
      data.copy(b, 12);
      return b;
    }
    function msg(name, data) {
      const x = Buffer.alloc(8 + data.length);
      x.writeUInt16BE(x.length);
      x.write(name, 4);
      data.copy(x, 8);
      return x;
    }
    udp.on("message", (b, r) => {
      const send = (x) => udp.send(x, r.port, r.address);
      const flag = b[0] >> 3;
      if (flag & 2) {
        send(packet(2, 0, 0, Buffer.alloc(8)));
        send(
          packet(
            1,
            1,
            0,
            Buffer.concat([
              msg("MPrp", Buffer.from("000201000003000043414d00", "hex")),
              msg("InCm", Buffer.alloc(4)),
            ]),
          ),
        );
      }
      if (flag & 1) {
        let off = 12;
        while (off + 8 <= b.length) {
          wire.push([
            b.toString("ascii", off + 4, off + 8),
            b.readUInt16BE(off + 8),
          ]);
          const size = b.readUInt16BE(off);
          if (!size) break;
          off += size;
        }
        send(packet(16, 0, b.readUInt16BE(10)));
      }
    });
    const emit = (event, payload) =>
      peer.send(JSON.stringify({ event, context, action, payload }));
    const check = async (f) => {
      for (let i = 0; i < 90; i++) {
        if (f()) return;
        await wait(40);
      }
      throw Error("timeout " + f + " " + JSON.stringify(wire));
    };
    deck.on("connection", (w) => {
      peer = w;
      w.on("message", (d) => responses.push(JSON.parse(d)));
    });
    child = spawn(
      process.execPath,
      [
        path.resolve(dir, "plugin.js"),
        "-port",
        String(deck.address().port),
        "-pluginUUID",
        "testplugin",
        "-registerEvent",
        "registerPlugin",
      ],
      { windowsHide: true, stdio: "inherit" },
    );
    await check(() => responses.some((x) => x.event === "registerPlugin"));
    emit("didReceiveGlobalSettings", {
      settings: { port: 0, devices: [{ id: "1", ip: "127.0.0.1" }] },
    });
    await wait(650);
    emit("sendToPlugin", { op: "load" });
    await check(() =>
      responses.some((x) => x.payload?.status?.devices?.["1"]?.online),
    );
    const d = responses.find((x) => x.payload?.status).payload.status.devices[
      "1"
    ];
    assert.equal(d.macros[0][0], 3);
    const settings = {
      title: "ATEM",
      steps: [
        { type: "atem", bank: 1, op: "macro", macro: 3 },
        { type: "atem", op: "pgm", bank: 1, input: 2 },
      ],
    };
    emit("willAppear", {settings:{...settings,steps:[{type:"audio"}, ...settings.steps]}});
    await check(()=>responses.some(r=>r.event==="setSettings" && r.payload.steps.length===2 && r.payload.steps.every(a=>a.type==="atem")));
    emit("keyDown", { settings });
    await check(
      () =>
        wire.some((x) => x[0] === "MAct" && x[1] === 2) &&
        wire.some((x) => x[0] === "CPgI"),
    );
    await check(() =>
      responses.some(
        (x) => x.event === "setTitle" && x.payload.title?.includes("ATEM"),
      ),
    );
    const appearance = {
      background: "#101123",
      border: "#ff6622",
      text: "#22ff33",
      size: 15,
      hAlign: "right",
      vAlign: "bottom",
    };
    emit("didReceiveSettings", {
      settings: { ...settings, title: "A", appearance },
    });
    await check(() =>
      responses.some((x) => {
        if (x.event !== "setImage") return false;
        const svg = Buffer.from(
          x.payload.image.split(",")[1],
          "base64",
        ).toString();
        return [
          "#101123",
          "#ff6622",
          "#22ff33",
          'font-size="30"',
          'text-anchor="end"',
          'x="126"',
        ].every((str) => svg.includes(str));
      }),
    );
    emit("sendToPlugin", { op: "copyLook", appearance });
    emit("sendToPlugin", { op: "getLook" });
    await check(() =>
      responses.some((x) => x.payload?.pastedLook?.size === 15),
    );
    console.log(
      "PASS native label, custom SVG colors, size and shared style clipboard",
    );
    emit("sendToPlugin", { op: "open", s: settings });
    await check(() => responses.some((x) => x.event === "openUrl"));
    const url = new URL(
      responses.find((x) => x.event === "openUrl").payload.url,
    );
    const res = await fetch(url.origin);
    assert.match(await res.text(), /editor.js/);
    const post = (token) =>
      fetch(url.origin + "/api", {
        method: "POST",
        headers: { origin: url.origin, Authorization: "Bearer " + token },
        body: JSON.stringify({ op: "init" }),
      });
    assert.equal((await post("wrong")).status, 403);
    assert.deepEqual(
      (await (await post(url.hash.slice(1))).json()).settings,
      settings,
    );
    console.log(
      "PASS Stream Deck handshake, ATEM loopback macro #03 + program, editor, authentication",
    );
  } finally {
    if (child) child.kill();
    peer?.terminate();
    deck.close();
    udp.close();
  }
}
tests()
  .then(packageTest)
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });

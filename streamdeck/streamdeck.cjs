// SJ-Controller Pro · SunjooAn 2.2.5
const {shared}=require("./feedback.cjs");
const WebSocket = require("ws");
const { execFileSync } = require("node:child_process");
const { Equipment, audio, ctrl } = require("./control.cjs");
const {
  legacy,
  actions,
  commands,
  Runner,
  assert,
  compile,
} = require("./engine.cjs");
const uuid = "com.sunjooan.sj-controller";
const defaults = {
  port: 4455,
  devices: [{ id: "1", name: "ATEM 1", ip: "" }],
  mode: "both",
  maps: [],
  offline: "warn",
};
function protect(value, decrypt = false) {
  if (!value) return "";
  const cmd = decrypt
    ? "$e.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($v),$null,0))"
    : "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($e.GetBytes($v),$null,0))";
  try {
    return execFileSync(
      process.env.SystemRoot +
        "\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$ErrorActionPreference='Stop';[void][Reflection.Assembly]::LoadWithPartialName('System.Security');$e=[Text.UTF8Encoding]::new($false);[Console]::InputEncoding=[Console]::OutputEncoding=$e;$v=[Console]::In.ReadToEnd();[Console]::Write((" +
          cmd +
          "))",
      ],
      { windowsHide: true, input: value, encoding: "utf8", timeout: 5000 },
    );
  } catch {
    throw Error("Windows 자격 정보 확인");
  }
}
function compileSafe(s, p) {
  try {
    return compile(s, p).flatMap((g) => g.list);
  } catch {
    return [];
  }
}
function app(ws, plugin, register) {
  const eq = new Equipment(),
    keys = new Map(),
    runner = new Runner();
  const editor = require("./window.cjs")(keys);
  let p = defaults,
    secret = "",
    busy = false;
  const send = (event, context, payload, action) => {
    if (ws.readyState === 1)
      ws.send(JSON.stringify({ event, context, payload, action }));
  };
  const globalSave = () => send("setGlobalSettings", plugin, { ...p, secret });
  const configure = async (cfg) => {
    const { secret: blob, ...prefs } = cfg;
    const next = { ...defaults, ...prefs };
    if (next.obsEnabled == null) {
      next.obsEnabled = next.mode !== "atem";
      if (next.mode === "rehearsal") next.hold = true;
      if (
        next.mode === "obs" ||
        (!next.devices.some((d) => d.ip) && next.mode !== "atem")
      ) {
        next.removed = next.devices;
        next.devices = [];
      }
    }
    next.mode = next.obsEnabled
      ? next.devices.length
        ? "both"
        : "obs"
      : next.devices.length
        ? "atem"
        : "none";

    const reuse =
      eq.p &&
      p.obsEnabled === next.obsEnabled &&
      p.port === next.port &&
      secret === (blob || "") &&
      JSON.stringify(p.devices) === JSON.stringify(next.devices);
    if (!reuse || p.mode !== next.mode) runner.cancel();
    p = next;
    if (reuse) {
      eq.p = p;
      return;
    }
    secret = blob || "";
    let password = "";
    try {
      password = protect(secret, true);
    } catch {
      secret = "";
    }
    await eq.setup(p, password);
  };
  const KeyLook = require("./com.sunjooan.sj-controller.sdPlugin/appearance.js");
  let clipboard, actionClip;
  const logs = [];
  eq.report = (m) => {
    logs.unshift(new Date().toLocaleTimeString() + " · " + m);
    logs.length = Math.min(logs.length, 30);
  };
  function fallback(s) {
    const a = s.steps?.[0] || {};
    return s.title || a.name || a.scene || a.source || a.type || "CAM";
  }
  const {fault,warning}=require("./disconnect.cjs");
  function disconnected(c,k,problem){
    if(keys.get(c)!==k)return;
    const svg=warning(problem,k.label||fallback(k.s));
    k.offline=true;
    if(k.last===svg)return;
    k.last=svg;
    send("setState",c,{state:2});
    send("setTitle",c,{title:"",target:0});
    send("setImage",c,{image:"data:image/svg+xml;base64,"+Buffer.from(svg).toString("base64"),target:0});
  }
  function draw(c, title, state, bg, thumb) {
    const k = keys.get(c);
    if (!k) return;
    k.label = title;
    const style = KeyLook.resolve(k.s);
    const alert = state === 2 || k.errorUntil > Date.now();
    const status = alert
      ? "#ff913b"
      : k.running
        ? "#48abff"
        : state === 1 || bg === "#008344"
          ? bg
          : null;
    // A custom background is the resting color. Compound keys need visible feedback
    // even after a momentary action (such as an ATEM macro) has finished.
    const compound = k.compound;
    const fill = compound && k.running ? "#1455cc"
      : compound && (state === 1 || bg === "#bd580b") ? bg
      : style.background || bg;
    const cache = JSON.stringify([title, state, fill, thumb, status, style]);
    if (k.last === cache) return;
    k.last = cache;
    const { lines, size, native } = KeyLook.format(title, style);
    send("setState", c, { state });
    send("setTitle", c, { title: native ? lines.join("\n") : "", target: 0 });
    const escape = (v) =>
      v
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
    const anchor = { left: "start", center: "middle", right: "end" }[
        style.hAlign
      ],
      tx = { left: 18, center: 72, right: 126 }[style.hAlign],
      offset = Math.max(0, 51 - size * (0.5 + 0.585 * (lines.length - 1))),
      ty = 72 + { top: -offset, middle: 0, bottom: offset }[style.vAlign];
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">',
      '<rect width="144" height="144" rx="17" fill="' + fill + '"/>',
      thumb
        ? '<image width="144" height="144" opacity=".63" href="' + thumb + '"/>'
        : "",
      '<rect x="3" y="3" width="138" height="138" rx="16" fill="none" stroke="' +
        style.border +
        '" stroke-width="6"/>',
      status
        ? '<rect x="11" y="11" width="122" height="122" rx="11" fill="none" stroke="' +
          status +
          '" stroke-width="5"/><rect x="49" y="8" width="46" height="10" rx="5" stroke="#121821" fill="' +
          status +
          '"/>'
        : "",
      native
        ? ""
        : lines
            .map(
              (v, i) =>
                '<text x="' +
                tx +
                '" y="' +
                (ty + size * (0.34 + 1.17 * (i - (lines.length - 1) / 2))) +
                '" font-family="Segoe UI, Malgun Gothic, sans-serif" font-size="' +
                size +
                '" text-anchor="' +
                anchor +
                '" font-weight="600" fill="' +
                style.text +
                '">' +
                escape(v) +
                "</text>",
            )
            .join(""),
      "</svg>",
    ].join("");
    send("setImage", c, {
      image: "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"),
      target: 0,
    });
  }
  async function feedback(c, k, state, buses) {
    const read=(type,args)=>shared(buses,JSON.stringify([type,args]),()=>
      type==="GetMediaInputStatus"||!eq.display ? eq.call(type,args) : eq.display.read(type,args));
    const s = k.s;
    const list = compile(s, p)
      .flatMap((g) => g.list)
      .map((a) => eq.catalog.resolve(a));
    k.compound=list.length>1;
    if(list.some(a=>a.type==="audio" && a.op==="preset")){
      buses.router ||= audio({op:"list"}).then(()=>true,()=>false);
      await buses.router;
      if(keys.get(c)!==k)return;
    }
    const audioDown=list.some(a=>a.type==="audio"&&a.op==="preset") && !(await buses.router);
    if(keys.get(c)!==k||k.cycle!==buses.id)return;
    const problem=fault(list,eq,state,p.offline,audioDown);
    if(problem)return disconnected(c,k,problem);
    k.offline=false;
    let thumb;
    if(eq.obs?.ready && eq.catalog.data.time && !eq.catalog.dirty){
      const issues=eq.catalog.check({steps:list.filter(a=>["scene","visible","mute","media","transition"].includes(a.type))});
      if(issues.length)return draw(c,k.label||fallback(s),2,"#363943");
    }
    if (!list.length) return draw(c, fallback(s), 0, "#282f3b");
    let title = s.title || "",
      votes = [],
      preview = false,
      red = false,
      live = false;
    const visibleItems=new Map();
    for (const a of list) {
      if (a.type === "camera") {
        assert(state, "Controller");
        for (const cmd of commands(a)) {
          if (cmd.action !== "select") {
            title ||= cmd.action.toUpperCase();
            votes.push(state.mode === cmd.action.toUpperCase());
            continue;
          }
          const bankId=cmd.me || state.banks.find(b=>cmd.group==="all"||cmd.group===b.group)?.me;
          title ||= eq.catalog.data.banks?.[bankId]?.cameras?.[cmd.camera-1] ||
            (cmd.me ? "ME" + cmd.me : cmd.group) +
            "\nCAM " +
            String(cmd.camera).padStart(2, "0");
          const banks = state.banks.filter((b) =>
            cmd.me
              ? b.me === cmd.me
              : cmd.group === "all" || cmd.group === b.group,
          );
          assert(
            banks.length &&
              !banks.some((b) =>
                b.alerts?.some((x) => x.camera === cmd.camera),
              ),
            "ME",
          );
          votes.push(...banks.map((b) => b.camera === cmd.camera));
          red = true;
        }
      } else if (a.type === "atem") {
        const d = eq.devices.get(a.device || "1");
        if (!d?.online && p.offline === "skip") continue;
        assert(d?.online, "ATEM");
        const st = d.atem.state,
          idx = +(a.bank || 1) - 1,
          me = st.video?.mixEffects?.[idx];
        title ||= (a.op==="macro" ? st.macro?.macroProperties?.[+a.macro-1]?.name :
          ["pgm","pvw","aux"].includes(a.op) ? st.inputs?.[a.input]?.longName : "") ||
          "ATEM\n" +
          a.op.toUpperCase() +
          " " +
          (a.op === "macro" ? a.macro : a.input || "");
        if (["pgm", "pvw"].includes(a.op)) {
          votes.push(
            (a.op === "pgm" ? me.programInput : me.previewInput) === +a.input,
          );
          preview = me.previewInput === +a.input;
          red ||= a.op === "pgm";
        }
        if (a.op === "macro") {
          const m = st.macro?.macroPlayer;
          live ||= !!(m?.isRunning && m.macroIndex === a.macro - 1);
        }
        if (a.op === "dsk") votes.push(st.video.downstreamKeyers[idx]?.onAir);
        if (a.op === "aux") votes.push(st.video.auxilliaries[idx] === +a.input);
      } else if (["mic", "audio"].includes(a.type) && a.op !== "preset") {
        const r = await audio({
          op: "status",
          source: a.source,
          bus: a.bus || 0,
        });
        if (a.type === "mic" && list.length === 1) {
          title = "MIC\n" + (r.mode === "SJ" ? "ROUTER" : r.mode);
          preview = r.mode === "SJ";
          votes.push(preview || r.mode === "OBS");
        } else title ||= a.source + "\n" + r.level + "%";
        if (a.type !== "mic") votes.push(r.mode === "SJ");
      } else if (a.type === "cancel") title ||= "대기 취소";
      else if (a.type === "media") {
        const x = await read("GetMediaInputStatus", { inputName: a.source });
        let left = Math.max(
          0,
          Math.ceil(((x.mediaDuration || 0) - (x.mediaCursor || 0)) / 1000),
        );
        if (a.thumbnail)
          thumb = await shared(buses,"thumb:"+a.source,()=>eq.catalog.image(a.source,144))
            .then((x) => x.replace("data:image/jpg;", "data:image/jpeg;"))
            .catch(() => null);
        if (a.remaining === false) title ||= a.source;
        else
          title =
            (s.title || a.source) +
            "\n" +
            Math.floor(left / 60) +
            ":" +
            String(left % 60).padStart(2, "0");
        votes.push(x.mediaState === "OBS_MEDIA_STATE_PLAYING");
      } else if (a.type === "scene") {
        const type = a.preview ? "GetCurrentPreviewScene" : "GetCurrentProgramScene";
        const r = await read(type);
        if (eq.catalog.switching || buses.generation !== eq.catalog.generation) return;
        title ||= a.scene;
        red = !a.preview;
        preview = a.preview && r.currentPreviewSceneName === a.scene;
        votes.push(
          (a.preview
            ? r.currentPreviewSceneName
            : r.currentProgramSceneName) === a.scene,
        );
      } else if (a.type === "visible") {
        title ||= a.picks?.[0]?.name || a.sources?.[0] || "소스";
        for(const item of await eq.targets(a,read)){
          // Later steps may override the same source after a delay.
          visibleItems.set(JSON.stringify([item.sceneName,item.sceneItemId]),{enabled:item.enabled,op:a.op});
        }
      } else if (a.type === "mute") {
        title ||= a.source + "\nMUTE";
        votes.push(
          (await read("GetInputMute", { inputName: a.source })).inputMuted,
        );
      } else if (a.type === "dsk" && a.name) {
        title ||= a.name;
        const data={dsk_name:a.name,view_name:a.view||""};
        const r=await shared(buses,"dsk:"+JSON.stringify(data),()=>eq.vendor("downstream-keyer","dsk_get_scene",data));
        votes.push(!!r.scene && (!a.scene || r.scene === a.scene));
      } else {
        title ||= a.name || a.op || a.type;
      }
    }
    if(visibleItems.size){
      const items=[...visibleItems.values()];
      const hasShow=items.some(x=>x.op==="show");
      const visibility=items.map(x=>hasShow && x.op==="hide" ? !x.enabled : x.enabled);
      votes.push(...visibility);
      if(k.compound){
        red=true;
        if(visibility.every(Boolean))live=false;
      }
    }
    const on = votes.length && votes.every(Boolean),
      mismatch = votes.some(Boolean) && !on;
    if (keys.get(c) !== k || buses.generation!==eq.catalog.generation || k.cycle!==buses.id || buses.revision!==eq.display?.revision) return;
    draw(
      c,
      title || "설정",
      mismatch ? 2 : on || live ? 1 : 0,
      mismatch
        ? "#bd580b"
        : live
          ? "#803acc"
          : on && red
            ? "#d7212d"
            : preview
              ? "#008344"
              : on
                ? "#1455cc"
                : "#282f3b",
      thumb,
    );
  }
  const pendingEvents=new Set();
  let eventTimer;
  function notify(kind){
    pendingEvents.add(kind);
    if(!eventTimer)eventTimer=setTimeout(()=>{
      eventTimer=null;
      if(pendingEvents.size)poll(true);
    },16);
  }
  if(eq.display)eq.display.notify=notify;
  async function poll(eventsOnly=false) {
    const buses = new Map();
    buses.generation = eq.catalog.generation;
    if ((busy && !eventsOnly) || !keys.size) return;
    buses.id=Symbol();
    buses.revision=eq.display?.revision;
    const changed=new Set(pendingEvents);
    pendingEvents.clear();
    const entries=[...keys].map(([c,k])=>[c,k,compileSafe(k.s,p)])
      .filter(([, ,plan])=>!eventsOnly||plan.some(a=>changed.has(a.type)||
        (changed.has("bus")&&(a.type==="scene"||a.type==="visible"&&a.scope!=="named"))));
    if(!eventsOnly)busy = true;
    try {
      if (eq.obs?.ready && eq.catalog.dirty) eq.catalog.sync().catch(() => {});
      let controller;
      await Promise.all(entries.map(async ([c,k,plan])=>{
        k.cycle=buses.id;
        const state=p.obsEnabled && plan.some(a=>a.type==="camera")
          ? await (controller ||= ctrl({action:"status"}).catch(()=>null)) : null;
        if(keys.get(c)!==k||k.cycle!==buses.id)return;
        try{await feedback(c,k,state,buses);}
        catch(err){
          if(keys.get(c)!==k||k.cycle!==buses.id||buses.generation!==eq.catalog.generation)return;
          const problem=fault(plan,eq,state,p.offline,/AudioRouter|연결 종료|응답 없음/.test(err.message));
          if(problem)return disconnected(c,k,problem);
          draw(c,k.label||fallback(k.s),2,"#282f3b");
        }
      }));
    } finally {
      if(!eventsOnly)busy = false;
      if(pendingEvents.size)notify(pendingEvents.values().next().value);
    }
  }
  async function press(c, s, test = false) {
    const k = keys.get(c);
    if (
      p.hold ||
      s.steps?.some(
        (x) =>
          x.type === "mode" ||
          (x.when && !["both", "obs", "atem"].includes(x.when)),
      )
    )
      throw Error("이전 설정 검토 후 저장 필요");
    const singleQuick =
      s.steps?.length === 1 && s.steps[0].type === "transition";
    const key =
      s.cancelGroup ||
      (!s.steps ||
      s.steps.some((a) => a.enabled !== false && a.type === "camera")
        ? "@camera"
        : c);
    if (s.steps?.some((x) => x.type === "cancel" && x.enabled !== false)) {
      runner.cancel();
      return;
    }

    if (
      p.offline === "stop" &&
      compile(s, p).some((g) =>
        g.list.some(
          (x) => x.type === "atem" && !eq.devices.get(x.device || "1")?.online,
        ),
      )
    )
      throw Error("ATEM 연결 필요");
    // Check the complete button before any parallel command can leave the host.
    const plan=compile(s,p).flatMap(g=>g.list);
    const targets=plan.filter(a=>["scene","visible","media","mute","transition"].includes(a.type));
    if(targets.length){
      assert(eq.obs?.ready,"OBS 연결 확인");
      if(!singleQuick||eq.catalog.switching||eq.catalog.refreshRequired||!eq.catalog.data.time)await eq.catalog.prepare();
      const issues=eq.catalog.check({steps:targets});
      if(issues.length)throw Error(issues.join(" · "));
    }
    for(const a of plan.filter(a=>a.type==="atem")){
      const d=eq.devices.get(a.device||"1");
      if(!d?.online)continue;
      if(a.op==="macro")assert(d.atem.state?.macro?.macroProperties?.[(a.macro||1)-1]?.isUsed,"매크로 없음");
      if(["pgm","pvw"].includes(a.op)&&d.atem.state?.inputs && Object.keys(d.atem.state.inputs).length)
        assert(d.atem.state.inputs[a.input??2],"ATEM 입력 없음");
    }
    const startedGeneration=eq.catalog.generation;
    const jobKey =
      singleQuick && !s.cancelGroup && (!s.repeat || s.repeat === "latest")
        ? Symbol("quick")
        : key;
    const task = runner.start(jobKey, s, p, async (a, signal) => {
      if (
        a.type !== "atem" &&
        eq.obs?.ready &&
        (a.type !== "transition" ||
          eq.catalog.switching ||
          eq.catalog.refreshRequired ||
          !eq.catalog.data.time ||
          (a.name &&
            !eq.catalog.data.transitions?.some((t) => t.name === a.name)))
      )
        await eq.catalog.prepare();
      signal.throwIfAborted();
      if(targets.length && startedGeneration!==eq.catalog.generation)throw Error("장면 모음 변경으로 중단");
      const kind={visible:"visible",mute:"mute",scene:"bus",transition:"bus"}[a.type];
      const prior=eq.display?.changes[kind];
      const result=await eq.execute(eq.catalog.resolve(a), signal);
      if(kind && startedGeneration===eq.catalog.generation)eq.display?.afterWrite(kind,prior);
      return result;
    });
    if (k) {
      k.compound=plan.length>1;
      k.running = task;
      if(!k.offline)draw(c, k.label || fallback(s), 0, "#282f3b");
      k.errorUntil = 0;
    }
    try {
      await task;
    } catch (e) {
      if (e.name !== "AbortError") throw e;
    } finally {
      if (k?.running === task) k.running = null;
    }
  }
  ws.onopen = () => {
    ws.send(JSON.stringify({ event: register, uuid: plugin }));
    send("getGlobalSettings", plugin);
  };
  ws.onclose = () => process.exit(0);
  ws.onerror = () => process.exit(1);
  ws.onmessage = async ({ data }) => {
    const { event, context: c, payload: v = {}, action } = JSON.parse(data);
    const reply = (payload) =>
      send("sendToPropertyInspector", c, payload, action);
    try {
      if (event === "didReceiveGlobalSettings")
        await configure(v.settings || {});
      if (event === "willDisappear") {
        keys.delete(c);
        editor.forget(c);
        return;
      }
      if (["willAppear", "didReceiveSettings"].includes(event)) {
        const s = v.settings || {};
        if (!s.steps && action !== uuid + ".switch") s.steps = [];
        keys.set(c, { s });
        poll();
      }
      if (event === "keyUp") { const k=keys.get(c);if(k)k.down=0;return; }
      if (event === "keyDown") {
        const keyState=keys.get(c);
        const s = keyState?.s || v.settings || {};
        if(keyState && s.steps?.length>1 && s.repeat!=="queue"){
          const now=Date.now();
          if(now-(keyState.down||0)<250)return;
          keyState.down=now;
        }
        if (s.steps && !s.steps.length) throw Error("설정 필요");
        await press(c, s);
        poll();
      }
      if (event === "sendToPlugin") {
        const handle = async (v) => {
          if(v.op==="copyActions"){
            if(!Array.isArray(v.clip?.steps)||!v.clip.steps.length)return {error:"복사할 동작이 없습니다."};
            actionClip=structuredClone(v.clip);
            return {actionCopied:true};
          }
          if(v.op==="getActions")return actionClip ? {actionClip,append:!!v.append} : {error:"먼저 동작을 복사하세요"};
          if (v.op === "copyLook") {
            clipboard = KeyLook.resolve({ appearance: v.appearance });
            return { copiedLook: true };
          }
          if (v.op === "getLook")
            return clipboard
              ? { pastedLook: clipboard }
              : { error: "먼저 다른 버튼의 스타일을 복사하세요" };
          if (v.op === "image")
            return {
              image: await eq.catalog.image(v.source).catch(() => null),
              previewSource: v.source,
            };
          if (v.op === "progress")
            return {
              progress: await eq
                .call("GetMediaInputStatus", { inputName: v.source })
                .catch(() => null),
              mediaSource: v.source,
            };
          if (v.op === "sync" || v.op === "watch" || v.op === "audit") {
            if (!eq.obs?.ready) eq.connect();
            const status = await eq.lists(v.op !== "watch");
            const audit =
              v.op === "audit"
                ? [...keys.entries()].map(([id, k], i) => {
                    const settings = id === c ? v.s : k.s;
                    const errors = eq.catalog.check(settings);
                    try {
                      compile(settings, p);
                    } catch (e) {
                      errors.push(e.message);
                    }
                    if (!settings.steps?.length && settings.steps)
                      errors.push("동작 미지정");
                    for (const x of compileSafe(settings, p)) {
                      if (x.type === "atem") {
                        const dev = status.devices[x.device || "1"];
                        if (!dev?.online) errors.push("ATEM 연결 확인");
                        else if (
                          x.op === "macro" &&
                          !dev.macros.some((m) => m[0] === +x.macro)
                        )
                          errors.push("매크로 " + x.macro);
                        else if (
                          ["pgm", "pvw", "aux"].includes(x.op) &&
                          !dev.inputs.some((m) => m[0] === +x.input)
                        )
                          errors.push("입력 " + x.input);
                      }
                      if (x.type === "camera") {
                        if (!status.controller)
                          errors.push("Controller 연결 확인");
                        else if (x.target === "me" || !x.target)
                          for (const [me, cam] of Object.entries(x.mes || {})) {
                            const bank = status.controller.banks.find(
                              (b) => b.me === +me,
                            );
                            if (
                              !bank ||
                              bank.alerts?.some((y) => y.camera === +cam)
                            )
                              errors.push(
                                "ME" + me + " · CAM " + cam + " 확인",
                              );
                          }
                      }
                      if (
                        ["mic", "audio"].includes(x.type) &&
                        x.op === "preset" &&
                        !status.audio?.presets?.includes(x.name)
                      )
                        errors.push("프리셋 확인");
                      if (["mic", "audio"].includes(x.type) && !status.audio)
                        errors.push("Router 연결 확인");
                    }
                    return {
                      name:
                        settings.title ||
                        "키 " +
                          (i + 1) +
                          " · " +
                          (settings.steps?.[0]?.type || "camera"),
                      errors,
                    };
                  })
                : undefined;
            return {
              update: true,
              status: { ...status, logs },
              audit,
              manual: v.op === "sync",
            };
          }
          if (v.op === "light")
            return {
              status: {
                obsEnabled: p.obsEnabled,
                atemEnabled: !!p.devices.length,
                obs: !!eq.obs?.ready,
                connection: eq.lastError,
                controller: !p.obsEnabled
                  ? null
                  : await ctrl({ action: "status" }).catch(() => null),
                devices: Object.fromEntries(
                  [...eq.devices].map(([k, d]) => [k, { online: d.online }]),
                ),
              },
            };
          if (v.op === "meter")
            return {
              source: v.source,
              meters:
                (
                  await audio({ op: "status", source: v.source }).catch(
                    () => null,
                  )
                )?.meters || [],
            };
          if (v.op === "save") {
            assert(
              Array.isArray(v.p.devices) &&
                v.p.devices.every((d) => !d.ip || require("net").isIPv4(d.ip)),
              "ATEM IPv4 확인",
            );
            assert(
              Number.isInteger(v.p.port) && v.p.port >= 1 && v.p.port <= 65535,
              "OBS 포트 확인",
            );
            assert(
              !v.s.steps.some((x) => x.type === "cancel") ||
                v.s.steps.length === 1,
              "대기 취소는 단독 버튼입니다",
            );
            const cfg = {
              ...v.p,
              autoOpen: !!p.autoOpen,
              secret: v.clear ? "" : v.password ? protect(v.password) : secret,
            };
            eq.catalog.bind(v.s);
            delete cfg.aliases;
            compile(v.s, cfg);
            await configure(cfg);
            globalSave();
            send("setSettings", c, v.s);
            keys.set(c, { s: v.s });
            reply({ sync: v.s });
          }
          if (v.op === "test") {
            if (!compileSafe(v.s, p).length)
              throw Error("사용 가능한 동작 없음");
            eq.catalog.bind(v.s);
            await press(c, v.s, true);
            return {
              msg: "테스트 완료",
            };
          }
          if (v.op === "cancel") {
            runner.cancel();
            return { msg: "대기 작업 취소" };
          }
          if (v.op === "reconnect") {
            for (const d of eq.devices.values())
              await d.atem.destroy().catch(() => {});
            eq.devices.clear();
            eq.p = null;
            await configure({ ...p, secret });
          }
          return {
            p,
            status: { ...(await eq.lists()), logs },
            msg: v.op === "save" ? "저장 완료" : "연결 정보 갱신",
            saved: v.op === "save",
            bound: v.op === "save" ? v.s : undefined,
            auth: !!secret,
          };
        };

        if (v.op === "auto") {
          p = { ...p, autoOpen: !!v.on };
          eq.p = p;
          globalSave();
          reply({ p });
          return;
        }
        if (["native", "select"].includes(v.op)) {
          editor.select(
            {
              context: c,
              settings: v.s || {},
              action,
              handle,
              reply,
              focus: v.op === "native",
            },
            !!p.autoOpen,
          );
          reply({
            p: {
              autoOpen: p.autoOpen,
              obsEnabled: p.obsEnabled,
              devices: p.devices.map((d) => ({ id: d.id })),
            },
            ...(await handle({ op: "light" })),
          });
          return;
        }
        if (v.op === "open") {
          require("./editor-server.cjs").openEditor(
            v.s,
            action,
            async (req) => {
              if (!keys.has(c)) throw Error("버튼을 다시 선택하세요");
              return handle(req);
            },
            (url) => send("openUrl", undefined, { url }),
          );
          return;
        }
        reply(await handle(v));
      }
    } catch (e) {
      if (event === "sendToPlugin") reply({ error: e.message });
      if (event === "keyDown") {
        const k = keys.get(c);
        if (k) k.errorUntil = Date.now() + 1800;
        eq.report(e.message);
        poll();
      }
    }
  };
  setInterval(() => {
    eq.connect();
    poll();
  }, 650);
}
const arg = (name) => process.argv[process.argv.indexOf("-" + name) + 1];
if (require.main === module)
  app(
    new WebSocket("ws://127.0.0.1:" + Number(arg("port"))),
    arg("pluginUUID"),
    arg("registerEvent"),
  );
module.exports = { app, protect };

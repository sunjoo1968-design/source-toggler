const net = require("node:net");
const { Atem } = require("atem-connection");
const { OBSWebSocket } = require("obs-websocket-js/json");
const { setTimeout: sleep } = require("node:timers/promises");
const { assert, num, commands } = require("./engine.cjs");
async function limit(p, ms = 3500) {
  let timer;
  try {
    return await Promise.race([
      p,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("응답 시간 초과")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function pipe(name, request) {
  return new Promise((resolve, reject) => {
    const s = net.createConnection("\\\\.\\pipe\\SunjooAn.SJ" + name + ".v1");
    let buf = "";
    s.setEncoding("utf8");
    s.setTimeout(1700, () => s.destroy(Error("응답 없음")));
    s.on("error", () => reject(Error(name + " 독에서 Stream Deck 연결 확인")));
    s.on("connect", () => s.write(JSON.stringify(request) + "\n"));
    s.on("data", (d) => {
      buf += d;
      if (buf.length > 131072) return s.destroy(Error("응답 크기"));
      if (!buf.includes("\n")) return;
      s.end();
      try {
        const result = JSON.parse(buf);
        assert(
          result.ok !== false && !result.error,
          result.error || name + " 연결 또는 대상 확인",
        );
        resolve(result);
      } catch (e) {
        reject(e);
      }
    });
    s.on("end", () => {
      if (!buf.includes("\n")) reject(Error("연결 종료"));
    });
  });
}
const audio = (a) => pipe("AudioRouter", a);
const ctrl = (a) => pipe("Controller", a);
const { Catalog, nodes } = require("./catalog.cjs");
class Equipment {
  display = new (require("./feedback.cjs").Feedback)(this);
  catalog = new Catalog(this);
  lastError = "OBS 연결 대기";

  devices = new Map();
  async setup(p, password) {
    this.p = p;
    this.password = password;
    for (const [id, d] of this.devices)
      if (d.ip !== p.devices.find((x) => x.id === id)?.ip) {
        this.devices.delete(id);
        await d.atem.destroy().catch(() => {});
      }
    for (const x of p.devices) {
      if (!x.ip || this.devices.has(x.id)) continue;
      assert(net.isIPv4(x.ip), "ATEM IPv4 확인");
      const atem = new Atem({
        disableMultithreaded: true,
        disableExitHandlers: true,
      });
      const d = { atem, ip: x.ip, online: false };
      this.devices.set(x.id, d);
      d.retry = () => {
        if (d.connecting || d.online || this.devices.get(x.id)!==d) return;
        d.connecting=true;
        atem.connect(x.ip).catch(() => {
          if (this.devices.get(x.id)===d && !d.online)
            setTimeout(d.retry, 3500).unref();
        }).finally(()=>{ d.connecting=false; });
      };
      // The ATEM transport owns reconnects after the socket has opened.
      atem.on("connected", () => (d.online = true));
      atem.on("disconnected", () => (d.online = false));
      atem.on("error", () => (d.online = false));
      d.retry();
    }
    if (this.obs) await this.obs.disconnect().catch(() => {});
    this.obs = null;
    this.connect();
  }
  connect() {
    if (Date.now() < this.resumeAfter) return;
    if (this.p?.obsEnabled === false || this.obs || !this.p?.port) return;
    const ws = (this.obs = new OBSWebSocket());

    this.display.bind(ws);
    for (const event of [
      "InputCreated",
      "InputRemoved",
      "InputNameChanged",
      "SceneCreated",
      "SceneRemoved",
      "SceneNameChanged",

      "SceneItemCreated",
      "SceneItemRemoved",
      "SceneItemListReindexed",
      "SourceFilterCreated",
      "SourceFilterRemoved",
      "SourceFilterSettingsChanged",
      "SourceFilterEnableStateChanged",
      "CurrentSceneTransitionChanged",
      "SceneTransitionListChanged",
      "StudioModeStateChanged",
    ])
      ws.on(event, () => {
        if(this.obs!==ws)return;
        this.display.reset();
        this.catalog.invalidate();
      });
    ws.on("CurrentSceneCollectionChanging", () => {
      if (this.obs === ws) {
        this.display.reset();
        this.finishTracking?.();
        clearTimeout(this.resumeTimer);
        this.catalog.switching = true;
        this.catalog.collectionChanged();
      }
    });
    ws.on("CurrentSceneCollectionChanged", (e) => {
      if (this.obs !== ws) return;
      clearTimeout(this.resumeTimer);
      this.catalog.switching = true;
      this.display.reset();
      this.catalog.collectionChanged(e.sceneCollectionName);
      this.resumeTimer = setTimeout(() => {
        if (this.obs !== ws) return;
        this.catalog.switching = false;
        this.catalog.prepare().catch(() => {});
      }, 3000);
    });
    const off = () => {
      if (this.obs === ws && ws.ready) this.lastError = "OBS 연결 끊김";

      if (ws === this.obs) {
        this.display.reset();
        if (this.catalog.switching) this.resumeAfter = Date.now() + 3000;
        this.obs = null;
        this.catalog.collectionChanged();
        this.catalog.switching=false;
      }
    };
    ws.on("ConnectionClosed", off);
    ws.on("ConnectionError", off);
    limit(
      ws.connect(
        "ws://127.0.0.1:" + num(this.p.port, 1, 65535),
        this.password,
        { eventSubscriptions: 1 | 2 | 4 | 8 | 16 | 32 | 128 | 1024 },
      ),
      4500,
    )
      .then(() => {
        if (this.obs === ws) {
          ws.ready = true;
          this.lastError = "";
          this.catalog.switching = false;
          this.catalog.collectionChanged();
          this.catalog.sync().catch(() => {});
        }
      })
      .catch((err) => {
        if (!this.obs || this.obs === ws)
          this.lastError =
            err.code === 4009 || /auth|password/i.test(err.message)
              ? "인증 실패 · 비밀번호 확인"
              : "OBS 서버 및 포트 확인";
        off();
        ws.disconnect().catch(() => {});
      });
  }
  call = (type, data) => {
    assert(this.obs?.ready, "OBS WebSocket 연결 확인");
    assert(!this.catalog.switching, "장면 모음 전환 중");
    const ws = this.obs, generation = this.catalog.generation;
    const current = () => ws === this.obs && generation === this.catalog.generation && !this.catalog.switching;
    if (type === "GetCurrentProgramScene" || type === "GetCurrentPreviewScene") {
      // Share overlapping reads only. Never cache a previous bus across a cut.
      const reads = ws.busReads ||= new Map();
      const key = generation + type;
      if (!reads.has(key)) reads.set(key, limit(ws.call(type, data)).then(result => {
        assert(current(), "장면 모음 변경");
        return result;
      }).finally(() => reads.delete(key)));
      return reads.get(key);
    }
    return limit(ws.call(type, data));
  };
  async vendor(vendorName, requestType, requestData = {}) {
    const { responseData: d } = await this.call("CallVendorRequest", {
      vendorName,
      requestType,
      requestData,
    });
    assert(
      !d?.error && d?.success !== false,
      d?.error || requestType + " 실패",
    );
    return d || {};
  }
  async targets(a,read=this.call) {
    const preview = a.scope === "preview";
    const sceneName =
      a.scope === "named"
        ? assert(a.scene, "장면 선택")
        : (
            await read(
              preview ? "GetCurrentPreviewScene" : "GetCurrentProgramScene",
            )
          )[preview ? "currentPreviewSceneName" : "currentProgramSceneName"];

    if (a.picks?.length && !a.all) {
      const current = await this.catalog.status();
      const tree = nodes(current, { scope: "named", scene: sceneName });
      const items = [];
      for (const x of a.picks) {
        const match = tree
          .filter((y) =>
            a.scope === "named" || x.root === sceneName
              ? y.id === x.id && y.parent === x.parent
              : true,
          )
          .filter((y) => (x.uuid ? y.uuid === x.uuid : y.name === x.name));
        const unique = [
          ...new Map(
            match.map((y) => [JSON.stringify([y.parent, y.id]), y]),
          ).values(),
        ];
        assert(unique.length === 1, "소스 연결 확인 · " + x.name);
        const y = unique[0];
        const fresh = await read(
          current.groups.includes(y.parent)
            ? "GetGroupSceneItemList"
            : "GetSceneItemList",
          { sceneName: y.parent },
        );
        assert(
          fresh.sceneItems.filter((r) => r.sceneItemId === y.id).length === 1,
          "장면 항목 ID 중복 · " + x.name,
        );
        const row = fresh.sceneItems.find(
          (r) =>
            r.sceneItemId === y.id &&
            (x.uuid ? r.sourceUuid === x.uuid : r.sourceName === x.name),
        );
        assert(row, "장면 항목 변경 · " + x.name);
        items.push({
          sceneName: y.parent,
          sceneItemId: y.id,
          enabled: row.sceneItemEnabled,
        });
      }
      return items;
    }
    const items = (
      await read(a.group ? "GetGroupSceneItemList" : "GetSceneItemList", {
        sceneName,
      })
    ).sceneItems;
    const list = a.all
      ? items
      : (a.sources || [a.source]).map((source) => {
          const hit = items.filter(
            (x) =>
              x.sourceName === source &&
              (!a.itemId || x.sceneItemId === +a.itemId),
          );
          assert(hit.length === 1, "소스 또는 항목 ID 확인 " + source);
          return hit[0];
        });
    assert(list.length, "선택 항목 없음");
    return list.map((x) => ({
      sceneName,
      sceneItemId: x.sceneItemId,
      enabled: x.sceneItemEnabled,
    }));
  }
  quick(a, signal) {
    signal.throwIfAborted();
    const matches=(this.catalog.data?.quickBindings||[]).filter(q=>q.name===a.name &&
      (!Number(a.ms)||q.ms===Number(a.ms)||a.refs?.name?.kind==="cut_transition"));
    const supported=a.quickMode==="direct" || (a.restore!==false && a.quickMode!=="legacy");
    if(supported && matches.length===1 && this.transition)throw Error("기존 전환 처리 중");
    if(supported && matches.length===1)
      return this.directQuick(a,matches[0],signal);
    if(supported && matches.length>1)throw Error("빠른 전환 중복 · 시간을 지정하세요");
    if(a.quickMode==="direct" && matches.length!==1)throw Error("빠른 전환 연결 확인 · 다시 동기화");
    return this.compatQuick(a,signal);
  }
  async directQuick(a,q,signal){
    const ws=this.obs, generation=this.catalog.generation, start=Date.now();
    this.finishTracking?.();
    const state={name:a.name,mode:"OBS 직접",elapsed:0,finished:false};
    this.lastQuick=state;
    const end=e=>{
      if(e.transitionName!==a.name)return;
      state.finished=true;state.total=Date.now()-start;cleanup();
    };
    let timer;
    const began=e=>{if(e.transitionName===a.name)state.started=Date.now()-start};
    const cleanup=()=>{
      clearTimeout(timer);ws?.off?.("SceneTransitionEnded",end);ws?.off?.("SceneTransitionStarted",began);
      if(this.finishTracking===cleanup)this.finishTracking=null;
    };
    try{
      const studio=await this.call("GetStudioModeEnabled");
      signal.throwIfAborted();
      assert(studio.studioModeEnabled,"스튜디오 모드 필요");
      assert(ws===this.obs&&generation===this.catalog.generation&&!this.catalog.switching&&!this.catalog.refreshRequired,"장면 모음 변경 중");
      this.finishTracking?.();
      this.finishTracking=cleanup;
      ws.on?.("SceneTransitionStarted",began);
      ws.on?.("SceneTransitionEnded",end);
      timer=setTimeout(cleanup,Math.max(3000,q.ms+1500));timer.unref?.();
      // No retry after dispatch, even when the response is lost.
      await this.call("TriggerHotkeyByName",{hotkeyName:q.key});
    }catch(e){cleanup();state.error=e.message;throw e}
    finally{state.elapsed=Date.now()-start}
  }
  compatQuick(a, signal) {
    signal.throwIfAborted();
    const generation = this.catalog.generation,
      obs = this.obs;
    const signature = JSON.stringify([
      a.name || "",
      a.ms || 0,
      a.restore !== false,
    ]);
    if (this.transition) {
      if (this.pendingQuick) {
        this.pendingQuick.resolve();
        this.pendingQuick = null;
      }
      if (
        signature === this.quickSignature &&
        !this.quickCut &&
        !this.activeSignal?.aborted
      )
        return Promise.resolve();
      return new Promise((resolve, reject) => {
        this.pendingQuick = { a, signal, generation, obs, resolve, reject };
      });
    }
    this.transition = true;
    this.activeSignal = signal;
    this.quickSignature = signature;
    this.quickCut =
      a.refs?.name?.kind === "cut_transition" ||
      ["Cut", "자르기"].includes(a.name);
    return this.performQuick(a, signal).finally(() => {
      this.transition = false;
      this.activeSignal = null;
      const next = this.pendingQuick;
      this.pendingQuick = null;
      if (!next) return;
      if (
        next.signal.aborted ||
        next.generation !== this.catalog.generation ||
        next.obs !== this.obs ||
        this.catalog.switching
      ) {
        next.reject(
          next.signal.reason ||
            new Error("전환 대기 중 장면 모음 또는 연결 변경"),
        );
        return;
      }
      this.quick(next.a, next.signal).then(next.resolve, next.reject);
    });
  }
  async triggerAndWait(current, ms) {
    const ws = this.obs,
      name = current.transitionName;
    const canListen =
      typeof ws?.on === "function" && typeof ws?.off === "function";
    let timer, done;
    const ended = new Promise((resolve) => {
      done = resolve;
    });
    let finished=false;
    const onEnd = (e) => {
      if (e.transitionName === name) { finished=true;done(); }
    };
    if (canListen) ws.on("SceneTransitionEnded", onEnd);
    try {
      const start=Date.now();
      await this.call("TriggerStudioModeTransition");
      const timeout = this.quickCut
        ? 85
        : current.transitionFixed && !ms
          ? 3000
          : Math.max(0, ms || 0) + 120;
      if (canListen) {
        timer = setTimeout(done, timeout);
        await ended;
      } else await sleep(timeout);
      // Delayed media activation can outlive the configured transition.
      if (canListen && !finished && !this.quickCut && this.obs===ws) {
        const until=Date.now()+1800;
        while(!finished && this.obs===ws && Date.now()<until){
          const result=await this.call("GetCurrentSceneTransitionCursor").catch(()=>null);
          if(!result || !(result.transitionCursor>0 && result.transitionCursor<1))break;
          await Promise.race([ended,sleep(25)]);
        }
      }
      this.lastQuick={name,elapsed:Date.now()-start,expected:ms,finished};
    } finally {
      clearTimeout(timer);
      if (canListen) ws.off("SceneTransitionEnded", onEnd);
    }
  }
  async waitTransition(check, signal) {
    const deadline = Date.now() + 2500;
    let delay = 5;
    do {
      signal.throwIfAborted();
      if (await check()) return;
      await sleep(delay, null, { signal });
      delay = Math.min(32, delay * 2);
    } while (Date.now() < deadline);
    throw Error("OBS 전환 상태 확인 시간 초과");
  }
  async performQuick(a, signal) {
    const generation = this.catalog.generation,
      connection = this.obs;
    let before,
      changed = false;
    try {
      assert(
        (await this.call("GetStudioModeEnabled")).studioModeEnabled,
        "스튜디오 모드 필요",
      );
      before = await this.call("GetCurrentSceneTransition");
      signal.throwIfAborted();
      if (a.name && a.name !== before.transitionName) {
        await this.call("SetCurrentSceneTransition", {
          transitionName: a.name,
        });
        changed = true;
      }
      if (changed)
        await this.waitTransition(
          async () =>
            (await this.call("GetCurrentSceneTransition")).transitionName ===
            a.name,
          signal,
        );
      let current = changed
        ? await this.call("GetCurrentSceneTransition")
        : before;
      this.quickCut =
        current.transitionKind === "cut_transition" ||
        this.catalog.data.transitions?.some(
          (t) =>
            t.name === current.transitionName && t.kind === "cut_transition",
        ) ||
        ["Cut", "자르기"].includes(current.transitionName);
      let ms = current.transitionDuration || 0;
      if (a.ms && !current.transitionFixed && +a.ms !== ms) {
        ms = num(a.ms, 50, 20000);
        await this.call("SetCurrentSceneTransitionDuration", {
          transitionDuration: ms,
        });
        changed = true;
      }
      if (
        a.ms &&
        !current.transitionFixed &&
        +a.ms !== current.transitionDuration
      )
        await this.waitTransition(
          async () =>
            (await this.call("GetCurrentSceneTransition"))
              .transitionDuration === ms,
          signal,
        );
      signal.throwIfAborted();
      assert(
        connection === this.obs && generation === this.catalog.generation,
        "장면 모음 또는 연결 변경됨",
      );
      await this.triggerAndWait(current, ms);
    } finally {
      try {
        if (
          connection === this.obs &&
          generation === this.catalog.generation &&
          changed &&
          a.restore !== false
        ) {
          const now = await this.call("GetCurrentSceneTransition");
          if (now.transitionName === (a.name || before.transitionName)) {
            const cleanup = new AbortController().signal;
            if (now.transitionName !== before.transitionName) {
              await this.call("SetCurrentSceneTransition", {
                transitionName: before.transitionName,
              });
              await this.waitTransition(
                async () =>
                  (await this.call("GetCurrentSceneTransition"))
                    .transitionName === before.transitionName,
                cleanup,
              );
            }
            if (
              !before.transitionFixed &&
              before.transitionDuration &&
              (await this.call("GetCurrentSceneTransition"))
                .transitionDuration !== before.transitionDuration
            ) {
              await this.call("SetCurrentSceneTransitionDuration", {
                transitionDuration: before.transitionDuration,
              });
              await this.waitTransition(
                async () =>
                  (await this.call("GetCurrentSceneTransition"))
                    .transitionDuration === before.transitionDuration,
                cleanup,
              );
            }
          }
        }
      } catch (err) {
        this.report?.("전환 설정 복원 실패 · " + err.message);
      }
    }
  }
  async until(check, signal) {
    for (let n = 0; n < 25; n++) {
      signal.throwIfAborted();
      if (await check()) return;
      await sleep(100, null, { signal });
    }
    throw Error("상태 확인 시간 초과");
  }
  async atem(a, signal) {
    const d = this.devices.get(a.device || "1");
    if (!d?.online && this.p.offline === "skip") return;
    if (this.p.offline === "retry")
      for (let i = 0; i < 15 && !d?.online; i++)
        await sleep(200, null, { signal });
    assert(d?.online, "ATEM 연결 확인");
    const at = d.atem,
      b = num(a.bank || 1, 1, 16) - 1,
      i = num(a.input ?? 2, 0, 65535);
    const idx = num(a.macro || 1, 1, 65536) - 1;
    const ops = {
      pgm: () => at.changeProgramInput(i, b),
      pvw: () => at.changePreviewInput(i, b),
      macro: () => {
        assert(at.state.macro.macroProperties[idx]?.isUsed, "매크로 없음");
        d.macroLocks ??= new Map();
        const previous=d.macroLocks.get(idx);
        const player=at.state.macro.macroPlayer;
        if(previous?.pending)return previous.pending;
        if(previous && Date.now()-previous.time<300)return;
        if(player?.isRunning && player.macroIndex===idx)return;
        const ticket={time:Date.now()};
        d.macroLocks.set(idx,ticket);
        ticket.pending=Promise.resolve().then(()=>at.macroRun(idx))
          .finally(()=>{ ticket.pending=null;ticket.time=Date.now(); });
        return ticket.pending;
      },
      stop: () => at.macroStop(),
      cut: () => at.cut(b),
      auto: () => at.autoTransition(b),
      aux: () => at.setAuxSource(i, b),
      dsk: () =>
        at.setDownstreamKeyOnAir(!at.state.video.downstreamKeyers[b]?.onAir, b),
    };
    await limit(assert(ops[a.op], "ATEM 기능 선택")());
    if (a.confirm && ["pgm", "pvw"].includes(a.op))
      await this.until(
        () =>
          at.state?.video.mixEffects[b]?.[
            a.op === "pgm" ? "programInput" : "previewInput"
          ] === i,
        signal,
      );
  }
  async execute(a, signal) {
    const inputName = a.source;
    switch (a.type) {
      case "camera": {
        const sent = await Promise.allSettled(commands(a).map(ctrl));
        const bad = sent.find((x) => x.status === "rejected");
        if (bad) throw bad.reason;
        if (a.confirm)
          await this.until(async () => {
            const st = await ctrl({ action: "status" });
            return commands(a).every((cmd) => {
              if (cmd.action !== "select")
                return st.mode === cmd.action.toUpperCase();
              const banks = st.banks.filter((b) =>
                cmd.me
                  ? b.me === cmd.me
                  : cmd.group === "all" || cmd.group === b.group,
              );
              return (
                banks.length && banks.every((b) => b.camera === cmd.camera)
              );
            });
          }, signal);
        return;
      }
      case "atem":
        return this.atem(a, signal);
      case "mic":
        return audio({ source: a.source, op: "mic", mode: a.mode || "toggle" });
      case "transition":
        return this.quick(a, signal);
      case "scene":
        return this.call(
          a.preview ? "SetCurrentPreviewScene" : "SetCurrentProgramScene",
          { sceneName: a.scene },
        );
      case "visible":
        return Promise.all(
          (await this.targets(a)).map(({ enabled, ...item }) => {
            signal.throwIfAborted();
            return this.call("SetSceneItemEnabled", {
              ...item,
              sceneItemEnabled: a.op === "toggle" ? !enabled : a.op === "show",
            });
          }),
        );
      case "mute":
        return this.call(
          a.op === "toggle" ? "ToggleInputMute" : "SetInputMute",
          { inputName, inputMuted: a.op === "on" },
        );
      case "media": {
        if (a.op === "TOGGLE" || a.op === "PLAY_STOP") {
          const x = await this.call("GetMediaInputStatus", { inputName });
          signal.throwIfAborted();
          return this.call("TriggerMediaInputAction", {
            inputName,
            mediaAction:
              "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_" +
              (x.mediaState === "OBS_MEDIA_STATE_PLAYING"
                ? (a.op === "PLAY_STOP" ? "STOP" : "PAUSE")
                : x.mediaState === "OBS_MEDIA_STATE_PAUSED"
                  ? "PLAY"
                  : "RESTART"),
          });
        }
        if (a.op === "loop") {
          const { inputSettings } = await this.call("GetInputSettings", {
            inputName,
          });
          signal.throwIfAborted();
          return this.call("SetInputSettings", {
            inputName,
            overlay: true,
            inputSettings: { looping: !inputSettings.looping },
          });
        }
        return this.call("TriggerMediaInputAction", {
          inputName,
          mediaAction: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_" + a.op,
        });
      }
      case "live": {
        if (a.hotkey) {
          assert(
            a.hotkey.toLowerCase().includes("livecg"),
            "LiveCG 단축키만 사용하세요",
          );
          return this.call("TriggerHotkeyByName", { hotkeyName: a.hotkey });
        }
        return this.vendor("obs-browser", "emit_event", {
          event_name: "LiveCGControl",
          event_data: {
            command: a.op,
            target: a.source || "all",
            onProgram: true,
          },
        });
      }
      case "dsk": {
        if (["toggle", "on"].includes(a.op)) {
          assert(a.scene, "DSK 장면 선택");
          const list = await this.vendor("downstream-keyer", "get_downstream_keyers", { view_name: a.view || "" });
          signal.throwIfAborted();
          const target = require("./dsk.cjs").overlayChannel(list, a);
          assert(target, "DSK 오버레이 없음 · " + a.scene);
          a = { ...a, name: target.name };
        }
        const req = (op, opts = {}) =>
          this.vendor("downstream-keyer", op, {
            dsk_name: a.name,
            view_name: a.view || "",
            ...opts,
          });
        if (a.op === "tie") return req("dsk_set_tie", { tie: !!a.tie });
        if (a.op === "effect")
          return req("dsk_set_transition", {
            transition: a.effect,
            transition_duration: +a.ms,
            transition_type: a.side,
          });
        if (a.op === "clear") {
          const list = (await req("get_downstream_keyers")).downstream_keyers;
          assert(list?.length, "DSK 목록 없음");
          return Promise.all(
            list.map((d) =>
              req("dsk_select_scene", {
                dsk_name: assert(d.name, "DSK 이름"),
                scene: "",
              }),
            ),
          );
        }
        if (["toggle", "off", "on"].includes(a.op) && a.fade !== false) {
          if (a.op !== "off") assert(a.scene, "DSK 장면 선택");
          const key = JSON.stringify([a.view || "", a.name]);
          this.dskQueue ??= new Map();
          const pending = this.dskQueue.get(key) || Promise.resolve();
          const work = pending
            .catch(() => {})
            .then(async () => {
              signal.throwIfAborted();
              const hide =
                a.op === "off" ||
                (a.op === "toggle" &&
                  (await req("dsk_get_scene")).scene === a.scene);
              const transitions =
                (await this.call("GetSceneTransitionList")).transitions || [];
              const fade =
                transitions.find(
                  (t) => t.transitionKind === "fade_transition",
                ) ||
                transitions.find((t) =>
                  ["Fade", "서서히 사라지기"].includes(t.transitionName),
                );
              assert(fade, "OBS 페이드 전환 확인");
              const duration = num(a.ms || 300, 50, 20000);
              signal.throwIfAborted();
              await req("dsk_set_transition", {
                transition: fade.transitionName,
                transition_type: hide ? "hide" : "show",
                transition_duration: duration,
              });
              signal.throwIfAborted();
              await req("dsk_select_scene", { scene: hide ? "" : a.scene });
              return duration;
            });
          // Keep the channel occupied until the previous fade has finished.
          const gate = work.then(
            (ms) => sleep(ms + 65),
            () => {},
          );
          this.dskQueue.set(key, gate);
          gate.then(() => {
            if (this.dskQueue.get(key) === gate) this.dskQueue.delete(key);
          });
          return work;
        }
        const hide =
          a.op === "off" ||
          (a.op === "toggle" && (await req("dsk_get_scene")).scene === a.scene);
        signal.throwIfAborted();
        return req("dsk_select_scene", {
          scene: hide ? "" : assert(a.scene, "DSK 장면 선택"),
        });
      }
      default:
        throw Error("동작 확인");
    }
  }
  async lists(force = false) {
    const r = {
      lastQuick:this.lastQuick,
      quickBindings:this.catalog.data?.quickBindings||[],
      obs: !!this.obs?.ready,
      devices: {},
      audio:
        this.p?.obsEnabled === false
          ? null
          : await audio({ op: "list" }).catch(() => null),
      controller:
        this.p?.obsEnabled === false
          ? null
          : await ctrl({ action: "status" }).catch(() => null),
    };
    for (const [id, d] of this.devices) {
      const s = d.online && d.atem.state;
      r.devices[id] = {
        online: d.online,
        inputs: Object.values(s?.inputs || {}).map((x) => [
          x.inputId,
          x.longName,
        ]),
        macros: (s?.macro?.macroProperties || []).flatMap((m, i) =>
          m?.isUsed ? [[i + 1, m.name]] : [],
        ),
        banks: s?.video?.mixEffects?.map((b) => [
          b?.programInput,
          b?.previewInput,
        ]),
        player: s?.macro?.macroPlayer,
      };
    }
    if (this.p?.obsEnabled === false) return r;
    return Object.assign(r, await this.catalog.status(force));
  }
}
module.exports = { Equipment, ctrl, audio, pipe };

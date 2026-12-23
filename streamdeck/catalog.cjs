// SJ-Controller Pro · SunjooAn 2.2.6
const fs = require("node:fs"),
  path = require("node:path");
const cacheRoot =
  process.env.SJ_CATALOG_DIR ||
  path.join(
    process.env.LOCALAPPDATA || require("os").homedir(),
    "SunjooAn",
    "SJControllerPro",
  );
// Only map saved local quick transitions when the live registration set agrees.
async function quickBindings(collection, keys, transitions) {
  if (!collection || !keys?.length) return [];
  const registered = new Set(keys.filter(k=>/^OBSBasic\.QuickTransition\.\d+$/.test(k)));
  if (!registered.size) return [];
  const dir=process.env.SJ_OBS_SCENES || path.join(process.env.APPDATA||"", "obs-studio","basic","scenes");
  try {
    const cfg=await fs.promises.readFile(path.resolve(dir,"../../user.ini"),"utf8").catch(()=>"");
    const active=cfg.match(/^SceneCollectionFile=(.+)$/m)?.[1]?.trim();
    // user.ini can lag behind CurrentSceneCollectionChanged. Verify the name inside the file.
    const prefer=[active?.replace(/\.json$/i,"")+".json",collection+".json",collection.replaceAll(" ","_")+".json"];
    const files=(await fs.promises.readdir(dir,{withFileTypes:true})).filter(f=>f.isFile()&&f.name.endsWith(".json"));
    const rank=f=>prefer.includes(f.name)?prefer.indexOf(f.name):10;
    files.sort((a,b)=>rank(a)-rank(b));
    let saved;
    for(const f of files){
      const file=path.join(dir,f.name);
      try{
        if((await fs.promises.stat(file)).size>32*1024*1024)continue;
        const obj=JSON.parse((await fs.promises.readFile(file,"utf8")).replace(/^\uFEFF/,""));
        if(obj.name===collection){saved=obj;break;}
      }catch{}
    }
    if(!saved)return [];
    const rows=saved.quick_transitions;
    if(saved.name!==collection||!Array.isArray(rows)||registered.size!==rows.length)return [];
    const result=[];
    for(const q of rows){
      const key="OBSBasic.QuickTransition."+q.id;
      if(!Number.isSafeInteger(q.id)||!registered.delete(key))return [];
      if(q.fade_to_black||!transitions.some(t=>t.name===q.name))continue;
      result.push({key,name:q.name,ms:q.duration});
    }
    return result;
  } catch {return []}
}
async function pool(list, fn) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, list.length) }, async () => {
      while (next < list.length) await fn(list[next++]);
    }),
  );
}
const byName = (list, n) => list?.find((x) => x.name === n);
function nodes(d, a) {
  let root =
    a.scope === "named"
      ? a.scene
      : a.scope === "preview"
        ? d.preview
        : d.program;
  if (!root) return [];
  const out = [];
  function walk(name, depth, visited) {
    if (depth > 20 || visited.has(name)) return;
    const seen = new Set(visited);
    seen.add(name);
    for (const it of d.tree?.[name] || []) {
      out.push({ ...it, parent: name, depth });
      if (it.container) walk(it.name, depth + 1, seen);
    }
  }
  walk(root, 0, new Set());
  return out;
}
// Read only the saved ME assignments of the active local collection. Do not cache scene JSON.
async function bankNames(d, eq) {
  const rows = [...d.inputRows, ...d.sceneRows];
  const byId = new Map(rows.map((x) => [x.id, x.name]));
  const mix = d.inputRows.filter((x) => x.kind === "camera_mix_hybrid_output");
  const result = {};
  if (!mix.length) return result;
  const dir =
    process.env.SJ_OBS_SCENES ||
    path.join(process.env.APPDATA || "", "obs-studio", "basic", "scenes");
  try {
    let cfg = "";
    try {
      cfg = await fs.promises.readFile(
        path.resolve(dir, "../../user.ini"),
        "utf8",
      );
    } catch {}
    const savedName = cfg.match(/^SceneCollectionFile=(.+)$/m)?.[1]?.trim();
    const candidates = new Set([
      savedName,
      savedName && !savedName.endsWith(".json") ? savedName + ".json" : "",
      d.collection + ".json",
      d.collection.replaceAll(" ", "_") + ".json",
    ]);
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries.filter(
      (x) => x.isFile() && x.name.endsWith(".json") && candidates.has(x.name),
    )) {
      const file = path.join(dir, entry.name);
      if ((await fs.promises.stat(file)).size > 32 * 1024 * 1024) continue;
      const text = await fs.promises.readFile(file, "utf8");
      if (
        !text.includes("sj_controller_native_v1") ||
        !mix.some((x) => text.includes(x.id))
      )
        continue;
      const saved = JSON.parse(text.replace(/^\uFEFF/, ""));
      if (saved.name !== d.collection) continue;
      const banks = saved.modules?.sj_controller_native_v1?.banks || [];
      for (const [i, b] of banks.entries()) {
        if (
          !byId.has(b.outputId) &&
          !byId.has(b.wrapperId) &&
          !byId.has(b.managerId)
        )
          continue;
        result[i + 1] = {
          label: b.label || "ME" + (i + 1),
          sources: (b.cams || []).map(
            (c) =>
              rows.find((x) => x.id === c.id) ||
              rows.find((x) => x.id === c.ref) ||
              null,
          ),
          cameras: (b.cams || []).map(
            (c) => c.alias || byId.get(c.id) || byId.get(c.ref) || "",
          ),
        };
      }
      break;
    }
  } catch {}
  if (!result[1])
    for (const x of mix) {
      try {
        const opts = (await eq.call("GetInputSettings", { inputName: x.name }))
          .inputSettings;
        if (opts.sources?.length) {
          result[1] = {
            label: "ME1",
            cameras: opts.sources.map((x) => x.value),
          };
          break;
        }
      } catch {}
    }
  return result;
}
class Catalog {
  rev = 0;
  dirty = true;
  epoch = 0;
  last = 0;
  thumbs = new Map();
  constructor(eq) {
    this.eq = eq;
    this.data = {};
  }
  file() {
    return path.join(
      cacheRoot,
      "obs-" + Number(this.eq.p?.port || 4455) + ".json",
    );
  }
  init() {
    const file = this.file();
    if (file === this.filename) return;
    this.filename = file;
    this.data = {};
    this.last = 0;
    this.thumbs.clear();
    this.invalidate();
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      if (data.format === 2) this.data = {...data,quickBindings:[]};
    } catch {}
  }
  invalidate() {
    this.dirty = true;
    this.epoch++;
  }
  generation = 0;
  collectionChanged(name) {
    this.generation++;
    this.data.quickBindings=[];
    this.expected = name;
    this.refreshRequired = true;
    this.last = 0;
    this.invalidate();
    this.thumbs.clear();
  }
  async prepare() {
    if (!this.eq.obs?.ready) return;
    for (let i = 0; i < 4; i++) {
      if (!this.switching) {
        if (this.refreshRequired || this.dirty) await this.sync();
        if (!this.refreshRequired && !this.switching) return;
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    throw Error("장면 모음 변경 중 · 동기화 확인");
  }
  async sync(force = false) {
    this.init();
    if (!this.eq.obs?.ready || this.switching) return;
    while (this.pending) {
      await this.pending;
      if (!force) return;
    }
    if (!force && !this.dirty && Date.now() - this.last < 30000) return;
    if (!force && !this.refreshRequired && Date.now() - this.last < 450) return;
    this.pending = this.collect(force)
      .catch((e) => {
        this.errors = ["목록 확인 · " + e.message];
        this.dirty = true;
      })
      .finally(() => {
        this.pending = null;
      });
    await this.pending;
  }
  async collect(force=false) {
    const eq = this.eq,
      ws = eq.obs,
      epoch = this.epoch,
      generation = this.generation;
    const errors = [];
    this.last = Date.now();
    const get = async (op, args) => {
      try {
        return await eq.call(op, args);
      } catch (e) {
        if (errors.length < 5) errors.push(op + " · " + e.message);
        return null;
      }
    };
    const [sc, ins, tr, gs, col, hk, ds] = await Promise.all([
      get("GetSceneList"),
      get("GetInputList"),
      get("GetSceneTransitionList"),
      get("GetGroupList"),
      get("GetSceneCollectionList"),
      get("GetHotkeyList"),
      eq.vendor("downstream-keyer", "get_downstream_keyers").catch(() => null),
    ]);
    if (ws !== eq.obs) return;
    const d = {
      format: 2,
      collection: col?.currentSceneCollectionName,
      program: sc?.currentProgramSceneName,
      preview: sc?.currentPreviewSceneName,
      sceneRows: (sc?.scenes || []).map((x) => ({
        name: x.sceneName,
        id: x.sceneUuid,
      })),
      groups: gs?.groups || [],
      tree: Object.create(null),
      hotkeys: (hk?.hotkeys || []).filter((n) => /livecg/i.test(n)),
      dsk: ds?.downstream_keyers?.map((k) => ({
        name: k.name,
        scenes: k.scenes?.map((s) => s.name).filter(Boolean) || [],
      })),
      inputRows: (ins?.inputs || []).map((x) => ({
        name: x.inputName,
        id: x.inputUuid,
        kind: x.unversionedInputKind || x.inputKind,
        audio: !!(x.inputKindCaps & 2),
      })),
      transitions: (tr?.transitions || []).map((x) => ({
        name: x.transitionName,
        id: x.transitionUuid,
        fixed: x.transitionFixed,
        kind: x.transitionKind,
      })),
    };
    d.scenes = d.sceneRows.map((x) => x.name);
    if(generation!==this.generation||ws!==eq.obs||this.switching)return;
    const bindingKey=JSON.stringify([generation,d.collection,hk?.hotkeys,d.transitions]);
    if(force||this.refreshRequired||this.bindingKey!==bindingKey||(!this.bindingRows?.length && Date.now()-(this.bindingAt||0)>5000)){
      const rows=await quickBindings(d.collection,hk?.hotkeys,d.transitions);
      if(generation!==this.generation||ws!==eq.obs||this.switching)return;
      this.bindingAt=Date.now();this.bindingRows=rows;this.bindingKey=bindingKey;
    }
    d.quickBindings=this.bindingRows;
    d.effects = d.transitions.map((x) => x.name);
    for (const x of d.inputRows.filter((x) =>
      /wasapi|dshow|coreaudio|alsa|pulse|av_capture/.test(x.kind),
    )) {
      try {
        const { inputSettings: o } = await eq.call("GetInputSettings", {
          inputName: x.name,
        });
        const id =
          o.video_device_id ||
          o.device_id ||
          o.audio_device_id ||
          o.device_hash;
        if (id && id !== "default")
          x.device = require("node:crypto")
            .createHash("sha256")
            .update(x.kind + "|" + id)
            .digest("hex");
      } catch {}
    }
    d.inputs = d.inputRows.map((x) => x.name);
    d.media = d.inputRows.filter((x) =>
      ["ffmpeg_source", "vlc_source"].includes(x.kind),
    );
    d.keyers = d.dsk?.map((x) => x.name) || [];
    await pool([...d.scenes, ...d.groups, ...d.media], async (item) => {
      if (ws !== eq.obs) return;
      if (typeof item === "string") {
        const res = await get(
          d.groups.includes(item)
            ? "GetGroupSceneItemList"
            : "GetSceneItemList",
          { sceneName: item },
        );
        d.tree[item] = (res?.sceneItems || []).map((x) => ({
          id: x.sceneItemId,
          uuid: x.sourceUuid,
          kind:
            x.inputKind ||
            byName(d.inputRows, x.sourceName)?.kind ||
            x.sourceType,
          name: x.sourceName,
          on: x.sceneItemEnabled,
          group: !!x.isGroup,
          container: !!x.isGroup || d.scenes.includes(x.sourceName),
        }));
      } else {
        const res = await get("GetSourceFilterList", { sourceName: item.name });
        const f = res?.filters?.find(
          (x) => x.filterKind === "sunjoo_media_cue_control",
        );
        if (f)
          item.cue = {
            enabled: f.filterEnabled,
            start: +f.filterSettings?.in_seconds || 0,
            end: +f.filterSettings?.out_seconds || 0,
          };
      }
    });
    if (ws !== eq.obs) return;
    for (const items of Object.values(d.tree))
      for (const x of items)
        if (x.group && x.uuid && !byName(d.sceneRows, x.name))
          d.sceneRows.push({ id: x.uuid, name: x.name });
    d.banks = await bankNames(d, eq);
    if (ws !== eq.obs) return;
    if (generation !== this.generation || this.switching) return;
    if (
      this.refreshRequired &&
      (!d.collection ||
        !sc ||
        !ins ||
        !tr?.transitions?.length ||
        (this.expected && this.expected !== d.collection))
    ) {
      this.dirty = true;
      return;
    }
    this.refreshRequired = false;
    this.expected = undefined;
    this.errors = errors;
    this.dirty = this.epoch !== epoch || !!errors.length;
    if (!sc || !ins || !tr) {
      if (!this.data.time || this.data.collection !== d.collection)
        this.data = d;
      else this.errors.push("이전 목록 표시 중");
      return;
    }
    if (this.data.collection !== d.collection) this.thumbs.clear();
    this.data = { ...d, time: Date.now() };
    this.rev++;
    if (!errors.length)
      try {
        fs.mkdirSync(cacheRoot, { recursive: true });
        const file = this.file(),
          tmp = file + "." + process.pid + ".tmp";
        fs.writeFileSync(tmp, JSON.stringify(this.data));
        fs.renameSync(tmp, file);
      } catch {
        this.errors.push("로컬 캐시 저장 실패");
      }
  }
  async status(force = false) {
    await this.sync(force);
    return {
      ...this.data,
      issues: this.errors || [],
      offline: !this.eq.obs?.ready,
      connection: this.eq.lastError,
      version: this.rev,
    };
  }
  bind(s) {
    const d = this.data;
    for (const a of s.steps || []) {
      if (a.type === "camera" && a.target === "me" && !a.mapId) {
        a.cameraRefs ??= {};
        for (const [m, n] of Object.entries(a.mes || {})) {
          const bank = d.banks?.[m],
            item = bank?.sources?.[n - 1],
            alias = bank?.cameras?.[n - 1];
          if (a.cameraRefs[m]?.slot !== n && (item || alias))
            a.cameraRefs[m] = {
              ...item,
              slot: n,
              alias,
              collection: d.collection,
            };
        }
      }
      if (!a.refs) a.refs = {};
      for (const [k, rows] of fields(d, a)) {
        if (a.refs[k]?.name !== a[k]) delete a.refs[k];
        const hit = byName(rows, a[k]);
        if (hit?.id && a.refs[k]?.id === hit.id)
          Object.assign(a.refs[k], {
            kind: hit.kind,
            device: hit.device,
            collection: d.collection,
          });
        if (hit?.id && !a.refs[k])
          a.refs[k] = {
            id: hit.id,
            name: a[k],
            kind: hit.kind,
            device: hit.device,
            collection: d.collection,
          };
      }
      if (
        a.type === "visible" &&
        !a.all &&
        !a.picks?.length &&
        a.scope === "named" &&
        a.sources?.length
      ) {
        const matches = a.sources.map((n) =>
          nodes(d, a).filter(
            (x) =>
              !x.depth && x.name === n && (!a.itemId || x.id === +a.itemId),
          ),
        );
        if (matches.every((x) => x.length === 1))
          a.picks = matches.map(([x]) => ({
            ...x,
            parentId: byName(d.sceneRows, x.parent)?.id,
          }));
      }
    }
  }
  resolve(a, strict = true) {
    const d = this.data,
      b = { ...a };
    const match = (rows, ref) => {
      for (const key of ["id", "device"]) {
        if (!ref[key]) continue;
        const hits = rows.filter((x) => x?.[key] === ref[key]);
        if (hits.length === 1) return hits[0];
        if (hits.length > 1 && key === "id")
          throw Error("중복 입력 · " + ref.name);
      }
      const hits = rows.filter(
        (x) => x && x.name === ref.name && (!ref.kind || x.kind === ref.kind),
      );
      if (hits.length === 1) return hits[0];
    };
    if (a.type === "camera" && a.target === "me" && a.cameraRefs) {
      b.mes = { ...a.mes };
      for (const [m, n] of Object.entries(b.mes)) {
        const ref = a.cameraRefs[m],
          bank = d.banks?.[m];
        if (
          !ref ||
          ref.slot !== n ||
          (ref.collection === d.collection && bank?.sources?.[n-1]?.id === ref.id && !!ref.id) ||
          !d.collection
        )
          continue;
        if(!bank && ref.collection===d.collection)continue;
        const items = bank?.sources || [],
          hit = match(items, ref);
        const slots = (bank?.cameras || []).flatMap((v, i) =>
          v && v === ref.alias ? [i] : [],
        );
        if (hit) b.mes[m] = items.indexOf(hit) + 1;
        else if (slots.length === 1) b.mes[m] = slots[0] + 1;
        else if (strict) throw Error("ME" + m + " 카메라 연결 확인");
      }
    }

    const lookup = (rows, id, name, kind) => {
      if (!id) return name;
      const x = rows?.find((z) => z.id === id);
      if (x) return x.name;
      const matches = (rows || []).filter(
        (r) => r.name === name && (!kind || r.kind === kind),
      );
      if (matches.length === 1) return matches[0].name;
      if (strict && this.eq.obs?.ready && d.time)
        throw Error("연결 확인 · " + name);
      return name;
    };
    for (const [k, rows] of fields(d, a)) {
      const ref = a.refs?.[k];
      if (ref && ref.name === a[k]) {
        if (
          k === "source" &&
          ["mute", "mic"].includes(a.type) &&
          d.collection &&
          !rows?.some((r) => r.id === ref.id)
        ) {
          const hit = match(rows || [], ref);
          if (hit) {
            b[k] = hit.name;
            continue;
          }
        }
        b[k] = lookup(rows, ref.id, a[k], ref.kind);
      }
    }
    if (a.picks?.length && d.tree) {
      const tree = nodes(d, b);
      b.picks = a.picks.map((x) => {
        const fixed =
          a.scope === "named" ||
          x.root === (a.scope === "preview" ? d.preview : d.program);
        const parent =
          d.sceneRows?.find((r) => r.id === x.parentId)?.name || x.parent;
        const candidates = tree.filter((y) => !fixed || y.parent === parent);
        const byUuid = candidates.filter((y) => x.uuid && y.uuid === x.uuid);
        const original = byUuid.find((y) => fixed && y.id === x.id);
        const hits = byUuid.length
          ? byUuid
          : candidates.filter(
              (y) => y.name === x.name && (!x.kind || y.kind === x.kind),
            );
        const hit = original || (hits.length === 1 && hits[0]);
        if (!hit) {
          if (strict && this.eq.obs?.ready && d.time)
            throw Error("소스 연결 확인 · " + x.name);
          return x;
        }
        return { ...x, ...hit, parentId: byName(d.sceneRows, hit.parent)?.id };
      });
    }
    return b;
  }
  check(settings) {
    const issues = [],
      d = this.data;
    for (const raw of settings.steps || []) {
      if (raw.enabled === false) continue;
      try {
        const a = this.resolve(raw);
        for (const [k, rows] of fields(d, a))
          if (a[k] && !byName(rows, a[k])) issues.push("누락 · " + a[k]);
        if (a.type === "visible" && !a.all) {
          const list = nodes(d, a);
          if (a.picks?.length) {
            for (const x of a.picks)
              if (
                !list.some(
                  (y) =>
                    ((a.scope !== "named" && x.root !== y.root) ||
                      (y.parent === x.parent && y.id === x.id)) &&
                    (!x.uuid || y.uuid === x.uuid),
                )
              )
                issues.push("장면 항목 · " + x.name);
          } else
            for (const n of a.sources || [])
              if (!n || !list.some((y) => y.name === n))
                issues.push("소스 · " + (n || "미지정"));
        }
        if (
          a.type === "media" &&
          a.onlyCue &&
          !byName(d.media, a.source)?.cue?.enabled
        )
          issues.push("Media Cue 필터 확인");
        if (
          a.type === "dsk" &&
          (!d.dsk || (["toggle", "on"].includes(a.op)
            ? !d.dsk.some(k => k.scenes.includes(a.scene))
            : a.op !== "clear" && !d.keyers.includes(a.name)))
        )
          issues.push("DSK · " + (a.scene || a.name));
        if (
          ["media", "mic", "mute"].includes(a.type) &&
          !a.source &&
          a.op !== "preset"
        )
          issues.push("입력 미지정");
        if (a.type === "scene" && !a.scene) issues.push("장면 미지정");
        if (a.type === "live" && a.hotkey && !d.hotkeys?.includes(a.hotkey))
          issues.push("LiveCG 단축키 확인");
        if (
          a.type === "visible" &&
          !a.all &&
          !a.picks?.length &&
          !a.sources?.some(Boolean)
        )
          issues.push("소스 미지정");
      } catch (e) {
        issues.push(e.message);
      }
    }
    return issues;
  }
  async image(source, width = 320) {
    const key = source + ":" + width,
      hit = this.thumbs.get(key);
    if (hit && Date.now() - hit.t < (width === 144 ? 3500 : 900))
      return hit.value;
    const value = (
      await this.eq.call("GetSourceScreenshot", {
        sourceName: source,
        imageFormat: "jpg",
        imageWidth: width,
        imageCompressionQuality: 68,
      })
    ).imageData;
    if (this.thumbs.size >= 60)
      this.thumbs.delete(this.thumbs.keys().next().value);
    this.thumbs.set(key, { value, t: Date.now() });
    return value;
  }
}
function fields(d, a) {
  const list = [];
  if (
    ["scene", "dsk"].includes(a.type) ||
    (a.type === "visible" && a.scope === "named") ||
    (a.type === "media" && a.scope === "named")
  )
    list.push(["scene", d.sceneRows]);
  if (a.type === "transition") list.push(["name", d.transitions]);
  if (a.type === "dsk" && a.op === "effect")
    list.push(["effect", d.transitions]);
  if (
    ["mic", "mute", "media", "live"].includes(a.type) &&
    a.op !== "preset"
  )
    list.push(["source", a.type === "media" ? d.media : d.inputRows]);
  return list;
}
module.exports = { Catalog, nodes, quickBindings };

"use strict";
const root = document.querySelector("#root"),
  clone = (x) => JSON.parse(JSON.stringify(x)),
  range = (n) => Array.from({ length: n }, (_, i) => i + 1);
const names = {
  camera: "OBS · 카메라",
  atem: "ATEM",
  scene: "OBS 장면",
  visible: "소스 표시",
  transition: "빠른 화면 전환",
  mic: "마이크 모니터",
  audio: "오디오 라우터",
  mute: "음소거",
  live: "LiveCG",
  dsk: "SJ-DSK",
  media: "Media Cue",

  wait: "대기 시간",
  cancel: "전체 대기 취소",
};
let copiedLook = null,
  styleOpen = false;
function styleControls(section, refresh) {
  const box = fold(section, "버튼 스타일");
  box.open = styleOpen;
  box.ontoggle = () => {
    if (box.isConnected) styleOpen = box.open;
  };
  const row = div(box, "row styleControls");
  const style = KeyLook.resolve(s);
  const apply = (patch) => {
    s.appearance = { ...s.appearance, ...patch };
    change();
    refresh();
  };
  for (const [key, name] of [
    ["background", "배경색"],
    ["border", "테두리색"],
    ["text", "글자색"],
  ]) {
    const label = el("label", row, name),
      color = el("input", label);
    color.type = "color";
    color.dataset.style = key;
    color.value = style[key] || "#282f3b";
    color.oninput = () => apply({ [key]: color.value });
  }
  const label = el("label", row, "글꼴 크기"),
    size = el("select", label);
  size.dataset.style = "size";
  size.add(new Option("자동 · 기본", "0"));
  for (let n = 8; n <= 22; n++) size.add(new Option(n + " pt", String(n)));
  size.value = String(style.size);
  size.onchange = () => apply({ size: +size.value });
  const alignRow = div(box, "row alignment");
  for (const [axis, label, values] of [
    [
      "hAlign",
      "가로",
      [
        ["left", "왼쪽"],
        ["center", "가운데"],
        ["right", "오른쪽"],
      ],
    ],
    [
      "vAlign",
      "세로",
      [
        ["top", "위쪽"],
        ["middle", "중앙"],
        ["bottom", "아래쪽"],
      ],
    ],
  ]) {
    const group = div(alignRow, "alignGroup");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", label + " 정렬");
    el("span", group, label);
    for (const [index, [value, name]] of values.entries()) {
      const button = btn(
        group,
        "",
        () => {
          apply({ [axis]: value });
          for (const b of group.querySelectorAll("button"))
            b.setAttribute("aria-pressed", String(b === button));
        },
        "alignBtn",
      );
      button.dataset.align = value;
      button.title = name + " 정렬";
      button.setAttribute("aria-label", button.title);
      button.setAttribute("aria-pressed", String(style[axis] === value));
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      const line = (x, y, w, h) => {
        const rect = document.createElementNS(svg.namespaceURI, "rect");
        for (const [k, v] of Object.entries({
          x,
          y,
          width: w,
          height: h,
          rx: 1,
        }))
          rect.setAttribute(k, v);
        svg.append(rect);
      };
      if (axis === "hAlign")
        [18, 12, 18, 10].forEach((w, i) =>
          line(3 + (index * (18 - w)) / 2, 4 + 5 * i, w, 2),
        );
      else {
        line(3, [3, 11, 19][index], 18, 2);
        for (const side of index === 1 ? [-1, 1] : [index === 0 ? 1 : -1]) {
          const end = [7, 12, 17][index] + (index === 1 ? side * 3 : 0);
          line(11, side === 1 ? end : end - 7, 2, 7);
          const path = document.createElementNS(svg.namespaceURI, "path");
          path.setAttribute(
            "d",
            "M7 " +
              (end + side * 4) +
              " L12 " +
              end +
              " L17 " +
              (end + side * 4) +
              "Z",
          );
          svg.append(path);
        }
      }
      button.append(svg);
    }
  }
  const tools = div(box);
  btn(tools, "스타일 복사", () => {
    copiedLook = KeyLook.resolve(s);
    try {
      localStorage.setItem("sj-key-style", JSON.stringify(copiedLook));
    } catch {}
    send({ op: "copyLook", appearance: copiedLook });
    msg = "스타일 복사 완료 · 다른 버튼에서 붙여넣기";
    message();
  });
  btn(
    tools,
    "스타일 붙여넣기",
    () => {
      let style = copiedLook;
      try {
        style = JSON.parse(localStorage.getItem("sj-key-style")) || style;
      } catch {}
      if (style) pasteLook(style);
      else send({ op: "getLook" });
    },
    "primary",
  );
  btn(tools, "기본값 복원", () => {
    styleOpen = true;
    delete s.appearance;
    change();
    render();
  });
  el(
    "small",
    box,
    "크기 자동과 흰 글자 조합은 짧은 이름에 Stream Deck 기본 글꼴을 사용합니다.",
  );
}
function pasteLook(appearance) {
  styleOpen = true;
  s.appearance = KeyLook.resolve({ appearance });
  change();
  msg = "스타일 적용됨 · 저장 전";
  render();
}
let newKey = false,
  expanded = null;
function fold(parent, t) {
  const box = el("details", parent);
  el("summary", box, t);
  return box;
}
function brief(a) {
  return (
    a.name ||
    a.source ||
    a.scene ||
    (a.type === "wait"
      ? a.ms + " ms"
      : a.type === "camera"
        ? Object.entries(a.mes || {})
            .map(([m, c]) => "ME" + m + " CAM " + c)
            .join(" · ")
        : a.op || "")
  );
}

const deckTypes = {
  switch: "camera",
  combo: "camera",
  ...Object.fromEntries(Object.keys(names).map((k) => [k, k])),
};
function fresh(type) {
  const base = {
    camera: { target: "me", mes: { 1: 2 }, camera: 2 },
    atem: { device: "1", op: "pgm", bank: 1, input: 2, macro: 1, delay: 0 },
    visible: { scope: "program", sources: [""], op: "show" },
    transition: { restore: true, ms: 0 },
    mic: { mode: "toggle" },
    audio: { bus: 0, op: "toggle", level: 80 },
    mute: { op: "toggle" },
    live: { op: "focusNext" },
    dsk: { op: "toggle", name: "DSK 1", side: "show", ms: 300 },
    media: { op: "RESTART" },

    wait: { ms: 500 },
  };
  return { type, ...base[type] };
}
let p = {
    port: 4455,
    devices: [{ id: "1", name: "ATEM 1", ip: "" }],

    mode: "both",
    offline: "warn",
  },
  s = { steps: [] },
  st = {},
  page = "버튼 설정",
  password = "",
  clear = false,
  auth = false,
  drag = -1,
  msg = "연결 중",
  send = () => {},
  dirty = false;
function el(tag, parent, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  parent.append(n);
  return n;
}
const div = (par, c = "row") => el("div", par, null, c);
const btn = (par, text, fn, cls) => {
  const b = el("button", par, text, cls);
  b.onclick = fn;
  return b;
};
const change = () => {
  dirty = true;
  notifyDirty();
  msg = "저장 전";
  message();
};
function message() {
  const m = document.getElementById("msg");
  if (m) m.textContent = msg;
}
function edit(fn) {
  return () => {
    fn();
    change();
    render();
  };
}
function field(par, label, o, k, opts, rerender = false) {
  if (
    Array.isArray(opts) ||
    (opts &&
      typeof opts === "object" &&
      ["input", "macro", "device", "camera"].includes(k)) ||
    (opts && typeof opts === "object" && label === "" && opts[16])
  )
    return picker(par, label, o, k, opts);
  const l = el("label", par, label);
  const sel = typeof opts === "object" && !Array.isArray(opts);
  const n = el(sel ? "select" : "input", l);
  if (sel) {
    for (const [v, t] of Object.entries(opts)) n.add(new Option(t, v));
    if (o[k] != null && !(String(o[k]) in opts))
      n.add(new Option(String(o[k]), String(o[k])));
    n.value = String(o[k] ?? n.options[0]?.value ?? "");
  } else {
    n.type = opts || "text";
    if (n.type === "checkbox") n.checked = !!o[k];
    else n.value = o[k] ?? "";
  }
  n.oninput = () => {
    o[k] =
      n.type === "checkbox"
        ? n.checked
        : n.type === "number"
          ? Number(n.value)
          : n.value;
    change();
  };
  n.onchange = () => {
    n.oninput();
    if (rerender) render();
  };
  return n;
}
const check = (par, label, o, k, re = true) =>
  field(par, label, o, k, "checkbox", re);
const data = (n, prefix) =>
  Object.fromEntries(
    range(n).map((i) => [i, prefix + " " + String(i).padStart(2, "0")]),
  );
function atem(par, a) {
  let row = div(par);
  field(
    row,
    "장비",
    a,
    "device",
    Object.fromEntries(p.devices.map((x) => [x.id, x.name])),
    true,
  );
  field(
    row,
    "동작",
    a,
    "op",
    {
      pgm: "PROGRAM 입력",
      pvw: "PREVIEW 입력",
      macro: "매크로 실행",
      stop: "매크로 중지",
      cut: "CUT",
      auto: "AUTO",
      aux: "AUX",
      dsk: "ATEM DSK 전환",
    },
    true,
  );
  const dev = st.devices?.[a.device];
  el(
    "small",
    row,
    dev?.online ? "● 연결됨" : "● 미연결",
    dev?.online ? "ok" : "err",
  );
  row = div(par);
  if (a.op === "macro") {
    const list = dev?.macros || [];
    if (list.length)
      field(
        row,
        "매크로",
        a,
        "macro",
        Object.fromEntries(list.map(([n, t]) => [n, n + " · " + t])),
      );
    else field(row, "매크로 번호 (1부터)", a, "macro", "number");
  } else if (a.op !== "stop") {
    field(
      row,
      ["aux", "dsk"].includes(a.op) ? "채널" : "ME",
      a,
      "bank",
      "number",
      true,
    );
    if (["pgm", "pvw", "aux"].includes(a.op)) {
      const list = dev?.inputs || [];
      field(
        row,
        "입력",
        a,
        "input",
        list.length
          ? Object.fromEntries(list.map(([n, t]) => [n, n + " · " + t]))
          : "number",
      );
      const bank = dev?.banks?.[+a.bank - 1] || [];
      if (a.op !== "aux")
        for (let i = 0; i < 2; i++) {
          el("small", par, i ? "PREVIEW" : "PROGRAM");
          const grid = div(par, "grid");
          for (const n of range(8))
            btn(
              grid,
              n,
              edit(() => {
                a.op = i ? "pvw" : "pgm";
                a.input = n;
              }),
              bank[i] === n ? (i ? "green" : "red") : "",
            );
        }
    }
  }
  field(row, "지연 (ms)", a, "delay", "number");
}
function camera(par, a) {
  if (a.mapId) {
    el(
      "small",
      par,
      "이전 설정 확인 중 · 연결되지 않으면 카메라를 직접 선택하세요",
    );
    btn(
      par,
      "직접 설정",
      edit(() => delete a.mapId),
    );
    return;
  }
  field(
    par,
    "OBS 대상",
    a,
    "target",
    {
      me: "ME 개별 선택",
      A: "그룹 A",
      B: "그룹 B",
      C: "그룹 C",
      D: "그룹 D",
      all: "ALL",
      cut: "CUT",
      mix: "MIX",
    },
    true,
  );
  if (a.target === "me") {
    const grid = div(par, "me");
    for (const i of range(8)) {
      const row = div(grid);
      const o = { yes: !!a.mes[i] };
      const cb = check(row, st.banks?.[i]?.label || "ME" + i, o, "yes");
      cb.onchange = edit(() => {
        if (cb.checked) a.mes[i] = 2;
        else delete a.mes[i];
      });
      if (o.yes) {
        const cams = data(16, "CAM");
        for (const [j, name] of (st.banks?.[i]?.cameras || []).entries())
          if (name) cams[j + 1] += " · " + name;
        field(row, "", a.mes, i, cams);
      }
    }
  } else if (!["cut", "mix"].includes(a.target))
    field(par, "카메라", a, "camera", data(16, "CAM"));
  if (p.mode !== "both") return;
  const below = div(par, "link");
  const cb = check(below, "ATEM 연동", { on: !!a.link }, "on");
  cb.onchange = edit(() => {
    if (cb.checked) a.link = { ...fresh("atem"), device: p.devices[0].id };
    else delete a.link;
  });
  if (a.link) atem(below, a.link);
}
function controls(par, a) {
  const row = div(par),
    inputs = st.inputs || [],
    scenes = st.scenes || [],
    effects = st.effects || [];
  const src = (options = inputs) =>
    field(row, "입력 소스", a, "source", options);
  switch (a.type) {
    case "camera":
      camera(par, a);
      break;
    case "atem":
      atem(par, a);
      break;
    case "wait":
      field(row, "대기 (ms)", a, "ms", "number");
      break;
    case "scene":
      field(row, "장면", a, "scene", scenes);
      if (a.scene) btn(row, "미리보기", () => preview(par, a.scene));
      check(row, "프리뷰", a, "preview");
      break;
    case "visible": {
      field(
        row,
        "대상",
        a,
        "scope",
        {
          program: "현재 프로그램",
          preview: "현재 프리뷰",
          named: "지정 장면 / 그룹",
        },
        true,
      );
      if (a.scope === "named") {
        field(row, "이름", a, "scene", a.group ? st.groups || [] : scenes);
        check(row, "그룹 내부", a, "group");
      }
      field(row, "동작", a, "op", {
        show: "표시",
        hide: "숨김",
        toggle: "토글",
      });
      check(row, "모두", a, "all");
      if (!a.all) sourceTree(par, a);
      break;
    }
    case "transition":
      field(row, "전환 효과", a, "name", effects);
      field(row, "시간 (0=기본 ms)", a, "ms", "number").disabled =
        !!st.transitions?.find((t) => t.name === a.name)?.fixed;
      field(row,"실행 방식",a,"quickMode",{auto:"OBS 직접 우선",direct:"OBS 직접만",legacy:"기존 방식"},true);
      const bindings=(st.quickBindings||[]).filter(q=>q.name===a.name);
      el("small",row,bindings.length?"OBS 빠른 전환 · "+bindings.map(q=>q.ms+" ms").join(" / "):"직접 연결 없음 · 동기화 확인");
      if(a.quickMode!=="direct")check(row, "이전 설정 복원", a, "restore");

      break;
    case "mic": {
      const name = src([
        ...new Set([
          ...(st.inputRows || [])
            .filter((i) => /input_capture|asio/.test(i.kind))
            .map((i) => i.name),
          ...(st.audio?.inputs || []).filter(
            (n) => !st.inputRows?.some((i) => i.name === n),
          ),
        ]),
      ]);
      name.onchange = () => {
        name.oninput();
        render();
      };
      if (a.source) {
        const box = div(par, "pad");
        box.dataset.mic = a.source;
        for (const l of ["L", "R"]) {
          const line = el("label", box, l);
          const meter = el("meter", line);
          meter.min = -60;
          meter.max = 0;
          meter.high = -8;
          meter.low = -50;
          meter.value = -60;
        }
        const outputs = div(par);
        for (const [bus, label] of ["모니터", "PA", "AUX A", "AUX B"].entries())
          btn(
            outputs,
            "＋ " + label + " 음량",
            edit(() =>
              s.steps.push({
                ...fresh("audio"),
                source: a.source,
                bus,
                op: "volume",
              }),
            ),
          );
      }
      field(row, "버튼 동작", a, "mode", {
        toggle: "MIC OBS ↔ MIC ROUTER",
        OBS: "OBS",
        SJ: "ROUTER",
        OFF: "OFF",
      });
      el("small", par, "독의 모니터 출력 사용 · 방송 트랙 유지");
      break;
    }
    case "audio":
      field(
        row,
        "동작",
        a,
        "op",
        {
          toggle: "토글",
          on: "ON",
          off: "OFF",
          volume: "음량",
          delta: "음량 증감",
          preset: "프리셋 호출",
        },
        true,
      );
      if (a.op === "preset") {
        field(row, "프리셋", a, "name", st.audio?.presets || []);
        break;
      }
      src(st.audio?.inputs || inputs);
      field(
        row,
        "출력",
        a,
        "bus",
        { 0: "모니터", 1: "PA", 2: "AUX A", 3: "AUX B" },
        true,
      ).oninput = function () {
        a.bus = +this.value;
        change();
      };
      if (["volume", "delta"].includes(a.op))
        field(row, "음량 (%)", a, "level", "number");
      if (+a.bus)
        check(row, "마이크 출력 허용 (하울링 주의)", a, "allowSpeaker");
      break;
    case "mute":
      src(st.inputRows?.filter((i) => i.audio).map((i) => i.name) || inputs);
      field(row, "음소거", a, "op", { toggle: "토글", on: "ON", off: "OFF" });
      break;
    case "live":
      field(row, "동작", a, "op", {
        focusNext: "다음 강조",
        focusPrevious: "이전 · 역순",
        focusHome: "처음부터",
        focusReset: "전체 블러",
        restart: "재생 · 숫자 롤링 재시작",
        exit: "퇴장",
        pause: "일시정지",
        resume: "계속",
        ...Object.fromEntries(
          range(9).map((i) => ["focusDirect" + i, "영역 " + i]),
        ),
      });
      field(
        row,
        "LiveCG 대상 (빈칸=전체)",
        a,
        "source",
        st.inputRows
          ?.filter((i) => i.kind === "browser_source")
          .map((i) => i.name) || inputs,
      );
      field(
        par,
        "OBS 단축키로 대체",
        a,
        "hotkey",
        (st.hotkeys || []).filter((x) => /livecg/i.test(x)),
      );
      break;
    case "dsk":
      field(row, "채널", a, "name", st.keyers || []);
      field(
        row,
        "동작",
        a,
        "op",
        {
          toggle: "토글",
          on: "ON",
          off: "OFF",
          clear: "전체 OFF",
          tie: "TIE",
          effect: "전환 효과",
        },
        true,
      );
      if (["toggle", "on", "off"].includes(a.op)) {
        a.fade ??= true;
        check(row, "페이드 사용", a, "fade");
        if (a.fade) {
          a.ms ||= 300;
          field(row, "페이드 시간 (ms)", a, "ms", "number");
        }
      }
      if (a.op === "effect") {
        field(row, "효과", a, "effect", effects);
        field(row, "시간 (ms)", a, "ms", "number");
        field(row, "유형", a, "side", {
          show: "표시",
          hide: "숨김",
          match: "일치",
        });
      }
      if (a.op === "tie") check(row, "TIE", a, "tie");
      if (["toggle", "on"].includes(a.op)) {
        const list = st.dsk?.find((d) => d.name === a.name)?.scenes;
        field(row, "오버레이", a, "scene", list?.length ? list : scenes);
      }
      break;
    case "media":
      mediaPanel(par, a);
      field(row, "동작", a, "op", {
        TOGGLE: "재생 / 일시정지",
        RESTART: "처음부터",
        PLAY: "재생",
        PAUSE: "일시정지",
        STOP: "정지",
        NEXT: "다음",
        PREVIOUS: "이전",
        loop: "루프 전환",
      });
      break;

    case "cancel":
      el("small", par, "모든 버튼의 대기 작업을 중단하는 전용 버튼입니다.");
      break;
  }
}

function render() {
  p.obsEnabled ??= p.mode !== "atem";
  p.devices ??= [];

  p.removed ??= [];
  p.mode = p.obsEnabled
    ? p.devices.length
      ? "both"
      : "obs"
    : p.devices.length
      ? "atem"
      : "none";
  const allowed = (t) =>
    t === "wait" ||
    t === "cancel" ||
    (t === "atem" ? !!p.devices.length : p.obsEnabled);
  const types = Object.fromEntries(
    Object.entries(names).filter(
      ([t]) => allowed(t) && !["wait", "cancel"].includes(t),
    ),
  );
  const make = (t) =>
    t === "atem" ? { ...fresh(t), device: p.devices[0]?.id } : fresh(t);
  for (const a of s.steps) {
    if (a.review && a.enabled) delete a.review;
    if (a.when) {
      a.enabled = false;
      a.review = true;
      delete a.when;
    }
    if (a.type === "mode") {
      a.type = "retired";
      a.enabled = false;
    }
  }
  if (p.hold) msg = "장비 설정에서 이전 설정을 검토하세요";

  closePicker();
  const y = window.scrollY;
  root.replaceChildren();
  const h = el("header", root);
  el("strong", h, "SJ");
  el("b", h, "Controller Pro", "grow");
  for (const [key, on] of [
    ["OBS", st.obs],
    ["ME", st.controller],
    ["ATEM", Object.values(st.devices || {}).some((d) => d.online)],
    ["Router", st.audio],
    ["DSK", st.dsk],
  ])
    if (key === "ATEM" ? p.devices.length : p.obsEnabled)
      el("small", h, "● " + key, on ? "ok" : "muted");
  btn(h, "↻ 수동 동기화", () => sync(), "primary");
  const autoButton = btn(h, auto ? "✓ 자동 동기화" : "자동 동기화 꺼짐", () => {
    auto = !auto;
    try {
      localStorage.setItem("sync202", auto ? "on" : "off");
    } catch {}
    queued = null;
    render();
    if (auto) sync();
  });
  if (native)
    btn(
      h,
      pinned ? "✓ 항상 위" : "항상 위",
      () => native.postMessage("pin"),
      pinned ? "primary" : "",
    );
  const main = el("main", root),
    nav = el("aside", main),
    section = el("section", main);
  for (const t of ["버튼 설정", "장비 설정", "고급 설정", "백업 관리"])
    btn(
      nav,
      t,
      () => {
        page = t;
        render();
      },
      page === t ? "active" : "",
    );
  if (p.obsEnabled && page === "고급 설정") summaryPanel(section);
  const links=div(section,"row summary");
  if(p.obsEnabled)el("small",links,st.obs?"● OBS 연결됨":"○ OBS 미연결",st.obs?"":"err");
  for(const d of p.devices)el("small",links,(d.name||"ATEM")+" · "+(st.devices?.[d.id]?.online?"연결됨":"미연결"),st.devices?.[d.id]?.online?"":"err");
  if(st.lastQuick)el("small",links,(st.lastQuick.mode||"기존 방식")+" · "+st.lastQuick.name+" · 응답 "+st.lastQuick.elapsed+" ms"+(st.lastQuick.error?" · "+st.lastQuick.error:st.lastQuick.finished?" · 완료 "+(st.lastQuick.total??st.lastQuick.elapsed)+" ms":" · 종료 신호 미수신"));
  el("h2", section, page);
  if (page === "버튼 설정") {
    const r = div(section);
    const nameBox = el("label", r, "버튼 이름", "nameBox");
    const input = el("textarea", nameBox);
    input.rows = 2;
    input.wrap = "off";
    input.placeholder = "자동";
    input.spellcheck = false;
    input.setAttribute("aria-label", "버튼 이름");
    el("small", nameBox, "Shift + Enter로 줄바꿈 · 최대 2줄");
    const twoLines = (value) =>
      String(value)
        .replace(/\r\n?/g, "\n")
        .replace(
          /^([^\n]*\n)([\s\S]*)$/,
          (_, head, tail) => head + tail.replace(/\n/g, " "),
        );
    input.value = twoLines(String(s.title || "").replace(/\\n/g, "\n"));
    input.oninput = () => {
      const text = twoLines(input.value);
      if (text !== input.value) input.value = text;
      s.title = text;
      change();
    };
    input.onkeydown = (event) => {
      if (event.key !== "Enter" || event.isComposing || event.keyCode === 229)
        return;
      event.preventDefault();
      if (!event.shiftKey) return;
      const { selectionStart: start, selectionEnd: end, value } = input;
      if ((value.slice(0, start) + value.slice(end)).includes("\n")) return;
      input.setRangeText("\n", start, end, "end");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const tile = el("div", r, "", "keyPreview");
    function preview() {
      let a = s.steps.find((a) => allowed(a.type)) || {};
      const style = KeyLook.resolve(s);
      const { lines, size } = KeyLook.format(
        a.type === "mic"
          ? "MIC\n" +
              (a.mode === "SJ" ? "ROUTER" : a.mode === "OFF" ? "OFF" : "OBS")
          : s.title || brief(a) || names[a.type] || "설정",
        style,
      );
      tile.textContent = lines.join("\n");
      Object.assign(tile.style, {
        textAlign: style.hAlign,
        justifyItems: { left: "start", right: "end", center: "center" }[
          style.hAlign
        ],
        alignItems: { top: "start", bottom: "end", middle: "center" }[
          style.vAlign
        ],
        padding: "7px",
        boxSizing: "border-box",
        fontSize: size * 0.71 + "px",
        color: style.text,
        border: "4px solid " + style.border,
        background: style.background || "#282f3b",
        fontWeight: "600",
      });
    }
    input.addEventListener("input", preview);
    preview();
    styleControls(section, preview);
    const advanced = fold(section, "고급 실행 설정");

    field(advanced, "재입력", s, "repeat", {
      latest: "이전 대기 취소",
      ignore: "실행 중 무시",
      queue: "순서대로 대기",
    });
    field(advanced, "실패 시", s, "failure", {
      continue: "계속 실행",
      stop: "다음 그룹 중단",
    });
    field(advanced, "공유 취소 그룹", s, "cancelGroup");
    const transfer=div(section);transfer.style.flexWrap="wrap";
    btn(transfer,"전체 동작 복사",()=>send({op:"copyActions",clip:clone(s)}));
    btn(transfer,"동작 교체",()=>send({op:"getActions",append:false}));
    btn(transfer,"아래에 추가",()=>send({op:"getActions",append:true}));
    const selected=new Set();
    const partial=btn(transfer,"선택 복사",()=>send({op:"copyActions",clip:{steps:s.steps.filter(x=>selected.has(x))}}));
    partial.disabled=true;
    s.steps.forEach((a, i) => {
      if (!allowed(a.type) || a.type === "retired") {
        const box = div(section);
        el("small", box, "사용 중지된 동작 · 설정 보존");
        btn(
          box,
          "삭제",
          edit(() => s.steps.splice(i, 1)),
        );
        return;
      }

      const card = el(
        "article",
        section,
        null,
        (a.type === "wait" ? "wait" : "") + (a.enabled === false ? " off" : ""),
      );
      const top = div(card, "bar"),
        grip = el("span", top, "⠿", "grip");
      const move = (j) => {
        if (j < 0 || j >= s.steps.length) return;
        s.steps.splice(j, 0, s.steps.splice(i, 1)[0]);
      };
      const pick=el("input",top);
      pick.type="checkbox";pick.title="복사할 동작 선택";
      pick.onchange=()=>{if(pick.checked)selected.add(a);else selected.delete(a);partial.disabled=!selected.size;};
      grip.draggable = true;
      grip.ondragstart = (e) => {
        drag = i;
        e.dataTransfer.setData("text/plain", String(i));
      };
      grip.ondragend = () => (drag = -1);
      card.ondragover = (e) => e.preventDefault();
      card.ondrop = (e) => {
        e.preventDefault();
        if (drag >= 0) {
          e.stopPropagation();
          s.steps.splice(i, 0, s.steps.splice(drag, 1)[0]);
          drag = -1;
          change();
          render();
        }
      };
      el(
        "b",
        top,
        String(i + 1).padStart(2, "0") + "  " + names[a.type],
        "grow",
      );
      if (a.enabled === undefined) a.enabled = true;
      check(top, "사용", a, "enabled");
      btn(
        top,
        "↑",
        edit(() => move(i - 1)),
      );
      btn(
        top,
        "↓",
        edit(() => move(i + 1)),
      );
      btn(
        top,
        "복제",
        edit(() => s.steps.splice(i + 1, 0, clone(a))),
      );
      btn(
        top,
        "삭제",
        edit(() => s.steps.splice(i, 1)),
        "warn",
      );

      if (a.review)
        el("small", card, "이전 조건 해제됨 · 확인 후 사용을 켜세요");
      if (s.steps.length > 1) {
        btn(top, expanded === a ? "접기" : "편집", () => {
          expanded = expanded === a ? null : a;
          render();
        });
        if (expanded !== a) {
          el("small", card, brief(a));
          return;
        }
      }
      if (!["wait", "cancel"].includes(a.type)) {
        const selector = field(card, "기능", a, "type", types);
        selector.oninput = () => {};
        selector.onchange = edit(() => {
          if (selector.value !== a.type) {
            expanded = make(selector.value);
            s.steps[i] = expanded;
          }
        });
      }
      controls(card, a);
      if (["camera", "atem"].includes(a.type)) {
        const detail = fold(card, "고급 확인 설정");

        if (["camera", "atem"].includes(a.type))
          check(
            detail,
            "카메라 전환 상태 확인 후 다음 그룹 진행",
            a,
            "confirm",
          );
      }
    });
    const r2 = div(section, "row pad"),
      o = { type: Object.keys(types)[0] };
    if (o.type) {
      field(r2, "", o, "type", types);
      btn(
        r2,
        "＋ 액션 추가",
        edit(() => s.steps.push((expanded = make(o.type)))),
        "primary",
      );
      btn(
        r2,
        "＋ 대기 추가",
        edit(() => s.steps.push((expanded = fresh("wait")))),
        "warn",
      );
    } else el("small", section, "장비 설정에서 장비를 추가하세요");
    if (s.steps.some((a) => a.type === "cancel") && s.steps.length > 1)
      el("small", section, "전체 대기 취소는 단독으로 사용하세요.", "err");
  } else if (page === "고급 설정") {
    btn(section, "전체 대기 취소", () => send({ op: "cancel" }));
    btn(
      section,
      "취소 전용 키로 설정",
      edit(() => {
        if (confirm("이 키의 동작을 교체할까요?")) {
          s.steps = [fresh("cancel")];
          page = "버튼 설정";
        }
      }),
    );
    el("h3", section, "최근 오류");
    for (const l of st.logs || []) el("div", section, l);
    el("h3", section, "연결 검사");
    el(
      "p",
      section,
      "현재 Stream Deck에서 활성화된 SJ 키와 편집 중인 키를 검사합니다. 미연결 시 마지막 목록을 사용합니다.",
    );
    btn(section, "전체 검사", () => send({ op: "audit", s }), "primary");
    for (const x of audit) {
      const row = el("article", section);
      el("b", row, x.name);
      el(
        "div",
        row,
        x.errors.length ? x.errors.join(" · ") : "✓ 목록 일치",
        x.errors.length ? "err" : "ok",
      );
    }
  } else if (page === "장비 설정") {
    if (p.hold)
      btn(
        section,
        "기존 설정 검토 후 실행 허용",
        edit(() => (p.hold = false)),
      );
    if (!p.obsEnabled)
      btn(
        section,
        "＋ OBS 추가",
        edit(() => (p.obsEnabled = true)),
      );
    else {
      const b = el("article", section);
      el("h3", b, "OBS · 이 PC");
      field(b, "WebSocket 포트", p, "port", "number");
      const pw = field(
        b,
        auth ? "비밀번호 변경" : "비밀번호",
        { password },
        "password",
        "password",
      );
      pw.oninput = () => {
        password = pw.value;
        change();
      };
      const clearBox = check(b, "저장된 암호 삭제", { clear }, "clear", false);
      clearBox.oninput = () => {
        clear = clearBox.checked;
        change();
      };
      btn(
        b,
        "OBS 제거",
        edit(() => (p.obsEnabled = false)),
      );
    }
    if (p.devices.length) {
      el("h3", section, p.obsEnabled ? "ATEM 연동" : "ATEM");
      if (p.obsEnabled)
        field(section, "미연결 시", p, "offline", {
          warn: "경고 후 OBS 계속",
          skip: "ATEM 건너뛰기",
          retry: "3초 재연결 대기",
          stop: "시작 전 전체 중단",
        });
      for (const d of p.devices) {
        const r = el("article", section, null, "row");
        field(r, "이름", d, "name");
        field(r, "IPv4", d, "ip");
        el("small", r, st.devices?.[d.id]?.online ? "● 연결됨" : "● 미연결");

        btn(
          r,
          "삭제",
          edit(() =>
            p.removed.push(...p.devices.splice(p.devices.indexOf(d), 1)),
          ),
        );
      }
    }
    for (const d of p.removed)
      btn(
        section,
        "복원 · " + d.name,
        edit(() =>
          p.devices.push(...p.removed.splice(p.removed.indexOf(d), 1)),
        ),
      );
    btn(
      section,
      "＋ ATEM 추가",
      edit(() =>
        p.devices.push({
          id: p.devices.length || p.removed.length ? String(Date.now()) : "1",
          name: "ATEM " + (p.devices.length + 1),
          ip: "",
        }),
      ),
    );
    btn(section, "저장된 장비 재연결", () => send({ op: "reconnect" }));
  } else {
    el("p", section, "현재 버튼과 장비 설정을 저장합니다. 암호는 제외합니다.");
    btn(section, "JSON 내보내기", () => {
      const a = el("a", section);
      a.download = "SJ-Controller-Pro-2.2.2.json";
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify({ version: 2, p, s }, null, 2)], {
          type: "application/json",
        }),
      );
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    const file = el("input", section);
    file.type = "file";
    file.accept = ".json";
    file.onchange = async () => {
      try {
        const v = JSON.parse(await file.files[0].text());
        if (
          v.version !== 2 ||
          !Array.isArray(v.s.steps) ||
          !Array.isArray(v.p.devices) ||
          !v.s.steps.every((a) => Object.hasOwn(names, a.type))
        )
          throw Error();
        const old = { p, s };
        try {
          p = v.p;
          s = v.s;
          convertLegacyKeys();
          delete p.secret;
          page = "버튼 설정";
          change();
          render();
        } catch {
          p = old.p;
          s = old.s;
          render();
          throw Error();
        }
      } catch {
        msg = "백업 형식을 확인하세요";
        message();
      }
    };
  }
  const foot = el("footer", root);
  el("small", foot, "SunjooAn · v2.2.2");
  el("span", foot, msg, "grow badge").id = "msg";

  btn(foot, "테스트", () => {
    if (confirm("저장된 장비에 실제 명령을 전송할까요?"))
      send({ op: "test", s });
  });
  btn(
    foot,
    "저장",
    () => {
      msg = "저장 중";
      message();
      send({ op: "save", s, p, password, clear });
    },
    "primary",
  );
  window.scrollTo(0, y);
}
setInterval(() => {
  if (document.hidden) return;
  for (const source of new Set(
    [...document.querySelectorAll("[data-mic]")].map((x) => x.dataset.mic),
  ))
    send({ op: "meter", source });
}, 400);
function receive(v) {
  if(v.actionCopied){msg="동작 복사 완료 · 대상 키에서 교체 또는 추가";message();return;}
  if(v.actionClip){
    const copied=clone(v.actionClip);
    if(!copied.steps?.length)return;
    if(!v.append && s.steps.length && !confirm("현재 키의 동작을 교체할까요?"))return;
    if(v.append)s.steps.push(...copied.steps);
    else {
      s.steps=copied.steps;
      for(const k of ["failure","repeat","cancelGroup"])if(k in copied)s[k]=copied[k];
    }
    change();render();return;
  }
  if (v.pastedLook) return pasteLook(v.pastedLook);
  if (v.copiedLook) return;
  if (v.update || v.previewSource || v.mediaSource) return applyUpdate(v);
  if (v.meters) {
    for (const box of document.querySelectorAll("[data-mic]"))
      if (box.dataset.mic === v.source)
        box
          .querySelectorAll("meter")
          .forEach((m, i) => (m.value = v.meters[i] ?? -60));
    return;
  }
  if (v.sync) {
    newKey = false;
    s = v.sync;
    dirty = false;
    render();
    return;
  }
  if (v.error) {
    polling = 0;
    msg = v.error;
    message();
    return;
  }
  if (v.saved) {
    dirty = false;
    password = "";
    clear = false;
  }
  if (v.p && (!dirty || v.saved)) p = v.p;
  if (newKey && v.p && !dirty) {
    newKey = false;
    if (!p.obsEnabled)
      s.steps = p.devices.length
        ? [{ ...fresh("atem"), device: p.devices[0].id }]
        : [];
  }
  if (v.bound) s = v.bound;
  if (v.p) convertLegacyKeys();
  if (v.status) {
    st = v.status;
    rebase();
  }
  if (v.auth !== undefined) auth = v.auth;
  msg = v.msg || "준비";
  render();
}
function start(settings, action) {
  newKey = !settings.steps && !settings.target && action.endsWith(".combo");
  expanded = null;
  s = settings;
  if (!s.steps) {
    const a = fresh(
      action.endsWith(".mode")
        ? "retired"
        : deckTypes[action.split(".").at(-1)] || "camera",
    );
    if (s.target) {
      a.camera = +s.camera || 2;
      if (/^[1-8]$/.test(s.target)) a.mes = { [s.target]: a.camera };
      else a.target = s.target;
    }
    s = { steps: [a], repeat: "latest", failure: "continue" };
  }
  render();
  send({ op: "load" });
}
function connectElgatoStreamDeckSocket(
  port,
  uuid,
  registration,
  info,
  actionInfo,
) {
  const ws = new WebSocket("ws://127.0.0.1:" + Number(port)),
    ai = JSON.parse(actionInfo);
  send = (payload) =>
    ws.send(
      JSON.stringify({
        event: "sendToPlugin",
        context: uuid,
        action: ai.action,
        payload,
      }),
    );
  ws.onopen = () => {
    ws.send(JSON.stringify({ event: registration, uuid }));
    start(ai.payload.settings || {}, ai.action);
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.event === "sendToPropertyInspector") receive(m.payload);
    if (
      m.event === "didReceiveSettings" &&
      !dirty &&
      m.payload.settings.steps
    ) {
      s = m.payload.settings;
      render();
    }
  };
}

// OBS catalogue controls
const initials = (text) =>
  [...String(text)]
    .map((c) => {
      const i = c.charCodeAt(0) - 44032;
      return i >= 0 && i < 11172
        ? "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"[Math.floor(i / 588)]
        : c;
    })
    .join("");
const norm = (v) => String(v).toLowerCase().replace(/\s/g, "");
function matches(v, q) {
  return norm(v).includes(norm(q)) || initials(norm(v)).includes(norm(q));
}
let recent = {},
  audit = [],
  popup = null,
  polling = 0,
  auto = true,
  revision = "",
  queued = null;
try {
  recent = JSON.parse(localStorage.getItem("recent202") || "{}");
  auto = localStorage.getItem("sync202") !== "off";
} catch {}
function sync(manual = true) {
  if (!manual && Date.now() - polling < 5000) return;
  polling = Date.now();
  if (manual) {
    queued = null;
    msg = "목록 동기화 중…";
    message();
  }
  send({ op: manual ? "sync" : "watch" });
}
function closePicker() {
  popup?.remove();
  popup = null;
}
document.addEventListener("pointerdown", (e) => {
  if (popup && !popup.contains(e.target) && !e.target.closest(".choose"))
    closePicker();
});
window.addEventListener("resize", closePicker);
function picker(par, label, obj, key, options) {
  const entries = Array.isArray(options)
    ? options.map((x) => [x, x])
    : Object.entries(options);
  const box = div(par, "pick");
  if (obj.type === "media" && key === "source")
    for (const pair of entries)
      if (st.media?.some((m) => m.name === pair[0] && m.cue?.enabled))
        pair[1] += " · CUE";
  if (label) el("span", box, label);
  const value = String(obj[key] ?? "");
  const match = entries.find((x) => String(x[0]) === value);
  const button = btn(
    box,
    (match?.[1] || value || "선택 / 검색") + "  ▾",
    () => open(),
    "choose",
  );
  if (
    value &&
    (!match ||
      (obj.refs?.[key]?.id &&
        !(
          key === "scene"
            ? st.sceneRows
            : key === "source"
              ? st.inputRows
              : st.transitions
        )?.some((x) => x.id === obj.refs[key].id))) &&
    st.time
  ) {
    button.classList.add("missing");
    button.title = "연결 확인 · " + value;
  }
  const api = { value, oninput: () => {}, onchange: null };
  function select(v) {
    closePicker();
    api.value = v;
    obj[key] = v;
    if (obj.refs) delete obj.refs[key];
    if (
      key === "scene" ||
      key === "source" ||
      key === "effect" ||
      (key === "name" && obj.type === "transition")
    ) {
      const rows =
        key === "scene"
          ? st.sceneRows
          : key === "source"
            ? st.inputRows
            : st.transitions;
      const hit = rows?.find((x) => x.name === v);
      if (hit?.id) {
        obj.refs ??= {};
        obj.refs[key] = {
          id: hit.id,
          name: v,
          kind: hit.kind,
          device: hit.device,
          collection: st.collection,
        };
      }
    }
    const bucket = label + key;
    recent[bucket] = [v, ...(recent[bucket] || []).filter((x) => x !== v)]
      .filter(Boolean)
      .slice(0, 5);
    try {
      localStorage.setItem("recent202", JSON.stringify(recent));
    } catch {}
    change();
    render();
  }
  function open() {
    closePicker();
    const rect = button.getBoundingClientRect(),
      menu = (popup = div(document.body, "chooser"));
    menu.style.width =
      Math.min(innerWidth - 16, Math.max(rect.width, 360)) + "px";
    menu.style.left =
      Math.max(6, Math.min(rect.left, innerWidth - menu.offsetWidth - 8)) +
      "px";
    const below = innerHeight - rect.bottom;
    if (below >= 325 || rect.top < below)
      menu.style.top = rect.bottom + 3 + "px";
    else menu.style.bottom = innerHeight - rect.top + 3 + "px";
    menu.style.maxHeight = Math.max(130, Math.max(below, rect.top) - 12) + "px";
    const search = el("input", menu);
    search.placeholder = "이름 또는 초성 검색";
    search.type = "search";
    const list = div(menu, "choices"),
      foot = div(menu),
      info = el("small", foot, "", "grow");
    if (Array.isArray(options)) btn(foot, "지우기", () => select(""));
    btn(foot, "↻ 동기화", () => {
      closePicker();
      sync();
    });
    let choices = [],
      pos = 0;
    function paint() {
      list.replaceChildren();
      pos = 0;
      const history = recent[label + key] || [],
        q = search.value;
      const all = entries.filter(([v, t]) => matches(t, q) || matches(v, q));
      const latest = q
        ? []
        : history.map((n) => all.find((x) => x[0] === n)).filter(Boolean);
      choices = [...latest, ...all.filter((x) => !latest.includes(x))];
      info.textContent = choices.length + " / " + entries.length + "개";
      if (!choices.length)
        el(
          "small",
          list,
          entries.length ? "검색 결과 없음" : "목록 없음 · 연결 상태 확인",
        );
      choices.forEach(([v, t], i) => {
        if (i === 0 && latest.length) el("small", list, "최근 사용");
        if (i === latest.length && latest.length) el("small", list, "전체");
        const item = btn(list, (String(v) === value ? "✓  " : "") + t, () =>
          select(v),
        );
        item.onmouseenter = () => {
          pos = i;
          highlight(false);
        };
      });
      if (search.value.trim() && Array.isArray(options) && !choices.length)
        btn(list, "직접 입력 · " + q, () => select(q.trim()));
      highlight(false);
    }
    function highlight(scroll) {
      const all = list.querySelectorAll("button");
      all.forEach((b, i) => b.classList.toggle("mark", i === pos));
      if (scroll) all[pos]?.scrollIntoView({ block: "nearest" });
    }
    search.oninput = paint;
    search.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        closePicker();
        button.focus();
      }
      if (e.key === "Enter") {
        e.preventDefault();
        list.querySelectorAll("button")[pos]?.click();
      }
      if (["ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        pos = Math.max(
          0,
          Math.min(choices.length - 1, pos + (e.key === "ArrowDown" ? 1 : -1)),
        );
        highlight(true);
      }
    };
    paint();
    search.focus();
  }
  return api;
}
function rootOf(a) {
  return a.scope === "named"
    ? a.scene
    : a.scope === "preview"
      ? st.preview
      : st.program;
}
function itemsFor(a) {
  const out = [];
  function walk(parent, seen, depth) {
    if (!parent || seen.includes(parent) || depth > 20) return;
    for (const x of st.tree?.[parent] || []) {
      out.push({
        ...x,
        parent,
        depth,
        parentId: st.sceneRows?.find((s) => s.name === parent)?.id,
        root: rootOf(a),
      });
      if (x.container) walk(x.name, [...seen, parent], depth + 1);
    }
  }
  walk(rootOf(a), [], 0);
  return out;
}
function sourceTree(par, a) {
  const list = itemsFor(a),
    box = div(par, "tree"),
    r = div(box);
  const search = el("input", r);
  search.placeholder = "소스 및 그룹 검색";
  search.className = "grow";
  const count = el("small", r);
  if (!a.picks && list.length && a.sources?.some(Boolean)) {
    const picks = a.sources.map((n) =>
      list.filter(
        (x) => x.name === n && !x.depth && (!a.itemId || x.id === +a.itemId),
      ),
    );
    if (picks.every((x) => x.length === 1)) a.picks = picks.map((x) => x[0]);
  }
  const same = (x, b) =>
    (a.scope !== "named" && x.root !== rootOf(a)
      ? list.filter((y) => y.uuid === x.uuid).length === 1
      : x.parent === b.parent && x.id === b.id) &&
    (!x.uuid || x.uuid === b.uuid);
  const checked = (x) => a.picks?.some((y) => same(y, x));
  function commit(picks) {
    a.picks = picks;
    a.sources = picks.map((x) => x.name);
    delete a.itemId;
    change();
    paint();
  }
  btn(r, "검색 결과 선택", () =>
    commit([
      ...new Map(
        [...(a.picks || []), ...filtered()].map((x) => [
          JSON.stringify([x.parent, x.id]),
          x,
        ]),
      ).values(),
    ]),
  );
  btn(r, "선택 해제", () => commit([]));
  const wrapper = div(box, "treeRows");
  function filtered() {
    return list.filter(
      (x) => matches(x.name, search.value) || matches(x.parent, search.value),
    );
  }
  function paint() {
    count.textContent = (a.picks || []).length + "개 선택";
    wrapper.replaceChildren();
    if (!list.length)
      el("small", wrapper, "장면 또는 프리뷰 연결을 확인하세요");
    for (const x of a.picks || [])
      if (!list.some((y) => same(x, y)))
        el("div", wrapper, "연결 확인 · " + x.parent + " / " + x.name, "err");
    for (const x of filtered()) {
      const line = div(wrapper, "row node");
      line.style.paddingLeft = x.depth * 16 + "px";
      const l = el("label", line, null, "grow"),
        ck = el("input", l);
      ck.type = "checkbox";
      ck.checked = !!checked(x);
      ck.onchange = () =>
        commit(
          ck.checked
            ? [...(a.picks || []), x]
            : (a.picks || []).filter((y) => !same(y, x)),
        );
      el("span", l, (x.container ? "▸ " : "") + x.name);
      el("small", line, x.parent + " · #" + x.id);
      el("small", line, x.on ? "표시" : "숨김", x.on ? "ok" : "muted");
      btn(line, "미리보기", () => preview(box, x.name));
    }
  }
  search.oninput = paint;
  paint();
  if (!a.picks?.length)
    for (const n of a.sources || [])
      if (n) el("small", box, "기존 연결 확인 · " + n, "err");
}
function preview(par, source) {
  if (!source) return;
  const box = par.querySelector(".preview") || div(par, "preview");
  box.replaceChildren();
  box.dataset.image = source;
  el("small", box, "미리보기 로딩 중");
  send({ op: "image", source });
}
function timecode(ms) {
  if (ms == null || ms < 0) return "–";
  const sec = Math.floor(ms / 1000);
  return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
}
function mediaPanel(par, a) {
  const heading = div(par);
  field(
    heading,
    "장면 범위",
    a,
    "scope",
    {
      all: "전체 장면",
      program: "현재 프로그램",
      preview: "현재 프리뷰",
      named: "지정 장면",
    },
    true,
  );
  if (a.scope === "named") field(heading, "장면", a, "scene", st.scenes || []);
  check(fold(heading, "고급 필터"), "Cue 구간이 설정된 소스만", a, "onlyCue");
  const allowed = new Set(itemsFor(a).map((x) => x.name));
  const rows = (st.media || []).filter(
    (m) =>
      (!a.onlyCue || m.cue?.enabled) &&
      (!a.scope || a.scope === "all" || allowed.has(m.name)),
  );
  field(
    par,
    "미디어 소스",
    a,
    "source",
    rows.map((x) => x.name),
  );
  const current = st.media?.find((m) => m.name === a.source);
  if (current) {
    const box = div(par, "mediaInfo");
    const cue = current.cue;
    el(
      "small",
      box,
      cue
        ? "Media Cue " +
            (cue.enabled ? "ON" : "OFF") +
            " · IN " +
            timecode(cue.start * 1000) +
            "  OUT " +
            (cue.end > 0 ? timecode(cue.end * 1000) : "끝")
        : "기본 미디어",
    );
    const progress = el("div", box, "재생 정보 확인 중");
    progress.dataset.progress = a.source;
    const opts = div(box);
    if (a.remaining === undefined) a.remaining = true;
    check(opts, "키에 남은 시간", a, "remaining");
    check(opts, "키에 썸네일", a, "thumbnail");
    btn(opts, "미리보기", () => preview(box, a.source));
  }
}
function convertLegacyKeys() {
  for (const [i, a] of (s.steps || []).entries()) {
    if (!a.mapId) continue;
    const m = p.maps?.find((x) => x.id === a.mapId);
    if (!m) continue;
    const converted = clone(m);
    delete converted.id;
    delete converted.name;
    delete converted.mapId;
    s.steps[i] = {
      ...converted,
      enabled: a.enabled !== false,
      confirm: !!a.confirm,
    };
  }
}
function rebase() {
  for (const a of s.steps || []) {
    for (const [key, r] of Object.entries(a.refs || {})) {
      const rows =
        key === "source"
          ? st.inputRows
          : key === "scene"
            ? st.sceneRows
            : st.transitions;
      let x = rows?.find((x) => x.id === r.id);
      if (!x && a[key] === r.name) {
        const matches = rows?.filter(
          (y) => y.name === r.name && (!r.kind || y.kind === r.kind),
        );
        if (matches?.length === 1) {
          x = matches[0];
          r.id = x.id;
          r.kind = x.kind;
          r.collection = st.collection;
        }
      }
      if (x && a[key] === r.name) {
        a[key] = x.name;
        r.name = x.name;
      }
    }
    for (const x of a.picks || []) {
      x.parent =
        st.sceneRows?.find((y) => y.id === x.parentId)?.name || x.parent;
      x.name =
        [...(st.sceneRows || []), ...(st.inputRows || [])].find(
          (y) => y.id === x.uuid,
        )?.name || x.name;
      const fixed = a.scope === "named" || x.root === rootOf(a);
      const candidates = itemsFor(a).filter(
        (y) => !fixed || y.parent === x.parent,
      );
      const byId = candidates.filter((y) => x.uuid && x.uuid === y.uuid);
      const hits = byId.length
        ? byId
        : candidates.filter(
            (y) => y.name === x.name && (!x.kind || y.kind === x.kind),
          );
      if (hits.length === 1) Object.assign(x, hits);
    }
    if (a.picks?.length) a.sources = a.picks.map((x) => x.name);
  }
}
function applyUpdate(v) {
  if (v.update) {
    polling = 0;
    if (v.audit) audit = v.audit;
    const stamp = JSON.stringify([
      v.status.version,
      v.status.logs,
      v.status.obs,
      v.status.connection,
      v.status.lastQuick,
      v.status.issues,
      v.status.devices,
      v.status.controller?.banks,
      v.status.audio?.inputs,
    ]);
    if (!v.manual && !v.audit && (!auto || revision === stamp)) {
      queued = null;
      return;
    }
    if (
      !v.manual &&
      !v.audit &&
      (popup || document.activeElement?.matches("input,select,textarea"))
    ) {
      queued = v;
      return;
    }
    queued = null;
    revision = stamp;
    st = v.status;
    rebase();
    if (v.manual)
      msg = st.offline
        ? "미연결 · 마지막 목록 사용"
        : st.issues?.length
          ? "일부 동기화 실패"
          : "동기화 완료";
    render();
    return;
  }
  if (v.previewSource) {
    for (const box of document.querySelectorAll("[data-image]"))
      if (box.dataset.image === v.previewSource) {
        box.replaceChildren();
        if (v.image) {
          const img = el("img", box);
          img.src = v.image;
          img.alt = v.previewSource;
        } else el("small", box, "이 소스의 영상을 불러올 수 없습니다");
        btn(box, "닫기", () => box.remove());
      }
    return;
  }
  if (v.mediaSource) {
    const x = v.progress;
    for (const box of document.querySelectorAll("[data-progress]"))
      if (box.dataset.progress === v.mediaSource) {
        box.textContent = x
          ? x.mediaState.replace("OBS_MEDIA_STATE_", "") +
            "  " +
            timecode(x.mediaCursor) +
            " / " +
            timecode(x.mediaDuration) +
            "  ·  남은 시간 " +
            timecode(x.mediaDuration - x.mediaCursor)
          : "재생 상태 없음";
      }
  }
}
setInterval(() => {
  if (document.hidden) return;
  for (const source of new Set(
    [...document.querySelectorAll("[data-progress]")].map(
      (x) => x.dataset.progress,
    ),
  ))
    send({ op: "progress", source });
  if (
    auto &&
    queued &&
    !popup &&
    !document.activeElement?.matches("input,select,textarea")
  )
    applyUpdate(queued);
}, 900);
setInterval(() => {
  if (auto && !document.hidden) sync(false);
}, 2600);
function summaryPanel(section) {
  const bar = div(section, "row summary");
  el("small", bar, st.collection || "OBS");
  el(
    "small",
    bar,
    "장면 " +
      (st.scenes?.length || 0) +
      " · 입력 " +
      (st.inputs?.length || 0) +
      " · 미디어 " +
      (st.media?.length || 0) +
      " · 전환 " +
      (st.effects?.length || 0),
    "grow",
  );
  if (st.time) el("small", bar, new Date(st.time).toLocaleTimeString("ko-KR"));
  if (st.offline) {
    el(
      "span",
      bar,
      (st.connection || "OBS 미연결") +
        " · 포트 " +
        p.port +
        (st.time ? " · 마지막 목록" : ""),
      "err",
    );
    btn(bar, "장비 설정", () => {
      page = "장비 설정";
      render();
    });
    btn(bar, "다시 연결", () => send({ op: "reconnect" }));
  }
  for (const issue of st.issues || []) el("small", bar, issue, "err");
}

const native = window.chrome?.webview;
const drafts = new Map();
let context = "",
  pinned = false;
function notifyDirty() {
  native?.postMessage(dirty || drafts.size ? "dirty" : "clean");
}
if (native) {
  send = (data) => native.postMessage(JSON.stringify({ context, data }));
  native.addEventListener("message", (event) => {
    const v = event.data;
    if (v.pin !== undefined) {
      pinned = v.pin;
      render();
      return;
    }
    if (v.select) {
      closePicker();
      queued = null;
      revision = "";
      audit = [];
      if (context === v.context) {
        if (!dirty) send({ op: "load" });
        return;
      }
      if (context && dirty)
        drafts.set(context, { s, p: clone(p), password, clear, page });
      context = v.context;
      password = "";
      clear = false;
      dirty = false;
      page = "버튼 설정";
      const draft = drafts.get(context);
      if (draft) {
        newKey = false;
        ({ s, p, password, clear, page } = draft);
        drafts.delete(context);
        dirty = true;
        msg = "저장 전 · 편집 복원";
        render();
      } else {
        msg = "불러오는 중";
        start(v.settings, v.action);
      }
      window.scrollTo(0, 0);
      notifyDirty();
      return;
    }
    if (v.result?.saved) {
      drafts.delete(v.context);
      if (v.context === context && v.result.bound) s = v.result.bound;
    }
    if (context === v.context && v.result) receive(v.result);
    notifyDirty();
  });
  native.postMessage("ready");
} else if (location.hash) {
  const token = location.hash.slice(1);
  send = async (data) => {
    try {
      const r = await fetch("/api", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify(data),
      });
      const v = await r.json();
      if (v.settings) {
        start(v.settings, v.action);
        return;
      }
      receive(v);
    } catch {
      msg = "편집 만료 · Stream Deck에서 다시 열어 주세요";
      message();
    }
  };
  send({ op: "init" });
}

const { JSDOM } = require("jsdom"),
  fs = require("fs"),
  assert = require("assert/strict");
const dir = "com.sunjooan.sj-controller.sdPlugin/";
const { window: w } = new JSDOM(
  fs.readFileSync(dir + "settings.html", "utf8"),
  { runScripts: "outside-only" },
);
w.scrollTo = () => {};
w.setInterval = () => 0;
const events = [];
let push;
w.chrome = {
  webview: {
    postMessage: (m) => events.push(m),
    addEventListener: (_, cb) => (push = (data) => cb({ data })),
  },
};
w.eval(
  fs.readFileSync(dir + "appearance.js", "utf8") +
    "\n" +
    fs.readFileSync(dir + "editor.js", "utf8"),
);
const select = (c) =>
  push({
    select: true,
    context: c,
    action: "com.sunjooan.sj-controller." + c,
    settings: {},
  });
select("camera");
const title = w.document.querySelector("section textarea");
title.value = "센터 카메라";
title.oninput();
const enter = (shiftKey) =>
  title.dispatchEvent(
    new w.KeyboardEvent("keydown", {
      key: "Enter",
      shiftKey,
      bubbles: true,
      cancelable: true,
    }),
  );
title.setSelectionRange(2, 3);
enter(false);
assert.equal(title.value, "센터 카메라");
enter(true);
assert.equal(title.value, "센터\n카메라");
assert.equal(
  w.document.querySelector(".keyPreview").textContent,
  "센터\n카메라",
);
enter(true);
assert.equal(title.value, "센터\n카메라");
assert.equal(events.at(-1), "dirty");
select("mic");
assert.ok(w.document.body.textContent.includes("MIC OBS"));
select("camera");
assert.equal(
  w.document.querySelector("section textarea").value,
  "센터\n카메라",
);
w.document.querySelector("footer .primary").click();
const v = JSON.parse(events.at(-1));
assert.equal(v.context, "camera");
assert.equal(v.data.s.title, "센터\n카메라");
push({ context: "camera", result: { saved: true } });
assert.equal(events.at(-1), "clean");
push({
  select: true,
  context: "legacy",
  action: "com.sunjooan.sj-controller.combo",
  settings: { title: "기존\\n이름", steps: [] },
});
assert.equal(w.document.querySelector("textarea").value, "기존\n이름");
console.log("PASS Shift+Enter, two lines, legacy title");
console.log("PASS native draft isolation, restore and save");

const fs = require("node:fs"),
  path = require("node:path");
const id = "com.sunjooan.sj-controller",
  dir = id + ".sdPlugin/";
const manifest = JSON.parse(fs.readFileSync(dir + "manifest.json"));
const base = manifest.Actions[0];
const entries = {
  switch: "OBS 카메라 · ATEM 연동",
  combo: "버튼 설정",
  mic: "외부 마이크 전환",
  audio: "오디오 라우터",
  live: "LiveCG",
  dsk: "SJ-DSK",
  transition: "OBS 빠른 전환",
  scene: "OBS 장면",
  visible: "OBS 소스 표시",
  atem: "ATEM 카메라 · 매크로",
  media: "Media Cue",
  mute: "OBS 음소거",
  mode: "이전 설정 검토",
  cancel: "전체 대기 취소",
};
Object.assign(manifest, {
  Name: "SJ-Controller Pro",
  Category: "SJ-Controller Pro",
  Version: "2.2.3.0",
  Description: "OBS 33 · ATEM · SunjooAn v2.2.3",
  Actions: Object.entries(entries).map(([key, Name]) => ({
    ...base,
    VisibleInActionsList: key === "combo",
    PropertyInspectorPath: "compact.html",
    Name,
    Tooltip: Name,
    UUID: id + "." + key,
  })),
});
fs.writeFileSync(
  dir + "manifest.json",
  JSON.stringify(manifest, null, 2) + "\n",
);
const result = require("esbuild").buildSync({
  entryPoints: ["streamdeck.cjs"],
  bundle: true,
  platform: "node",
  target: "node20",
  outfile: dir + "plugin.js",
  metafile: true,
  alias: {
    "@julusian/freetype2": "./no-font.cjs",
    threadedclass: "./atem-inline.cjs",
  },
  external: ["bufferutil", "utf-8-validate"],
});
let licenses = "";
for (const lib of new Set(
  Object.keys(result.metafile.inputs)
    .filter((x) => x.includes("node_modules/"))
    .map((x) => x.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)[0]),
)) {
  const f = fs.readdirSync(lib).find((x) => /^licen[sc]e(\..*)?$/i.test(x));
  const pkg = JSON.parse(fs.readFileSync(path.join(lib, "package.json")));
  licenses +=
    "\n" +
    pkg.name +
    " " +
    pkg.version +
    " · " +
    pkg.license +
    "\n" +
    (f ? fs.readFileSync(path.join(lib, f), "utf8") : pkg.author || "") +
    "\n";
  if (!f) console.log("License", lib, pkg.license);
}
fs.writeFileSync(dir + "THIRD-PARTY.txt", licenses);

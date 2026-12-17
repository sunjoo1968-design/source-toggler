const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const path = require("node:path");
module.exports = function editor(keys) {
  let child,
    ready = false,
    current;
  const sessions = new Map();
  const post = (data) => {
    if (ready && child?.stdin.writable)
      child.stdin.write(
        (typeof data === "string" ? data : JSON.stringify(data)) + "\n",
      );
  };
  function show() {
    if (!current || !ready) return;
    const { context, settings, action, focus } = current;
    post({ context, settings, action, select: true });
    if (focus) post("focus");
  }
  function launch() {
    const proc = (child = spawn(path.join(__dirname, "SJEditor.exe"), [], {
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: false,
    }));
    proc.stdin.on("error", () => {});
    const closed = (code) => {
      if (proc !== child) return;
      if (!ready || code === 2)
        current?.reply({
          error: "WebView2 실행 실패 · 브라우저 편집을 사용하세요",
        });
      child = null;
      ready = false;
      current = null;
      sessions.clear();
    };
    proc.on("error", () => closed(2));
    proc.on("exit", closed);
    createInterface({ input: proc.stdout }).on("line", async (line) => {
      if (proc !== child) return;
      if (line === "ready") {
        ready = true;
        show();
        return;
      }
      let m;
      try {
        m = JSON.parse(line);
        const item = sessions.get(m.context);
        if (!item || !keys.has(m.context))
          throw Error("Stream Deck에서 현재 키를 다시 선택하세요");
        const answer = await item.handle(m.data);
        if (answer.saved) item.settings = m.data.s;
        if (child === proc) post({ context: m.context, result: answer });
      } catch (e) {
        if (child === proc)
          post({ context: m?.context, result: { error: e.message } });
      }
    });
  }
  return {
    select(item, auto) {
      if (!child && !item.focus && !auto) return;
      current = item;
      sessions.set(item.context, item);
      if (!child) launch();
      else show();
    },
    forget(c) {
      sessions.delete(c);
    },
    close() {
      post("exit");
    },
  };
};

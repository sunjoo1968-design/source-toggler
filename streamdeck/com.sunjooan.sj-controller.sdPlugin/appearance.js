const KeyLook = (() => {
  const borders = {
    camera: "#49a8ff",
    atem: "#b593ff",
    scene: "#44d6c7",
    transition: "#ffce60",
    visible: "#8cda72",
    mic: "#43dca2",
    audio: "#52d8ff",
    mute: "#ff8787",
    media: "#ff9b56",
    dsk: "#ef85c7",
    live: "#b7cbff",
    cancel: "#ff665c",
  };
  function resolve(s) {
    const type =
      s.steps?.find((a) => a.enabled !== false && a.type !== "wait")?.type ||
      "camera";
    const o = s.appearance || {};
    const color = (x, def) =>
      typeof x === "string" && /^#[\da-f]{6}$/i.test(x) ? x.toLowerCase() : def;
    return {
      background: color(o.background, null),
      border: color(o.border, borders[type] || "#8899aa"),
      text: color(o.text, "#ffffff"),
      size:
        Number.isInteger(o.size) && o.size >= 8 && o.size <= 22 ? o.size : 0,
      hAlign: ["left", "right"].includes(o.hAlign) ? o.hAlign : "center",
      vAlign: ["top", "bottom"].includes(o.vAlign) ? o.vAlign : "middle",
    };
  }
  function format(value, style) {
    const width = (t) =>
      Array.from(t).reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 1 : 0.62), 0);
    let lines = String(value).replace(/\\n/g, "\n").split(/\r?\n/).slice(0, 2);
    if (lines.length === 1 && width(lines[0]) > 5.5) {
      let a = Array.from(lines[0]),
        i = 1;
      while (
        i < a.length &&
        width(a.slice(0, i).join("")) < width(lines[0]) / 2
      )
        i++;
      lines = [a.slice(0, i).join("").trim(), a.slice(i).join("").trim()];
    }
    const size = 2 * (style.size || 12),
      limit =
        (style.hAlign === "center" ? 126 : 108) / (style.size ? size : 16);
    lines = lines.map((l) => {
      if (width(l) <= limit) return l;
      let chars = Array.from(l);
      while (chars.length && width(chars.join("")) + 1 > limit) chars.pop();
      return chars.join("") + "…";
    });
    const fit = Math.floor(
      (style.hAlign === "center" ? 126 : 108) /
        Math.max(1, ...lines.map(width)),
    );
    return {
      lines,
      size: Math.min(size, fit),
      native:
        style.hAlign === "center" &&
        style.vAlign === "middle" &&
        !style.size &&
        style.text === "#ffffff" &&
        fit >= 24,
    };
  }
  return { resolve, format };
})();
if (typeof module !== "undefined") module.exports = KeyLook;

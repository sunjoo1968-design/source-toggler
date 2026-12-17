const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
function openEditor(settings, action, handle, open) {
  const token = crypto.randomBytes(32).toString("hex");
  const server = http.createServer(async (req, res) => {
    const reply = (code, body, type = "application/json") => {
      res.writeHead(code, {
        "Content-Type": type + "; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "default-src 'self';style-src 'self' 'unsafe-inline';frame-ancestors 'none';object-src 'none'",
      });
      res.end(body);
    };
    try {
      const host = "127.0.0.1:" + server.address().port;
      if (req.headers.host !== host) return reply(403, "{}");
      if (
        req.method === "GET" &&
        ["/", "/editor.js", "/appearance.js"].includes(req.url)
      ) {
        const html = req.url === "/";
        return reply(
          200,
          fs.readFileSync(
            path.join(__dirname, html ? "settings.html" : req.url.slice(1)),
          ),
          html ? "text/html" : "text/javascript",
        );
      }
      if (
        req.method !== "POST" ||
        req.url !== "/api" ||
        req.headers.origin !== "http://" + host ||
        req.headers.authorization !== "Bearer " + token
      )
        return reply(403, "{}");
      const chunks = [];
      let bytes = 0;
      for await (const c of req) {
        bytes += c.length;
        if (bytes > 2000000) return reply(413, "{}");
        chunks.push(c);
      }
      const v = JSON.parse(Buffer.concat(chunks));
      if (v.op === "init")
        return reply(200, JSON.stringify({ settings, action }));
      if (v.op === "open") return reply(403, "{}");
      const result = await handle(v);
      if (result.saved) settings = v.s;
      reply(200, JSON.stringify(result));
    } catch (e) {
      reply(400, JSON.stringify({ error: e.message }));
    }
  });
  server.on("error", () => server.close());
  server.listen(0, "127.0.0.1", () =>
    open("http://127.0.0.1:" + server.address().port + "/#" + token),
  );
  setTimeout(() => server.close(), 3600000).unref();
  return server;
}
module.exports = { openEditor };

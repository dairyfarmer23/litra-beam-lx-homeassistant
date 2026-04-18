#!/usr/bin/env node
// HTTP wrapper around the `litra` (Rust) CLI so Home Assistant (in Docker)
// can control the Logitech Litra Beam LX — BOTH the front key light and the
// rear RGB backlight panel — plugged into this Mac.
//
// Endpoints (POST unless noted):
//   /on                               -> front on + back on
//   /off                              -> front off + back off
//   /toggle                           -> front toggle (does not touch back)
//   /brightness?v=<1-100>             -> front brightness, percent
//   /temperature?v=<2700-6500>        -> front temperature, kelvin
//   /back-on                          -> back panel on
//   /back-off                         -> back panel off
//   /back-toggle                      -> back panel toggle
//   /back-brightness?v=<1-100>        -> back brightness, percent
//   /back-color?color=<name|hex>      -> back color (e.g. red, "#ff8800")
//   /status                           -> GET, litra devices table
//   /healthz                          -> GET, no auth
//
// Auth: header X-Auth: <token>  (token from env LITRA_TOKEN or file LITRA_TOKEN_FILE)

const http = require("http");
const fs = require("fs");
const { execFile } = require("child_process");
const url = require("url");

let TOKEN = process.env.LITRA_TOKEN;
if (!TOKEN && process.env.LITRA_TOKEN_FILE) {
  TOKEN = fs.readFileSync(process.env.LITRA_TOKEN_FILE, "utf8").trim();
}
if (!TOKEN) TOKEN = "change-me-please";

const PORT = parseInt(process.env.LITRA_PORT || "8765", 10);
const LITRA = "/opt/homebrew/bin/litra";

function run(args) {
  return new Promise((resolve, reject) => {
    execFile(LITRA, args, { timeout: 5000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve((stdout || "").trim());
    });
  });
}

function send(res, code, body) {
  res.writeHead(code, { "Content-Type": "text/plain" });
  res.end(body);
}

function intArg(v) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? String(n) : null;
}

// 7-zone rainbow across the Beam LX back panel.
const RAINBOW = [
  ["1", "red"],
  ["2", "orange"],
  ["3", "yellow"],
  ["4", "green"],
  ["5", "cyan"],
  ["6", "blue"],
  ["7", "purple"],
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// HID firmware can't accept rapid-fire zone writes — we've observed later zones
// getting dropped when commands fire in < ~300ms intervals. Small delay between
// each zone keeps the device happy.
const ZONE_DELAY_MS = 300;

async function paintRainbow() {
  for (const [zone, color] of RAINBOW) {
    try { await run(["back-color", "--color", color, "--zone", zone]); }
    catch (_) {}
    await sleep(ZONE_DELAY_MS);
  }
}

// Beam LX firmware's `back-off` HID command does not reliably power-cycle
// the back panel on this hardware. As a workaround we paint every zone black,
// which visually blanks the panel regardless of back-on state.
async function paintBlack() {
  for (let z = 1; z <= 7; z++) {
    try { await run(["back-color", "--value", "000000", "--zone", String(z)]); }
    catch (_) {}
    await sleep(ZONE_DELAY_MS);
  }
}

const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  const path = parsed.pathname;
  const q = parsed.query;
  const qs = Object.keys(q).length ? "?" + new URLSearchParams(q).toString() : "";
  if (path !== "/healthz") {
    console.log(`${new Date().toISOString()} ${req.method} ${path}${qs}`);
  }

  if (path !== "/healthz" && req.headers["x-auth"] !== TOKEN) {
    return send(res, 401, "unauthorized");
  }

  if (path === "/healthz") return send(res, 200, "ok");

  if (path === "/status" && req.method === "GET") {
    try { return send(res, 200, await run(["devices"])); }
    catch (e) { return send(res, 500, e.message); }
  }

  if (req.method !== "POST") return send(res, 405, "method not allowed");

  try {
    switch (path) {
      case "/on": {
        await run(["on"]);
        try { await paintRainbow(); } catch (_) {}
        try { await run(["back-brightness", "--percentage", "80"]); } catch (_) {}
        try { await run(["back-on"]); } catch (_) {}
        return send(res, 200, "on");
      }
      case "/rainbow": {
        try { await paintRainbow(); } catch (_) {}
        try { await run(["back-brightness", "--percentage", "80"]); } catch (_) {}
        try { await run(["back-on"]); } catch (_) {}
        return send(res, 200, "rainbow");
      }
      case "/off": {
        try { await paintBlack(); } catch (_) {}
        try { await run(["back-off"]); } catch (_) {}
        await run(["off"]);
        return send(res, 200, "off");
      }
      case "/toggle":
        await run(["toggle"]);
        return send(res, 200, "toggle");
      case "/brightness": {
        const v = intArg(q.v);
        if (!v) return send(res, 400, "missing v");
        await run(["brightness", "--percentage", v]);
        return send(res, 200, `brightness=${v}`);
      }
      case "/temperature": {
        const v = intArg(q.v);
        if (!v) return send(res, 400, "missing v");
        await run(["temperature", "--value", v]);
        return send(res, 200, `temperature=${v}`);
      }
      case "/back-on":
        await run(["back-on"]);
        return send(res, 200, "back-on");
      case "/back-off":
        await run(["back-off"]);
        return send(res, 200, "back-off");
      case "/back-toggle":
        await run(["back-toggle"]);
        return send(res, 200, "back-toggle");
      case "/back-brightness": {
        const v = intArg(q.v);
        if (!v) return send(res, 400, "missing v");
        await run(["back-brightness", "--percentage", v]);
        return send(res, 200, `back-brightness=${v}`);
      }
      case "/back-color": {
        const c = String(q.color || "").trim();
        if (!c) return send(res, 400, "missing color");
        // Accept either a named color or a hex value (#rrggbb)
        if (c.startsWith("#")) await run(["back-color", "--value", c]);
        else                    await run(["back-color", "--color", c]);
        return send(res, 200, `back-color=${c}`);
      }
      default:
        return send(res, 404, "not found");
    }
  } catch (e) {
    return send(res, 500, e.message);
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`litra-bridge listening on 0.0.0.0:${PORT}`);
});

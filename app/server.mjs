import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const UPLOADS_DIR = path.join(PUBLIC_DIR, "uploads");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const PORT = Number(process.env.PORT || 5177);
const OPEN_BROWSER = process.argv.includes("--open") || process.env.OPEN_BROWSER === "1";

function openInBrowser(url) {
  try {
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
    }
  } catch {}
}

function getLanUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === "IPv4" && !net.internal) {
        urls.push(`http://${net.address}:${port}/`);
      }
    }
  }
  return urls;
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".task": "application/octet-stream",
  ".psd": "application/octet-stream",
};

// Active custom PSD + builtin mesh keyforms shared live with OBS Browser Sources
let activePsdInfo = {
  mode: "builtin", // "builtin" | "psd"
  url: null,
  filename: null,
  config: null,
  builtinKeyforms: null,
  stamp: 0,
};

function readRawBody(req, maxBytes = 150 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (ch) => {
      total += ch.length;
      if (total > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(ch);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

let wss = null;

function broadcastObs(payloadObj, excludeWs = null) {
  if (!wss) return;
  const text = JSON.stringify(payloadObj);
  for (const client of wss.clients) {
    if (client !== excludeWs && client.readyState === 1) {
      client.send(text);
    }
  }
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

  // === API: Get currently active model info (for OBS auto-sync on load) ===
  if (req.method === "GET" && urlPath === "/api/active-model") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" });
    res.end(JSON.stringify(activePsdInfo));
    return;
  }

  // === API: Upload custom .PSD binary from browser so OBS Browser Source loads it automatically ===
  if (req.method === "POST" && urlPath === "/api/upload-psd") {
    try {
      const buf = await readRawBody(req);
      const rawName = decodeURIComponent(String(req.headers["x-filename"] || "custom.psd"));
      const safeName = path.basename(rawName).replace(/[^\wа-яА-ЯёЁ.\- ]+/g, "_") || "custom.psd";
      const outFile = path.join(UPLOADS_DIR, "active.psd");
      fs.writeFileSync(outFile, buf);

      const stamp = Date.now();
      activePsdInfo = {
        mode: "psd",
        url: `/uploads/active.psd?t=${stamp}`,
        filename: safeName,
        config: null,
        stamp,
      };
      broadcastObs({ type: "model_sync", model: activePsdInfo });

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, model: activePsdInfo, bytes: buf.length }));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  // === API: Upload custom PNG/WebP/JPG accessory layer so OBS Browser Source loads it live ===
  if (req.method === "POST" && urlPath === "/api/upload-accessory") {
    try {
      const buf = await readRawBody(req, 25 * 1024 * 1024);
      const rawName = decodeURIComponent(String(req.headers["x-filename"] || "accessory.png"));
      const base = path.basename(rawName).replace(/[^\wа-яА-ЯёЁ.\- ]+/g, "_") || "accessory.png";
      const ext = path.extname(base).toLowerCase();
      const safeExt = [".png", ".webp", ".jpg", ".jpeg"].includes(ext) ? ext : ".png";
      const id = `acc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const storedName = `${id}${safeExt}`;
      fs.writeFileSync(path.join(UPLOADS_DIR, storedName), buf);

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({
        ok: true,
        id,
        name: base.replace(/\.[^.]+$/, ""),
        url: `/uploads/${storedName}`,
        bytes: buf.length,
      }));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  // === API: Delete uploaded accessory file ===
  if (req.method === "DELETE" && urlPath.startsWith("/api/accessory/")) {
    try {
      const safeId = path.basename(urlPath.slice("/api/accessory/".length));
      if (/^acc_[a-z0-9_]+$/i.test(safeId)) {
        for (const ext of [".png", ".webp", ".jpg", ".jpeg"]) {
          const p = path.join(UPLOADS_DIR, `${safeId}${ext}`);
          if (fs.existsSync(p)) fs.unlinkSync(p);
        }
      }
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  // === API: Switch model mode (builtin or export PSD) or update PSD rig config ===
  if (req.method === "POST" && urlPath === "/api/model-state") {
    try {
      const raw = await readRawBody(req, 5 * 1024 * 1024);
      const body = JSON.parse(raw.toString("utf8"));
      if (body.mode === "builtin") {
        activePsdInfo = {
          mode: "builtin",
          url: null,
          filename: null,
          config: null,
          builtinKeyforms: body.builtinKeyforms !== undefined ? body.builtinKeyforms : activePsdInfo.builtinKeyforms,
          stamp: Date.now(),
        };
      } else if (body.mode === "psd") {
        activePsdInfo = {
          mode: "psd",
          url: body.url || activePsdInfo.url,
          filename: body.filename || activePsdInfo.filename,
          config: body.config !== undefined ? body.config : activePsdInfo.config,
          builtinKeyforms: activePsdInfo.builtinKeyforms,
          stamp: Date.now(),
        };
      }
      broadcastObs({ type: "model_sync", model: activePsdInfo });
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, model: activePsdInfo }));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  // === Static file server ===
  const filePath = path.join(PUBLIC_DIR, urlPath === "/" ? "index.html" : urlPath);
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  const headers = {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": ext === ".wasm" || ext === ".task" ? "public, max-age=86400" : "no-cache",
    "Access-Control-Allow-Origin": "*",
  };
  if (ext === ".psd" && urlPath.startsWith("/export/")) {
    headers["Content-Disposition"] = `attachment; filename="${path.basename(resolved)}"`;
  }
  res.writeHead(200, headers);
  fs.createReadStream(resolved).pipe(res);
});

// Low-latency WebSocket relay: Controller browser -> OBS Browser Source(s)
wss = new WebSocketServer({ server, path: "/ws" });
let latestPoseState = null;

wss.on("connection", (ws, req) => {
  const isObs = (req.url || "").includes("role=obs");
  ws.role = isObs ? "obs" : "controller";

  if (isObs) {
    ws.send(JSON.stringify({ type: "model_sync", model: activePsdInfo }));
    if (latestPoseState) ws.send(latestPoseState);
  }

  ws.on("message", (data) => {
    const text = typeof data === "string" ? data : data.toString("utf8");
    latestPoseState = text;
    for (const client of wss.clients) {
      if (client !== ws && client.readyState === 1) {
        client.send(text);
      }
    }
  });
});

server.on("error", (err) => {
  if (err?.code === "EADDRINUSE") {
    console.error(`\n[!] Порт ${PORT} уже занят (возможно, VTuber Studio уже запущена).`);
    console.error(`    Просто открой http://localhost:${PORT}/ или запусти с другим портом: PORT=5188 node server.mjs\n`);
    if (OPEN_BROWSER) openInBrowser(`http://localhost:${PORT}/`);
    process.exit(0);
  }
  console.error("Ошибка сервера:", err);
  process.exit(1);
});

server.listen(PORT, "0.0.0.0", () => {
  const mainUrl = `http://localhost:${PORT}/`;
  console.log(`\n=== VTuber Studio Live2D / Inochi2D Editor запущена ===`);
  console.log(`ОС / Node.js:                        ${process.platform} / ${process.version}`);
  console.log(`Пульт + Риггер PSD:                  ${mainUrl}`);
  console.log(`OBS Browser Source (прозрачный фон): ${mainUrl}?obs=1`);
  console.log(`OBS Хромакей (зелёный фон):          ${mainUrl}?obs=1&bg=green`);
  const lan = getLanUrls(PORT);
  if (lan.length) {
    console.log(`Доступ по локальной сети (2-й ПК):   ${lan[0]}?obs=1`);
  }
  console.log(``);
  if (OPEN_BROWSER) openInBrowser(mainUrl);
});

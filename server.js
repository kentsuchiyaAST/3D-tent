const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = path.join(__dirname, "data", "designs");

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
};

fs.mkdirSync(DATA_DIR, { recursive: true });

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendText(res, statusCode, body) {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function safePublicPath(urlPath) {
  const pathname = urlPath === "/" ? "/index.html" : urlPath;
  const normalized = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!normalized.startsWith(PUBLIC_DIR)) {
    return null;
  }
  return normalized;
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("Request body too large."));
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

async function handleConfig(res) {
  sendJson(res, 200, {
    cesiumIonToken: process.env.CESIUM_ION_TOKEN || "",
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || "",
    googleTilesRootUrl: "https://tile.googleapis.com/v1/3dtiles/root.json",
    appName: "Tent Designer App",
  });
}

async function handleGeocode(res, requestUrl) {
  const query = requestUrl.searchParams.get("q");
  const apiKey = process.env.GOOGLE_MAPS_API_KEY || "";

  if (!apiKey) {
    sendJson(res, 500, {
      error: "Missing GOOGLE_MAPS_API_KEY. Set it before using geocoding.",
    });
    return;
  }

  if (!query || !query.trim()) {
    sendJson(res, 400, { error: "Missing q query parameter." });
    return;
  }

  const googleUrl = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  googleUrl.searchParams.set("address", query.trim());
  googleUrl.searchParams.set("key", apiKey);

  try {
    const upstream = await fetch(googleUrl);
    const payload = await upstream.json();
    sendJson(res, upstream.status, payload);
  } catch (error) {
    sendJson(res, 502, {
      error: "Failed to reach Google Geocoding API.",
      detail: error.message,
    });
  }
}

function listDesigns() {
  const files = fs.readdirSync(DATA_DIR, { withFileTypes: true });
  return files
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => {
      const filePath = path.join(DATA_DIR, entry.name);
      const contents = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return {
        id: contents.id,
        name: contents.name,
        createdAt: contents.createdAt,
        updatedAt: contents.updatedAt,
        address: contents.state?.address || "",
      };
    })
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

async function handleDesigns(req, res) {
  if (req.method === "GET") {
    sendJson(res, 200, { items: listDesigns() });
    return;
  }

  if (req.method !== "POST") {
    sendText(res, 405, "Method Not Allowed");
    return;
  }

  try {
    const raw = await readRequestBody(req);
    const data = JSON.parse(raw || "{}");
    const state = data.state || {};
    const name = String(data.name || "Untitled design").trim();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const record = {
      id,
      name,
      createdAt: now,
      updatedAt: now,
      state,
      source: "host-app",
    };
    fs.writeFileSync(
      path.join(DATA_DIR, `${id}.json`),
      JSON.stringify(record, null, 2),
      "utf8"
    );
    sendJson(res, 201, record);
  } catch (error) {
    sendJson(res, 400, { error: "Invalid design payload.", detail: error.message });
  }
}

async function handleDesignById(res, id) {
  const filePath = path.join(DATA_DIR, `${id}.json`);
  if (!fs.existsSync(filePath)) {
    sendJson(res, 404, { error: "Design not found." });
    return;
  }

  const contents = JSON.parse(fs.readFileSync(filePath, "utf8"));
  sendJson(res, 200, contents);
}

function serveStatic(res, requestUrl) {
  const filePath = safePublicPath(requestUrl.pathname);
  if (!filePath) {
    sendText(res, 403, "Forbidden");
    return;
  }

  let resolvedPath = filePath;
  if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isDirectory()) {
    resolvedPath = path.join(resolvedPath, "index.html");
  }

  if (!fs.existsSync(resolvedPath)) {
    sendText(res, 404, "Not Found");
    return;
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  const mimeType = MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": mimeType });
  fs.createReadStream(resolvedPath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);

  if (requestUrl.pathname === "/api/tent-designer/config") {
    await handleConfig(res);
    return;
  }

  if (requestUrl.pathname === "/api/tent-designer/geocode") {
    await handleGeocode(res, requestUrl);
    return;
  }

  if (requestUrl.pathname === "/api/tent-designs") {
    await handleDesigns(req, res);
    return;
  }

  if (requestUrl.pathname.startsWith("/api/tent-designs/")) {
    const id = requestUrl.pathname.split("/").pop();
    await handleDesignById(res, id);
    return;
  }

  serveStatic(res, requestUrl);
});

server.listen(PORT, () => {
  console.log(`Tent Designer App running at http://localhost:${PORT}`);
});

const L = 51, W = 10, EH = 1.0, RH = 2.575, BAY = 1.5, NF = 35;
const BRACED = new Set([1, 7, 13, 19, 25, 31, 34]);
const DW = 0.9, DH = 1.4, DTH = 1.492, DSHP = 0.25, PH = 0.4, RLEN = 3.0, RLVL = 0.8, RWID = 0.8;
const DOCK_TY = [(1.452 + 2.819) / 2, (3.679 + 5.0) / 2, (5.0 + 6.321) / 2, (7.181 + 8.548) / 2];
const GP = [{ y: 0, t: "C" }, { y: 1.452, t: "S" }, { y: 2.819, t: "S" }, { y: 3.679, t: "M" }, { y: 5.0, t: "M" }, { y: 6.321, t: "M" }, { y: 7.181, t: "S" }, { y: 8.548, t: "S" }, { y: 10, t: "C" }];
const JY = W / 4, JZ = (EH + RH) / 2, U2M = 3.048;

let viewer = null;
let baseLat = null;
let baseLng = null;
let config = null;
let currentAddress = "";

const vis = { fabric: true, struct: true, dock: true };
const layers = { fabric: [], struct: [], dock: [] };

const el = {
  addr: document.getElementById("addr"),
  err: document.getElementById("err"),
  setup: document.getElementById("setup"),
  loading: document.getElementById("loading"),
  lmsg: document.getElementById("lmsg"),
  ui: document.getElementById("ui"),
  dbg: document.getElementById("dbg"),
  rot: document.getElementById("rot"),
  rotN: document.getElementById("rot-n"),
  ox: document.getElementById("ox"),
  oy: document.getElementById("oy"),
  alt: document.getElementById("alt"),
  oxV: document.getElementById("ox-v"),
  oyV: document.getElementById("oy-v"),
  altV: document.getElementById("alt-v"),
  startBtn: document.getElementById("start-btn"),
  focusBtn: document.getElementById("focus-btn"),
};

function notify(type, payload = {}) {
  if (window.parent !== window) {
    window.parent.postMessage({ type, payload }, window.location.origin);
  }
}

function dbg(html) {
  el.dbg.style.display = "block";
  el.dbg.innerHTML = html;
}

function clampRot(value) {
  const parsed = parseFloat(value);
  if (Number.isNaN(parsed)) return 0;
  return Math.max(0, Math.min(360, Math.round(parsed)));
}

function getRotValue() {
  return clampRot(el.rotN.value);
}

function syncRotFromSlider() {
  const value = clampRot(el.rot.value);
  el.rotN.value = value;
  redraw();
}

function syncSliderOnly() {
  el.rot.value = clampRot(el.rotN.value);
}

function commitRot() {
  const value = clampRot(el.rotN.value);
  el.rotN.value = value;
  el.rot.value = value;
  redraw();
}

function onRotKey(event) {
  if (event.key === "Enter") {
    commitRot();
    el.rotN.blur();
    return;
  }
  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    event.preventDefault();
    const delta = event.key === "ArrowUp" ? 1 : -1;
    const value = clampRot(el.rotN.value) + delta;
    el.rotN.value = Math.max(0, Math.min(360, value));
    el.rot.value = el.rotN.value;
    redraw();
  }
}

function postH(q) {
  return q.t === "M" ? EH + Math.min(q.y, W - q.y) / (W / 2) * (RH - EH) : EH;
}

function currentState(ready = true) {
  return {
    ready,
    address: currentAddress,
    baseLat,
    baseLng,
    rotation: getRotValue(),
    offsetX: parseFloat(el.ox.value),
    offsetY: parseFloat(el.oy.value),
    altitude: parseFloat(el.alt.value),
    visibleLayers: { ...vis },
  };
}

function pt(x, y, z, rot, ox, oy, alt) {
  const r = rot * Math.PI / 180;
  const lx = (x - L / 2) * U2M;
  const ly = (y - W / 2) * U2M;
  const ex = lx * Math.cos(r) - ly * Math.sin(r) + ox;
  const ny = lx * Math.sin(r) + ly * Math.cos(r) + oy;
  const latR = baseLat * Math.PI / 180;
  return Cesium.Cartesian3.fromDegrees(
    baseLng + ex / (111320 * Math.cos(latR)),
    baseLat + ny / 111320,
    alt + z * U2M
  );
}

function seg(layer, x1, y1, z1, x2, y2, z2, hex, width, rot, ox, oy, alt) {
  const color = Cesium.Color.fromCssColorString(hex);
  const entity = viewer.entities.add({
    polyline: {
      positions: [pt(x1, y1, z1, rot, ox, oy, alt), pt(x2, y2, z2, rot, ox, oy, alt)],
      width: width || 2,
      material: new Cesium.ColorMaterialProperty(color),
      depthFailMaterial: new Cesium.ColorMaterialProperty(color.withAlpha(0.35)),
      arcType: Cesium.ArcType.NONE,
      clampToGround: false,
    }
  });
  entity.show = vis[layer];
  layers[layer].push(entity);
}

function poly(layer, positions, hex, alpha, rot, ox, oy, alt) {
  const color = Cesium.Color.fromCssColorString(hex).withAlpha(alpha);
  const entity = viewer.entities.add({
    polygon: {
      hierarchy: new Cesium.PolygonHierarchy(positions.map(([x, y, z]) => pt(x, y, z, rot, ox, oy, alt))),
      perPositionHeight: true,
      material: color,
      outline: false,
    }
  });
  entity.show = vis[layer];
  layers[layer].push(entity);
}

function drawTent(rot, ox, oy, alt) {
  viewer.entities.removeAll();
  layers.fabric = [];
  layers.struct = [];
  layers.dock = [];
  const ss = (layer, x1, y1, z1, x2, y2, z2, color, width) => seg(layer, x1, y1, z1, x2, y2, z2, color, width, rot, ox, oy, alt);
  const pp = (layer, points, color, alpha) => poly(layer, points, color, alpha, rot, ox, oy, alt);

  for (let f = 0; f < NF; f += 1) {
    const x0 = f * BAY, x1 = (f + 1) * BAY;
    pp("fabric", [[x0, 0, EH], [x1, 0, EH], [x1, W / 2, RH], [x0, W / 2, RH]], "#ffffff", 1);
    pp("fabric", [[x0, W / 2, RH], [x1, W / 2, RH], [x1, W, EH], [x0, W, EH]], "#ffffff", 1);
    pp("fabric", [[x0, 0, 0], [x1, 0, 0], [x1, 0, EH], [x0, 0, EH]], "#ffffff", 1);
    pp("fabric", [[x0, W, 0], [x1, W, 0], [x1, W, EH], [x0, W, EH]], "#ffffff", 1);
  }
  pp("fabric", [[0, 0, 0], [0, 0, EH], [0, W / 2, RH], [0, W, EH], [0, W, 0]], "#ffffff", 1);
  pp("fabric", [[L, 0, 0], [L, 0, EH], [L, W / 2, RH], [L, W, EH], [L, W, 0]], "#ffffff", 1);

  for (let f = 0; f < NF; f += 1) {
    ss("struct", f * BAY, W, 0, f * BAY, W, EH, "#888888", 1.5);
    ss("struct", f * BAY, W / 2, RH, f * BAY, W, EH, "#999999", 1.5);
    ss("struct", f * BAY, 0, EH, f * BAY, W / 2, RH, "#ffffff", 2.5);
    ss("struct", f * BAY, 0, 0, f * BAY, 0, EH, f === 0 || f === NF - 1 ? "#ffffff" : "#cccccc", f === 0 || f === NF - 1 ? 3.5 : 2);
  }
  ss("struct", 0, W, EH, L, W, EH, "#aaaaaa", 2);
  ss("struct", 0, W, 0, L, W, 0, "#888888", 1.2);
  ss("struct", 0, W / 2, RH, L, W / 2, RH, "#ffffff", 4);
  ss("struct", 0, 0, EH, L, 0, EH, "#ffffff", 3.5);
  ss("struct", 0, 0, 0, L, 0, 0, "#cccccc", 2);

  for (const brace of BRACED) {
    const x0 = (brace - 1) * BAY, x1 = brace * BAY;
    ss("struct", x0, W, 0, x1, W, EH, "#666666", 1.2);
    ss("struct", x0, W, EH, x1, W, 0, "#666666", 1.2);
    ss("struct", x0, 0, 0, x1, 0, EH, "#55aaff", 2);
    ss("struct", x0, 0, EH, x1, 0, 0, "#55aaff", 2);
  }

  for (let q = 1; q <= 7; q += 1) {
    const t = q / 8;
    ss("struct", 0, W / 2 + t * W / 2, RH - t * (RH - EH), L, W / 2 + t * W / 2, RH - t * (RH - EH), "#888888", 1.2);
    ss("struct", 0, t * W / 2, EH + t * (RH - EH), L, t * W / 2, EH + t * (RH - EH), "#dddddd", 1.5);
  }

  function gable(gx, primary) {
    const wc = primary ? "#ffffff" : "#aaaaaa";
    const mc = primary ? "#cccccc" : "#888888";
    ss("struct", gx, 0, 0, gx, W, 0, "#555555", 1.2);
    for (const point of GP) {
      ss("struct", gx, point.y, 0, gx, point.y, postH(point), point.t === "C" ? wc : point.t === "M" ? mc : "#bbbbbb", point.t === "C" ? 3 : 2);
    }
    ss("struct", gx, 0, EH, gx, W, EH, wc, 2.5);
    ss("struct", gx, 0, EH, gx, JY, JZ, wc, 3);
    ss("struct", gx, JY, JZ, gx, W / 2, RH, wc, 3);
    ss("struct", gx, W, EH, gx, W - JY, JZ, mc, 2);
    ss("struct", gx, W - JY, JZ, gx, W / 2, RH, mc, 2);
    ss("struct", gx, 0, 0, gx, 0, EH, wc, primary ? 4 : 2.5);
    ss("struct", gx, W, 0, gx, W, EH, mc, 2);
  }

  function dock(centerY) {
    const hw = DW / 2, hrw = RWID / 2, hh = 0.25;
    const D = "#44aaff", R = "#3388ee", H = "#77bbff";
    const sd = (x1, y1, z1, x2, y2, z2, color, width) => ss("dock", x1, y1, z1, x2, y2, z2, color, width);
    sd(0, centerY - hw, 0, 0, centerY - hw, DH, D, 2.5); sd(0, centerY + hw, 0, 0, centerY + hw, DH, D, 2.5);
    sd(0, centerY - hw, DH, 0, centerY + hw, DH, D, 2.5); sd(0, centerY - hw, DH, 0, centerY - hw, DTH, D, 2);
    sd(0, centerY + hw, DH, 0, centerY + hw, DTH, D, 2); sd(0, centerY - hw, DTH, 0, centerY + hw, DTH, D, 2.5);
    sd(DSHP, centerY - hw, 0, DSHP, centerY + hw, 0, D, 2); sd(DSHP, centerY - hw, 0, DSHP, centerY - hw, DTH, D, 2);
    sd(DSHP, centerY + hw, 0, DSHP, centerY + hw, DTH, D, 2); sd(DSHP, centerY - hw, DTH, DSHP, centerY + hw, DTH, D, 2);
    sd(0, centerY - hw, 0, DSHP, centerY - hw, 0, D, 2); sd(0, centerY + hw, 0, DSHP, centerY + hw, 0, D, 2);
    sd(0, centerY - hw, DTH, DSHP, centerY - hw, DTH, D, 2); sd(0, centerY + hw, DTH, DSHP, centerY + hw, DTH, D, 2);
    sd(0, centerY - hw, PH, DSHP, centerY - hw, PH, D, 2); sd(0, centerY + hw, PH, DSHP, centerY + hw, PH, D, 2);
    sd(0, centerY - hw, PH, 0, centerY + hw, PH, D, 2); sd(DSHP, centerY - hw, PH, DSHP, centerY + hw, PH, D, 2);
    sd(0, centerY - hrw, PH, RLEN, centerY - hrw, 0, R, 2.5); sd(0, centerY + hrw, PH, RLEN, centerY + hrw, 0, R, 2.5);
    for (let i = 1; i <= 4; i += 1) {
      const t = i / 5, rx = RLEN * t, rv = PH * (1 - t);
      sd(rx, centerY - hrw, rv, rx, centerY + hrw, rv, R, 1.8);
    }
    sd(RLEN, centerY - hrw, 0, RLEN + RLVL, centerY - hrw, 0, R, 2); sd(RLEN, centerY + hrw, 0, RLEN + RLVL, centerY + hrw, 0, R, 2);
    sd(RLEN + RLVL, centerY - hrw, 0, RLEN + RLVL, centerY + hrw, 0, R, 2);
    sd(0, centerY - hrw, PH + hh, RLEN, centerY - hrw, hh, H, 1.5); sd(0, centerY + hrw, PH + hh, RLEN, centerY + hrw, hh, H, 1.5);
    for (let i = 0; i <= 5; i += 1) {
      const t = i / 5, rx = RLEN * t, rv = PH * (1 - t);
      sd(rx, centerY - hrw, rv, rx, centerY - hrw, rv + hh, H, 1.2);
      sd(rx, centerY + hrw, rv, rx, centerY + hrw, rv + hh, H, 1.2);
    }
    sd(RLEN, centerY - hrw, hh, RLEN + RLVL, centerY - hrw, hh, H, 1.5); sd(RLEN, centerY + hrw, hh, RLEN + RLVL, centerY + hrw, hh, H, 1.5);
  }

  gable(0, true);
  gable(L, false);
  for (const ty of DOCK_TY) dock(ty);
  dbg(`Entities: ${viewer.entities.values.length}<br>Location: ${baseLat.toFixed(5)}, ${baseLng.toFixed(5)}<br>Rotation: ${rot}&deg; | Altitude: ${alt}m`);
}

function redraw() {
  if (!viewer || !baseLat) return;
  const rot = getRotValue();
  const ox = parseFloat(el.ox.value);
  const oy = parseFloat(el.oy.value);
  const alt = parseFloat(el.alt.value);
  el.oxV.textContent = `${ox}m`;
  el.oyV.textContent = `${oy}m`;
  el.altV.textContent = `${alt}m`;
  drawTent(rot, ox, oy, alt);
  notify("stateChange", currentState());
}

function toggleLayer(key) {
  vis[key] = !vis[key];
  layers[key].forEach((entity) => { entity.show = vis[key]; });
  document.getElementById(`t-${key}`).classList.toggle("off", !vis[key]);
  notify("stateChange", currentState());
}

function flyTo() {
  if (!viewer || !baseLat) return;
  const alt = parseFloat(el.alt.value);
  const rot = getRotValue();
  const ox = parseFloat(el.ox.value);
  const oy = parseFloat(el.oy.value);
  const latR = baseLat * Math.PI / 180;
  viewer.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(baseLng + ox / (111320 * Math.cos(latR)), baseLat + oy / 111320, alt + 280),
    orientation: { heading: Cesium.Math.toRadians(rot), pitch: Cesium.Math.toRadians(-45), roll: 0 },
    duration: 1.5,
  });
}

async function loadConfig() {
  const response = await fetch("/api/tent-designer/config");
  config = await response.json();
}

async function geocodeAddress(address) {
  const response = await fetch(`/api/tent-designer/geocode?q=${encodeURIComponent(address)}`);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Geocoding request failed.");
  if (payload.status !== "OK") throw new Error(`Address not found: ${payload.status}`);
  return payload.results[0].geometry.location;
}

async function start() {
  const address = el.addr.value.trim();
  if (!address) {
    el.err.textContent = "Please enter an address.";
    return;
  }
  el.err.textContent = "";
  el.setup.style.display = "none";
  el.loading.style.display = "flex";

  try {
    if (!config) await loadConfig();
    if (!config.cesiumIonToken) throw new Error("Missing CESIUM_ION_TOKEN on the server.");
    if (!config.googleMapsApiKey) throw new Error("Missing GOOGLE_MAPS_API_KEY on the server.");

    el.lmsg.textContent = "Locating address...";
    const location = await geocodeAddress(address);
    currentAddress = address;
    baseLat = location.lat;
    baseLng = location.lng;

    el.lmsg.textContent = "Initializing Cesium...";
    Cesium.Ion.defaultAccessToken = config.cesiumIonToken;
    if (viewer) viewer.destroy();
    viewer = new Cesium.Viewer("cesiumContainer", {
      timeline: false,
      animation: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      imageryProvider: false,
      baseLayer: false,
    });
    viewer.scene.globe.show = false;

    el.lmsg.textContent = "Loading 3D tiles...";
    const tilesUrl = `${config.googleTilesRootUrl}?key=${encodeURIComponent(config.googleMapsApiKey)}`;
    const tileset = await Cesium.Cesium3DTileset.fromUrl(tilesUrl, { showCreditsOnScreen: true });
    viewer.scene.primitives.add(tileset);
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(baseLng, baseLat, 400),
      orientation: { heading: 0, pitch: Cesium.Math.toRadians(-50), roll: 0 },
    });

    el.lmsg.textContent = "Detecting ground elevation...";
    await new Promise((resolve) => setTimeout(resolve, 3500));
    const cx = viewer.canvas.clientWidth / 2, cy = viewer.canvas.clientHeight / 2;
    const picked = viewer.scene.pickPosition(new Cesium.Cartesian2(cx, cy));
    if (picked) {
      const carto = Cesium.Cartographic.fromCartesian(picked);
      const h = Math.round(carto.height);
      if (h > -100 && h < 5000) {
        el.alt.value = h;
        el.altV.textContent = `${h}m`;
      }
    }

    el.loading.style.display = "none";
    el.ui.style.display = "flex";
    redraw();
  } catch (error) {
    el.loading.style.display = "none";
    el.setup.style.display = "flex";
    el.err.textContent = error.message;
    notify("error", { message: error.message });
    console.error(error);
  }
}

el.addr.addEventListener("keydown", (event) => { if (event.key === "Enter") start(); });
el.startBtn.addEventListener("click", start);
el.focusBtn.addEventListener("click", flyTo);
el.rot.addEventListener("input", syncRotFromSlider);
el.rotN.addEventListener("input", syncSliderOnly);
el.rotN.addEventListener("blur", commitRot);
el.rotN.addEventListener("keydown", onRotKey);
el.ox.addEventListener("input", redraw);
el.oy.addEventListener("input", redraw);
el.alt.addEventListener("input", redraw);
document.getElementById("t-fabric").addEventListener("click", () => toggleLayer("fabric"));
document.getElementById("t-struct").addEventListener("click", () => toggleLayer("struct"));
document.getElementById("t-dock").addEventListener("click", () => toggleLayer("dock"));
notify("ready", {});

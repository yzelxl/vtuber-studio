import { FaceLandmarker, FilesetResolver } from "./mediapipe/vision_bundle.mjs";
import { MeshWarper, KEYFORM_KEYS, KEYFORM_META } from "./mesh_warp.js";
import { drawLive2DEyelid } from "./live2d_face.js";
import {
  LAYER_ROLES,
  ROLE_MAP,
  parsePsdToRig,
  serializeRigConfig,
  applyRigConfig,
  appendCustomAccessoryLayer,
  removeCustomLayer,
  hydrateCustomLayers,
  stepPsdLayerPhysics,
  composePsdGroup,
} from "./psd_rig_engine.js";

const params = new URLSearchParams(window.location.search);
const IS_OBS = params.get("obs") === "1";
const INIT_BG = params.get("bg") || (IS_OBS ? "transparent" : "studio");

const canvas = document.getElementById("avatar-canvas");
const ctx = canvas.getContext("2d", { alpha: true });

// UI Elements
const statusText = document.getElementById("status-text");
const dropOverlay = document.getElementById("drop-overlay");
const btnCam = document.getElementById("btn-cam");
const btnMic = document.getElementById("btn-mic");
const btnCalibrate = document.getElementById("btn-calibrate");
const btnDemo = document.getElementById("btn-demo");
const btnHide = document.getElementById("btn-hide");
const btnHelp = document.getElementById("btn-help");
const helpModal = document.getElementById("help-modal");
const btnHelpClose = document.getElementById("btn-help-close");
const btnHelpOk = document.getElementById("btn-help-ok");
const btnShowPanel = document.getElementById("btn-show-panel");
const btnGlasses = document.getElementById("btn-glasses");
const btnGamepad = document.getElementById("btn-gamepad");
const btnMicProp = document.getElementById("btn-mic-prop");
const camVideo = document.getElementById("cam-video");
const camDebug = document.getElementById("cam-debug");
const camDebugCtx = camDebug.getContext("2d");
const camPreviewWrap = document.getElementById("cam-preview-wrap");
const barMic = document.getElementById("bar-mic");
const gateMarker = document.getElementById("gate-marker");
const barMouth = document.getElementById("bar-mouth");
const visemeVal = document.getElementById("viseme-val");
const fpsVal = document.getElementById("fps-val");
const wsStatus = document.getElementById("ws-status");
const obsUrlInput = document.getElementById("obs-url");
const btnCopyObs = document.getElementById("btn-copy-obs");
const selMic = document.getElementById("sel-mic");
const btnNoiseCal = document.getElementById("btn-noise-cal");

const chkAutoEmo = document.getElementById("chk-auto-emo");
const chkMirror = document.getElementById("chk-mirror");
const rngHead = document.getElementById("rng-head");
const rngSmooth = document.getElementById("rng-smooth");
const rngMic = document.getElementById("rng-mic");
const rngGate = document.getElementById("rng-gate");
const rngScale = document.getElementById("rng-scale");
const rngOffsetY = document.getElementById("rng-offset-y");

// Rig Editor UI Elements
const filePsdInput = document.getElementById("file-psd");
const fileVtubInput = document.getElementById("file-vtub");
const filePngAccInput = document.getElementById("file-png-acc");
const btnAddPngAcc = document.getElementById("btn-add-png-acc");
const btnOpenPsdHint = document.getElementById("btn-open-psd-hint");
const customLayerControls = document.getElementById("custom-layer-controls");
const inspPosX = document.getElementById("insp-pos-x");
const inspPosY = document.getElementById("insp-pos-y");
const inspScale = document.getElementById("insp-scale");
const inspOpacity = document.getElementById("insp-opacity");
const valCx = document.getElementById("val-cx");
const valCy = document.getElementById("val-cy");
const valCscale = document.getElementById("val-cscale");
const valCopac = document.getElementById("val-copac");
const btnAccToExpr = document.getElementById("btn-acc-to-expr");
const btnAccDelete = document.getElementById("btn-acc-delete");
const btnUploadPsd = document.getElementById("btn-upload-psd");
const btnLoadOurPsd = document.getElementById("btn-load-our-psd");
const btnResetBuiltin = document.getElementById("btn-reset-builtin");
const activeModelBadge = document.getElementById("active-model-badge");
const chkShowMesh = document.getElementById("chk-show-mesh");
const chkEditPivots = document.getElementById("chk-edit-pivots");
const rngMeshStr = document.getElementById("rng-mesh-str");
const btnExportVtub = document.getElementById("btn-export-vtub");
const btnImportVtub = document.getElementById("btn-import-vtub");
const psdLayerCount = document.getElementById("psd-layer-count");
const psdEmptyHint = document.getElementById("psd-empty-hint");
const psdLayerList = document.getElementById("psd-layer-list");
const layerInspector = document.getElementById("layer-inspector");
const inspName = document.getElementById("insp-name");
const inspRole = document.getElementById("insp-role");
const inspPx = document.getElementById("insp-px");
const inspPy = document.getElementById("insp-py");
const inspPhysAmp = document.getElementById("insp-phys-amp");
const inspPhysStiff = document.getElementById("insp-phys-stiff");
const inspPhysDamp = document.getElementById("insp-phys-damp");
const valPx = document.getElementById("val-px");
const valPy = document.getElementById("val-py");
const valPhys = document.getElementById("val-phys");
const valStiff = document.getElementById("val-stiff");
const valDamp = document.getElementById("val-damp");
const btnPivotCenter = document.getElementById("btn-pivot-center");
const btnPivotTop = document.getElementById("btn-pivot-top");

// Keyform Mesh Sculpting UI
const chkSculptMode = document.getElementById("chk-sculpt-mode");
const sculptControls = document.getElementById("sculpt-controls");
const kfVertsBadge = document.getElementById("kf-verts-badge");
const rngBrush = document.getElementById("rng-brush");
const valBrush = document.getElementById("val-brush");
const chkSculptSym = document.getElementById("chk-sculpt-sym");
const chkSculptLock = document.getElementById("chk-sculpt-lock");
const btnKfUndo = document.getElementById("btn-kf-undo");
const btnKfMirror = document.getElementById("btn-kf-mirror");
const btnKfReset = document.getElementById("btn-kf-reset");
const btnKfResetAll = document.getElementById("btn-kf-reset-all");

// Custom Expressions Editor UI
const btnAddExpr = document.getElementById("btn-add-expr");
const btnClearExprs = document.getElementById("btn-clear-exprs");
const exprCount = document.getElementById("expr-count");
const exprEmptyHint = document.getElementById("expr-empty-hint");
const customExprList = document.getElementById("custom-expr-list");
const customEmoStreamWrap = document.getElementById("custom-emo-stream-wrap");
const customEmoStreamGrid = document.getElementById("custom-emo-stream-grid");
const exprEditor = document.getElementById("expr-editor");
const exprEdTitle = document.getElementById("expr-ed-title");
const btnExprClose = document.getElementById("btn-expr-close");
const exprNameInput = document.getElementById("expr-name");
const btnExprHotkey = document.getElementById("btn-expr-hotkey");
const exprModeSelect = document.getElementById("expr-mode");
const exprFxSelect = document.getElementById("expr-fx");
const btnExprCapture = document.getElementById("btn-expr-capture");
const exprLayerToggles = document.getElementById("expr-layer-toggles");
const btnExprTest = document.getElementById("btn-expr-test");
const btnExprDelete = document.getElementById("btn-expr-delete");

const DEFAULT_PROPS = () => ({
  glasses: { x: 0, y: 0, scale: 1.0, rot: 0, opacity: 1.0 },
  gamepad: { x: 0, y: 0, scale: 1.0, rot: 0, opacity: 1.0 },
  mic: { x: 0, y: 0, scale: 1.0, rot: 0, opacity: 1.0 },
});

// Settings persisted in localStorage
const settings = {
  bg: INIT_BG,
  autoEmo: true,
  mirror: true,
  headSens: 1.15,
  smooth: 0.24,
  micGain: 1.3,
  noiseGate: 0.18,
  micDeviceId: "",
  lipsyncMode: "auto",
  scale: 0.96,
  offsetY: 28,
  meshStrength: 1.0,
  showGlasses: false,
  showGamepad: false,
  showMicProp: true,
  props: DEFAULT_PROPS(),
};

let activeTab = "stream"; // "stream" | "rigger"
let showMeshWireframe = false;
let editPivotsMode = true;

// Builtin Prop Transform Editor state (drag + mouse wheel right on canvas!)
let propEditOpen = false;
let activePropKey = "glasses"; // "glasses" | "gamepad" | "mic"
let propDragStart = null; // { key, startX, startY, origX, origY }

// Keyform Mesh Sculpting state
let sculptMode = false;
let sculptMeshTarget = "head"; // "head" | "torso"
let activeKeyform = "base";
let sculptBrushRadius = 90;
let sculptSymmetryX = true;
let sculptLockPose = true;
let sculptHover = null; // { x, y } in active mesh pixel coords
let sculptPrevDrag = null;
let sculptUndoStack = [];

// Custom PSD Expressions runtime state
let activeCustomExprIds = new Set();
let editingExprId = null;
let listeningHotkey = false;
let baseLayerVisibility = new Map();

function loadSavedSettings() {
  try {
    const raw = localStorage.getItem("vtuber_studio_settings_v4");
    if (!raw) return;
    const saved = JSON.parse(raw);
    const savedProps = saved.props;
    Object.assign(settings, saved);
    settings.props = DEFAULT_PROPS();
    if (savedProps && typeof savedProps === "object") {
      for (const k of ["glasses", "gamepad", "mic"]) {
        if (savedProps[k] && typeof savedProps[k] === "object") {
          Object.assign(settings.props[k], savedProps[k]);
        }
      }
    }
    if (params.get("bg")) settings.bg = params.get("bg");
    if (IS_OBS && !params.get("bg")) settings.bg = "transparent";
  } catch {}
}

function saveSettings() {
  if (IS_OBS) return;
  try {
    localStorage.setItem("vtuber_studio_settings_v4", JSON.stringify(settings));
  } catch {}
}

function applyBg(bg) {
  settings.bg = bg;
  document.body.classList.remove("bg-studio", "bg-transparent", "bg-green", "bg-blue");
  document.documentElement.classList.remove("bg-transparent");
  document.body.classList.add(`bg-${bg}`);
  if (bg === "transparent") document.documentElement.classList.add("bg-transparent");
  document.querySelectorAll(".bg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.bg === bg);
  });
  saveSettings();
}

// Builtin Live2D WebGL Assets
const ASSET_FILES = {
  torso: "./rig/torso.png",
  sclera: "./rig/sclera.png",
  headBase: "./rig/head_base.png",
  irisLeft: "./rig/iris_left.png",
  irisRight: "./rig/iris_right.png",
  browLeft: "./rig/brow_left.png",
  browRight: "./rig/brow_right.png",
  earring: "./rig/earring.png",
  blinkLeft: "./rig/blink_left.png",
  blinkRight: "./rig/blink_right.png",
  mouthMid: "./rig/mouth_mid.png",
  mouthWide: "./rig/mouth_wide.png",
  mouthRound: "./rig/mouth_round.png",
  mouthEe: "./rig/mouth_ee.png",
  emoLaugh: "./rig/emo_laugh.png",
  emoRage: "./rig/emo_rage.png",
  emoShock: "./rig/emo_shock.png",
  emoSmug: "./rig/emo_smug.png",
  glasses: "./rig/glasses.png",
  gamepadHands: "./rig/gamepad_hands.png",
};

const assets = {};
let rigMeta = null;
let rigReady = false;

// Model mode: "builtin" OR custom parsed "psd" project!
let modelMode = "builtin";
let psdProject = null;
let selectedLayerId = null;
let psdServerUrl = null;
let lastLoadedPsdStamp = 0;

// Offscreen canvases + GPU WebGL MeshWarpers
let headCompCanvas = null;
let headCompCtx = null;
let psdTorsoCanvas = null;
let psdTorsoCtx = null;
let psdFgCanvas = null;
let psdFgCtx = null;
let headWarper = null;
let torsoWarper = null;

// Screen-to-model world transform cache for interactive Pivot dragging on canvas!
const worldXform = { centerX: 0, anchorY: 0, scale: 1, rw: 864, rh: 1152 };
let dragTarget = null; // null | "headPivot" | "layerPivot"

// Tracking & continuous Live2D parameters
const target = {
  yaw: 0,
  pitch: 0,
  roll: 0,
  gazeX: 0,
  gazeY: 0,
  eyeOpenL: 1,
  eyeOpenR: 1,
  eyeSquintL: 0,
  eyeSquintR: 0,
  browL: 0,
  browR: 0,
  browTiltL: 0,
  browTiltR: 0,
  mouthOpen: 0,
  mouthForm: 0,
  mouthPucker: 0,
  smile: 0,
  voiceVol: 0,
  emotion: "normal",
  fx: null,
  fxStamp: 0,
};

function makeSpring(val = 0) {
  return { x: val, v: 0 };
}

function stepSpring(sp, targetVal, stiffness, damping, dt) {
  const force = (targetVal - sp.x) * stiffness;
  sp.v = (sp.v + force * dt) * Math.exp(-damping * dt);
  sp.x += sp.v * dt;
  return sp.x;
}

const springs = {
  yaw: makeSpring(0),
  pitch: makeSpring(0),
  roll: makeSpring(0),
  bodyYaw: makeSpring(0),
  bodyPitch: makeSpring(0),
  bodyRoll: makeSpring(0),
  browL: makeSpring(0),
  browR: makeSpring(0),
  mouthOpen: makeSpring(0),
  mouthForm: makeSpring(0),
  mouthPucker: makeSpring(0),
  bounce: makeSpring(0),
};

const current = {
  yaw: 0,
  pitch: 0,
  roll: 0,
  bodyYaw: 0,
  bodyPitch: 0,
  bodyRoll: 0,
  prevHeadX: 0,
  prevRoll: 0,
  gazeX: 0,
  gazeY: 0,
  eyeOpenL: 1,
  eyeOpenR: 1,
  eyeSquintL: 0,
  eyeSquintR: 0,
  browL: 0,
  browR: 0,
  browTiltL: 0,
  browTiltR: 0,
  mouthOpen: 0,
  mouthForm: 0,
  mouthPucker: 0,
  smile: 0,
  voiceBounce: 0,
  earringAngle: 0,
  earringVel: 0,
  glassesSlide: 0,
  gamepadSlide: 0,
  micSlide: 1,
  emoBlend: { laugh: 0, rage: 0, shock: 0, smug: 0 },
  emoPulse: 0,
};

let neutralPose = { yaw: 0, pitch: 0, roll: 0 };
let rawPose = { yaw: 0, pitch: 0, roll: 0 };
let manualEmotion = "normal";
let demoMode = false;

// Camera / MediaPipe / Mic handles
let faceLandmarker = null;
let camActive = false;
let camStream = null;
let micActive = false;
let micStream = null;
let audioCtx = null;
let analyser = null;
let audioTimeData = null;
let audioFreqData = null;
let slowEnv = 0;
let fastEnv = 0;
let rawMeterLevel = 0;
let gateIsOpen = false;
let aboveGateSince = 0;
let lastSpeechTime = 0;
let noiseCalUntil = 0;
let noiseCalPeak = 0;
let micFormDrift = 0;
let camMouthClosedHard = false;
let camMouthOpenVal = 0;
let camMouthFormVal = 0;
let camMouthPuckerVal = 0;

let nextAutoBlink = performance.now() + 2600;
let autoBlinkStart = 0;

// WebSocket relay between Controller and OBS Browser Source
let ws = null;
let lastWsSent = 0;
let obsConnectedToController = false;

function resizeModelBuffers(w, h) {
  if (!headCompCanvas) {
    headCompCanvas = document.createElement("canvas");
    headCompCtx = headCompCanvas.getContext("2d", { alpha: true });
    psdTorsoCanvas = document.createElement("canvas");
    psdTorsoCtx = psdTorsoCanvas.getContext("2d", { alpha: true });
    psdFgCanvas = document.createElement("canvas");
    psdFgCtx = psdFgCanvas.getContext("2d", { alpha: true });
  }
  headCompCanvas.width = w;
  headCompCanvas.height = h;
  psdTorsoCanvas.width = w;
  psdTorsoCanvas.height = h;
  psdFgCanvas.width = w;
  psdFgCanvas.height = h;

  if (!headWarper) {
    headWarper = new MeshWarper(w, h, 24, 24);
    torsoWarper = new MeshWarper(w, h, 16, 16);
  } else {
    headWarper.resize(w, h);
    torsoWarper.resize(w, h);
  }
}

function exportAllKeyforms() {
  return {
    head: headWarper ? headWarper.exportKeyforms() : {},
    torso: torsoWarper ? torsoWarper.exportKeyforms() : {},
  };
}

function importAllKeyforms(data) {
  if (headWarper) headWarper.importKeyforms(data?.head || null);
  if (torsoWarper) torsoWarper.importKeyforms(data?.torso || null);
  updateKeyformBadges();
}

function getActiveWarper() {
  return sculptMeshTarget === "torso" ? torsoWarper : headWarper;
}

function updateKeyformBadges() {
  if (!kfVertsBadge) return;
  const w = getActiveWarper();
  const count = w ? w.countEditedVerts(activeKeyform) : 0;
  kfVertsBadge.textContent = `${count} верш.`;
  document.querySelectorAll(".kf-btn").forEach((b) => {
    const k = b.dataset.kf;
    b.classList.toggle("active", k === activeKeyform);
    b.classList.toggle("has-edits", Boolean(w && w.hasAnyEdits(k)));
  });
}

function syncKeyformsAfterEdit() {
  updateKeyformBadges();
  if (modelMode === "psd" && psdProject) {
    psdProject.meshKeyforms = exportAllKeyforms();
    syncPsdConfigToServer();
  } else if (!IS_OBS) {
    const kf = exportAllKeyforms();
    try {
      localStorage.setItem("vtuber_studio_builtin_kf_v1", JSON.stringify(kf));
    } catch {}
    clearTimeout(syncConfigTimer);
    syncConfigTimer = setTimeout(() => {
      fetch("/api/model-state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "builtin", builtinKeyforms: kf }),
      }).catch(() => {});
    }, 120);
  }
}

async function applyRemoteModelSync(model) {
  if (!model) return;
  if (model.mode === "builtin") {
    modelMode = "builtin";
    psdProject = null;
    activeCustomExprIds.clear();
    if (rigMeta) resizeModelBuffers(rigMeta.width, rigMeta.height);
    if (model.builtinKeyforms) importAllKeyforms(model.builtinKeyforms);
    return;
  }
  if (model.mode === "psd" && model.url) {
    if (psdProject && psdServerUrl === model.url) {
      if (model.config) {
        applyRigConfig(psdProject, model.config);
        if (model.config.customLayers) {
          await hydrateCustomLayers(psdProject, model.config.customLayers);
        }
        if (model.config.meshKeyforms) importAllKeyforms(model.config.meshKeyforms);
      }
      return;
    }
    try {
      const resp = await fetch(model.url);
      if (!resp.ok) return;
      const buf = await resp.arrayBuffer();
      psdProject = parsePsdToRig(buf, model.filename || "custom.psd", model.config || null);
      if (model.config?.customLayers) {
        await hydrateCustomLayers(psdProject, model.config.customLayers);
      }
      psdServerUrl = model.url;
      lastLoadedPsdStamp = model.stamp || Date.now();
      modelMode = "psd";
      resizeModelBuffers(psdProject.width, psdProject.height);
      if (model.config?.meshKeyforms) importAllKeyforms(model.config.meshKeyforms);
    } catch (err) {
      console.error("OBS PSD sync failed:", err);
    }
  }
}

function connectWebSocket() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const role = IS_OBS ? "obs" : "controller";
  ws = new WebSocket(`${proto}//${location.host}/ws?role=${role}`);

  ws.addEventListener("open", () => {
    if (!IS_OBS) wsStatus.textContent = "OBS-синхронизация: готова (открой ссылку в OBS)";
  });

  ws.addEventListener("message", (ev) => {
    if (!IS_OBS) return;
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === "model_sync" && msg.model) {
        applyRemoteModelSync(msg.model);
        return;
      }
      obsConnectedToController = true;
      if (msg.target) Object.assign(target, msg.target);
      if (Array.isArray(msg.activeCustomExprs)) {
        activeCustomExprIds = new Set(msg.activeCustomExprs);
      }
      if (msg.settings) {
        settings.scale = msg.settings.scale;
        settings.offsetY = msg.settings.offsetY;
        settings.smooth = msg.settings.smooth;
        settings.meshStrength = msg.settings.meshStrength ?? 1.0;
        settings.showGlasses = Boolean(msg.settings.showGlasses);
        settings.showGamepad = Boolean(msg.settings.showGamepad);
        settings.showMicProp = Boolean(msg.settings.showMicProp);
        if (msg.settings.props && typeof msg.settings.props === "object") {
          for (const k of ["glasses", "gamepad", "mic"]) {
            if (msg.settings.props[k]) Object.assign(settings.props[k], msg.settings.props[k]);
          }
        }
      }
    } catch {}
  });

  ws.addEventListener("close", () => {
    if (!IS_OBS) wsStatus.textContent = "OBS-синхронизация: переподключение...";
    setTimeout(connectWebSocket, 1500);
  });
}

function sendStateToObs(now) {
  if (IS_OBS || !ws || ws.readyState !== 1) return;
  if (now - lastWsSent < 16) return;
  lastWsSent = now;
  ws.send(JSON.stringify({
    target,
    activeCustomExprs: Array.from(activeCustomExprIds),
    settings: {
      scale: settings.scale,
      offsetY: settings.offsetY,
      smooth: settings.smooth,
      meshStrength: settings.meshStrength,
      showGlasses: settings.showGlasses,
      showGamepad: settings.showGamepad,
      showMicProp: settings.showMicProp,
      props: settings.props,
    },
  }));
}

let syncConfigTimer = null;
function syncPsdConfigToServer() {
  if (IS_OBS || modelMode !== "psd" || !psdProject) return;
  clearTimeout(syncConfigTimer);
  syncConfigTimer = setTimeout(() => {
    psdProject.meshKeyforms = exportAllKeyforms();
    fetch("/api/model-state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "psd",
        url: psdServerUrl,
        filename: psdProject.filename,
        config: serializeRigConfig(psdProject, psdProject.meshKeyforms),
      }),
    }).catch(() => {});
  }, 120);
}

async function loadRig() {
  statusText.textContent = "Загрузка Live2D WebGL слоёв...";
  const metaRes = await fetch("./rig/rig_meta.json");
  rigMeta = await metaRes.json();

  const entries = Object.entries(ASSET_FILES);
  await Promise.all(entries.map(([key, url]) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { assets[key] = img; resolve(); };
    img.onerror = reject;
    img.src = url;
  })));

  resizeModelBuffers(rigMeta.width, rigMeta.height);
  rigReady = true;

  if (IS_OBS) {
    try {
      const mRes = await fetch("/api/active-model");
      const active = await mRes.json();
      if (active?.mode === "psd") await applyRemoteModelSync(active);
      else if (active?.builtinKeyforms) importAllKeyforms(active.builtinKeyforms);
    } catch {}
  } else {
    try {
      const savedKf = localStorage.getItem("vtuber_studio_builtin_kf_v1");
      if (savedKf) importAllKeyforms(JSON.parse(savedKf));
    } catch {}
  }
  updateKeyformBadges();

  const gpuTag = headWarper.supported ? "WebGL Mesh 24×24" : "2D Fallback";
  statusText.textContent = `Live2D готов (${gpuTag})! Включи вебку или открой .PSD`;
}

// === PSD Upload, Loading & Rig Editor UI ===

async function loadPsdFromArrayBuffer(buf, filename, serverUrlOverride = null) {
  try {
    statusText.textContent = `Разбор слоёв ${filename}...`;
    const project = parsePsdToRig(buf, filename);
    psdProject = project;
    modelMode = "psd";
    activeCustomExprIds.clear();
    editingExprId = null;
    baseLayerVisibility = new Map(project.layers.map((l) => [l.id, l.visible]));
    sculptUndoStack = [];
    selectedLayerId = project.layers.length > 0 ? project.layers[project.layers.length - 1].id : null;
    resizeModelBuffers(project.width, project.height);
    importAllKeyforms(project.meshKeyforms);

    activeModelBadge.textContent = `PSD: ${filename} (${project.width}×${project.height}, ${project.layers.length} сл.)`;
    renderLayerListUI();
    selectLayer(selectedLayerId);
    renderCustomExpressionsUI();
    updateKeyformBadges();

    // Upload or register on server so OBS Browser Source renders the exact same PSD model!
    if (serverUrlOverride) {
      psdServerUrl = serverUrlOverride;
      syncPsdConfigToServer();
    } else if (!IS_OBS) {
      statusText.textContent = `Синхронизация ${filename} с OBS...`;
      const up = await fetch("/api/upload-psd", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Filename": encodeURIComponent(filename),
        },
        body: buf,
      });
      const json = await up.json();
      if (json?.ok && json.model?.url) {
        psdServerUrl = json.model.url;
        syncPsdConfigToServer();
      }
    }

    statusText.textContent = `Загружен PSD: ${filename} (${project.layers.length} слоёв)`;
  } catch (err) {
    console.error(err);
    statusText.textContent = `Ошибка чтения PSD: ${err.message}`;
  }
}

async function openBuiltInExportedPsd() {
  statusText.textContent = "Загрузка нашего vtuber_model_live2d.psd...";
  const url = `./export/vtuber_model_live2d.psd?t=${Date.now()}`;
  const resp = await fetch(url);
  const buf = await resp.arrayBuffer();
  await loadPsdFromArrayBuffer(buf, "vtuber_model_live2d.psd", "/export/vtuber_model_live2d.psd");
}

function resetToBuiltinRig() {
  modelMode = "builtin";
  psdProject = null;
  selectedLayerId = null;
  psdServerUrl = null;
  activeCustomExprIds.clear();
  editingExprId = null;
  sculptUndoStack = [];
  if (rigMeta) resizeModelBuffers(rigMeta.width, rigMeta.height);
  try {
    const savedKf = localStorage.getItem("vtuber_studio_builtin_kf_v1");
    importAllKeyforms(savedKf ? JSON.parse(savedKf) : null);
  } catch {
    importAllKeyforms(null);
  }
  activeModelBadge.textContent = "Активно: встроенный Live2D-риг";
  psdLayerCount.textContent = "0 слоёв";
  psdLayerList.classList.add("hidden");
  psdEmptyHint.classList.remove("hidden");
  layerInspector.classList.add("hidden");
  renderCustomExpressionsUI();
  updateKeyformBadges();
  statusText.textContent = "Возвращён встроенный Live2D-риг";
  fetch("/api/model-state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "builtin", builtinKeyforms: exportAllKeyforms() }),
  }).catch(() => {});
}

function renderLayerListUI() {
  if (!psdProject) return;
  psdLayerCount.textContent = `${psdProject.layers.length} слоёв`;
  psdEmptyHint.classList.add("hidden");
  psdLayerList.classList.remove("hidden");
  psdLayerList.innerHTML = "";

  // Show topmost layers first (Photoshop / Live2D order!)
  for (let i = psdProject.layers.length - 1; i >= 0; i--) {
    const l = psdProject.layers[i];
    const row = document.createElement("div");
    row.className = `layer-item${l.id === selectedLayerId ? " selected" : ""}${!l.visible ? " dimmed" : ""}`;
    row.dataset.id = l.id;

    const eyeBtn = document.createElement("button");
    eyeBtn.className = "layer-eye ghost";
    eyeBtn.textContent = l.visible ? "👁" : "—";
    eyeBtn.title = "Показать / скрыть слой";
    eyeBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      l.visible = !l.visible;
      renderLayerListUI();
      syncPsdConfigToServer();
    });

    const thumb = document.createElement("img");
    thumb.className = "layer-thumb";
    thumb.src = l.thumb;

    const info = document.createElement("div");
    info.className = "layer-info";
    const nm = document.createElement("div");
    nm.className = "layer-name";
    nm.textContent = l.name;
    if (l.isCustom) {
      const tag = document.createElement("span");
      tag.className = "png-badge";
      tag.textContent = "PNG";
      nm.appendChild(tag);
    }
    nm.title = l.folder ? `${l.folder}/${l.name}` : l.name;
    const roleTag = document.createElement("div");
    roleTag.className = "layer-role-tag";
    roleTag.textContent = ROLE_MAP[l.role]?.label || l.role;
    info.appendChild(nm);
    info.appendChild(roleTag);

    row.appendChild(eyeBtn);
    row.appendChild(thumb);
    row.appendChild(info);
    row.addEventListener("click", () => selectLayer(l.id));
    psdLayerList.appendChild(row);
  }
}

function getSelectedLayer() {
  if (!psdProject || !selectedLayerId) return null;
  return psdProject.layers.find((l) => l.id === selectedLayerId) || null;
}

function selectLayer(id) {
  selectedLayerId = id;
  const l = getSelectedLayer();
  psdLayerList.querySelectorAll(".layer-item").forEach((el) => {
    el.classList.toggle("selected", el.dataset.id === id);
  });
  if (!l) {
    layerInspector.classList.add("hidden");
    return;
  }
  layerInspector.classList.remove("hidden");
  inspName.textContent = l.name;
  inspRole.value = l.role;
  inspPx.value = String(l.parallaxX);
  inspPy.value = String(l.parallaxY);
  inspPhysAmp.value = String(l.physicsAmp);
  inspPhysStiff.value = String(l.physicsStiff);
  inspPhysDamp.value = String(l.physicsDamp);
  valPx.textContent = l.parallaxX.toFixed(2);
  valPy.textContent = l.parallaxY.toFixed(2);
  valPhys.textContent = l.physicsAmp.toFixed(2);
  valStiff.textContent = String(Math.round(l.physicsStiff));
  valDamp.textContent = l.physicsDamp.toFixed(1);

  // Show custom PNG layer controls (Position X/Y, Scale, Opacity, Attach to Emotion, Delete)
  if (l.isCustom && psdProject) {
    customLayerControls.classList.remove("hidden");
    inspPosX.min = String(-Math.round(psdProject.width * 0.5));
    inspPosX.max = String(Math.round(psdProject.width * 1.2));
    inspPosY.min = String(-Math.round(psdProject.height * 0.5));
    inspPosY.max = String(Math.round(psdProject.height * 1.2));
    inspPosX.value = String(Math.round(l.left));
    inspPosY.value = String(Math.round(l.top));
    inspScale.value = String(l.scale ?? 1.0);
    inspOpacity.value = String(l.opacity ?? 1.0);
    valCx.textContent = String(Math.round(l.left));
    valCy.textContent = String(Math.round(l.top));
    valCscale.textContent = (l.scale ?? 1.0).toFixed(2);
    valCopac.textContent = String(Math.round((l.opacity ?? 1.0) * 100));
  } else {
    customLayerControls.classList.add("hidden");
  }
}

// Interactive Pivot Dragging & Keyform Mesh Sculpting directly on canvas!
const meshGroupXform = {
  headShiftX: 0, headShiftY: 0, headRoll: 0, hpX: 432, hpY: 530,
  torsoShiftX: 0, torsoShiftY: 0, torsoRoll: 0, tpX: 432, tpY: 1120,
};

function clientToModelCoords(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cx = (clientX - rect.left) * dpr;
  const cy = (clientY - rect.top) * dpr;
  const mx = (cx - worldXform.centerX) / worldXform.scale + worldXform.rw * 0.5;
  const my = (cy - worldXform.anchorY) / worldXform.scale + worldXform.rh;
  return { x: mx, y: my };
}

function modelToMeshLocal(pt, which) {
  if (which === "torso") {
    const dx = pt.x - (meshGroupXform.tpX + meshGroupXform.torsoShiftX);
    const dy = pt.y - (meshGroupXform.tpY + meshGroupXform.torsoShiftY);
    const c = Math.cos(-meshGroupXform.torsoRoll);
    const s = Math.sin(-meshGroupXform.torsoRoll);
    return { x: dx * c - dy * s + meshGroupXform.tpX, y: dx * s + dy * c + meshGroupXform.tpY };
  }
  const dx = pt.x - (meshGroupXform.hpX + meshGroupXform.headShiftX);
  const dy = pt.y - (meshGroupXform.hpY + meshGroupXform.headShiftY);
  const c = Math.cos(-meshGroupXform.headRoll);
  const s = Math.sin(-meshGroupXform.headRoll);
  return { x: dx * c - dy * s + meshGroupXform.hpX, y: dx * s + dy * c + meshGroupXform.hpY };
}

function pushSculptUndo() {
  const w = getActiveWarper();
  if (!w) return;
  const snap = w.getSnapshot(activeKeyform);
  if (!snap) return;
  sculptUndoStack.push({ meshTarget: sculptMeshTarget, keyform: activeKeyform, snapshot: snap });
  if (sculptUndoStack.length > 30) sculptUndoStack.shift();
}

function undoSculpt() {
  const entry = sculptUndoStack.pop();
  if (!entry) {
    statusText.textContent = "Нечего откатывать";
    return;
  }
  const w = entry.meshTarget === "torso" ? torsoWarper : headWarper;
  if (w) {
    w.restoreSnapshot(entry.keyform, entry.snapshot);
    syncKeyformsAfterEdit();
    statusText.textContent = `Откат: ${entry.meshTarget === "torso" ? "Торс" : "Голова"} / ${KEYFORM_META[entry.keyform]?.label || entry.keyform}`;
  }
}

function setupCanvasPivotEditor() {
  canvas.addEventListener("pointerdown", (e) => {
    if (IS_OBS || activeTab !== "rigger") return;
    const modelPt = clientToModelCoords(e.clientX, e.clientY);

    // Priority 1: Live2D Keyform Mesh Sculpting (works on BOTH builtin and PSD!)
    if (sculptMode) {
      const localPt = modelToMeshLocal(modelPt, sculptMeshTarget);
      sculptHover = localPt;
      sculptPrevDrag = localPt;
      dragTarget = "sculptMesh";
      pushSculptUndo();
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    // Priority 2: Draggable Pivots (PSD mode)
    if (!editPivotsMode || modelMode !== "psd" || !psdProject) return;
    const hitR = 28 * (psdProject.height / 1152);
    const sel = getSelectedLayer();
    if (sel && Math.hypot(modelPt.x - sel.pivotX, modelPt.y - sel.pivotY) <= hitR) {
      dragTarget = "layerPivot";
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (Math.hypot(modelPt.x - psdProject.headPivot.x, modelPt.y - psdProject.headPivot.y) <= hitR) {
      dragTarget = "headPivot";
      canvas.setPointerCapture(e.pointerId);
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (IS_OBS || activeTab !== "rigger") {
      sculptHover = null;
      return;
    }
    const modelPt = clientToModelCoords(e.clientX, e.clientY);

    if (sculptMode) {
      const localPt = modelToMeshLocal(modelPt, sculptMeshTarget);
      sculptHover = localPt;
      if (dragTarget === "sculptMesh" && sculptPrevDrag) {
        const dx = localPt.x - sculptPrevDrag.x;
        const dy = localPt.y - sculptPrevDrag.y;
        const w = getActiveWarper();
        const isPsd = modelMode === "psd" && psdProject;
        const cx = isPsd ? (psdProject.faceCenter?.x ?? psdProject.width * 0.5) : rigMeta.width * 0.5;
        if (w && (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01)) {
          w.applyBrushDelta(activeKeyform, sculptPrevDrag.x, sculptPrevDrag.y, dx, dy, sculptBrushRadius, sculptSymmetryX, cx);
          updateKeyformBadges();
        }
        sculptPrevDrag = localPt;
      }
      return;
    }

    sculptHover = null;
    if (!dragTarget || !psdProject) return;
    if (dragTarget === "headPivot") {
      psdProject.headPivot.x = clamp(modelPt.x, 0, psdProject.width);
      psdProject.headPivot.y = clamp(modelPt.y, 0, psdProject.height);
    } else if (dragTarget === "layerPivot") {
      const sel = getSelectedLayer();
      if (sel) {
        sel.pivotX = clamp(modelPt.x, 0, psdProject.width);
        sel.pivotY = clamp(modelPt.y, 0, psdProject.height);
      }
    }
  });

  const endDrag = () => {
    if (!dragTarget) return;
    const finished = dragTarget;
    dragTarget = null;
    sculptPrevDrag = null;
    if (finished === "sculptMesh") {
      syncKeyformsAfterEdit();
    } else {
      syncPsdConfigToServer();
    }
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("pointerleave", () => {
    if (!dragTarget) sculptHover = null;
  });
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
}

async function initFaceLandmarker() {
  if (faceLandmarker) return faceLandmarker;
  statusText.textContent = "Загрузка нейросети трекинга лица...";
  const fileset = await FilesetResolver.forVisionTasks("./mediapipe/wasm");
  faceLandmarker = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: "./mediapipe/face_landmarker.task",
      delegate: "GPU",
    },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
    minFaceDetectionConfidence: 0.45,
    minFacePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  });
  return faceLandmarker;
}

async function toggleCamera() {
  if (camActive) {
    camActive = false;
    if (camStream) camStream.getTracks().forEach((t) => t.stop());
    camStream = null;
    camVideo.srcObject = null;
    btnCam.textContent = "Включить вебку";
    btnCam.classList.remove("active");
    if (!micActive) camPreviewWrap.classList.add("hidden");
    statusText.textContent = "Вебка выключена";
    return;
  }

  try {
    demoMode = false;
    btnDemo.classList.remove("active");
    await initFaceLandmarker();
    statusText.textContent = "Запуск веб-камеры...";
    camStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 30 } },
      audio: false,
    });
    camVideo.srcObject = camStream;
    await camVideo.play();
    camActive = true;
    btnCam.textContent = "Вебка активна (выкл)";
    btnCam.classList.add("active");
    camPreviewWrap.classList.remove("hidden");
    statusText.textContent = "Live2D WebGL трекинг активен (60 FPS)";
    setTimeout(() => {
      if (camActive) calibrateNeutral();
    }, 650);
  } catch (err) {
    console.error(err);
    statusText.textContent = `Ошибка вебки: ${err.message || "нет доступа"}`;
  }
}

async function refreshMicList() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const mics = devices.filter((d) => d.kind === "audioinput");
    const prev = settings.micDeviceId || selMic.value;
    selMic.innerHTML = `<option value="">Микрофон по умолчанию</option>`;
    for (const m of mics) {
      const opt = document.createElement("option");
      opt.value = m.deviceId;
      opt.textContent = m.label || `Микрофон (${m.deviceId.slice(0, 6)})`;
      selMic.appendChild(opt);
    }
    if (prev && mics.some((m) => m.deviceId === prev)) {
      selMic.value = prev;
    }
  } catch {}
}

async function stopMic() {
  micActive = false;
  if (micStream) micStream.getTracks().forEach((t) => t.stop());
  if (audioCtx) await audioCtx.close().catch(() => {});
  micStream = null;
  audioCtx = null;
  analyser = null;
  target.voiceVol = 0;
  rawMeterLevel = 0;
  gateIsOpen = false;
  btnMic.textContent = "Включить микрофон";
  btnMic.classList.remove("active");
  if (!camActive) camPreviewWrap.classList.add("hidden");
}

async function toggleMic() {
  if (micActive) {
    await stopMic();
    return;
  }

  try {
    const audioConstraints = {
      echoCancellation: false,
      noiseSuppression: true,
      autoGainControl: false,
    };
    if (settings.micDeviceId) {
      audioConstraints.deviceId = { exact: settings.micDeviceId };
    }
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
    } catch {
      delete audioConstraints.deviceId;
      micStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
    }

    await refreshMicList();

    audioCtx = new AudioContext();
    const src = audioCtx.createMediaStreamSource(micStream);

    const hp = audioCtx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 175;
    hp.Q.value = 0.85;

    const lp = audioCtx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 5200;
    lp.Q.value = 0.7;

    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.22;

    src.connect(hp);
    hp.connect(lp);
    lp.connect(analyser);

    audioTimeData = new Float32Array(analyser.fftSize);
    audioFreqData = new Uint8Array(analyser.frequencyBinCount);
    slowEnv = 0;
    fastEnv = 0;
    gateIsOpen = false;
    aboveGateSince = 0;
    micActive = true;
    btnMic.textContent = "Микрофон активен (выкл)";
    btnMic.classList.add("active");
    camPreviewWrap.classList.remove("hidden");
    if (!camActive) statusText.textContent = "Микрофон активен (нажми «Шум 1.5с» при фоне)";
  } catch (err) {
    console.error(err);
    statusText.textContent = `Ошибка микрофона: ${err.message || "нет доступа"}`;
  }
}

function calibrateNeutral() {
  neutralPose = { ...rawPose };
  statusText.textContent = "Центр лица откалиброван!";
}

function setManualEmotion(emo) {
  manualEmotion = emo;
  target.emotion = emo;
  current.emoPulse = 1.0;
  document.querySelectorAll(".emo-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.emo === emo);
  });
}

function triggerFx(fxName) {
  if (target.fx === fxName) {
    target.fx = null;
  } else {
    target.fx = fxName;
    target.fxStamp = performance.now();
  }
  document.querySelectorAll(".fx-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.fx === target.fx);
  });
}

function getBlend(map, name) {
  return map[name] || 0;
}

let lastVideoTime = -1;
function processWebcam(now) {
  if (!camActive || !faceLandmarker || camVideo.readyState < 2) return;
  if (camVideo.currentTime === lastVideoTime) return;
  lastVideoTime = camVideo.currentTime;

  const result = faceLandmarker.detectForVideo(camVideo, now);
  camDebugCtx.drawImage(camVideo, 0, 0, camDebug.width, camDebug.height);

  if (!result.faceBlendshapes?.length) return;

  const bs = {};
  for (const c of result.faceBlendshapes[0].categories) bs[c.categoryName] = c.score;

  if (result.facialTransformationMatrixes?.length) {
    const m = result.facialTransformationMatrixes[0].data;
    const r02 = m[8], r10 = m[1], r11 = m[5], r12 = m[9], r22 = m[10];
    const pitch = Math.asin(Math.max(-1, Math.min(1, -r12)));
    const yaw = Math.atan2(r02, r22);
    const roll = Math.atan2(r10, r11);

    rawPose = { yaw, pitch, roll };

    const sign = settings.mirror ? -1 : 1;
    const sens = settings.headSens;
    target.yaw = clamp((yaw - neutralPose.yaw) * 2.1 * sens * sign, -1, 1);
    target.pitch = clamp((pitch - neutralPose.pitch) * 2.2 * sens, -1, 1);
    target.roll = clamp((roll - neutralPose.roll) * 1.0 * sens * sign, -0.35, 0.35);
  }

  const rawBlinkL = getBlend(bs, "eyeBlinkLeft");
  const rawBlinkR = getBlend(bs, "eyeBlinkRight");
  const rawSquintL = getBlend(bs, "eyeSquintLeft");
  const rawSquintR = getBlend(bs, "eyeSquintRight");
  const rawWideL = getBlend(bs, "eyeWideLeft");
  const rawWideR = getBlend(bs, "eyeWideRight");
  const smile = (getBlend(bs, "mouthSmileLeft") + getBlend(bs, "mouthSmileRight")) * 0.5;

  const mapOpen = (blink, wide) => clamp(1.0 - clamp((blink - 0.14) / 0.44, 0, 1) + wide * 0.12, 0, 1.12);
  const mapSquint = (sq) => clamp(Math.max(sq * 0.9, smile * 0.75) - 0.12, 0, 1);

  if (settings.mirror) {
    target.eyeOpenL = mapOpen(rawBlinkR, rawWideR);
    target.eyeOpenR = mapOpen(rawBlinkL, rawWideL);
    target.eyeSquintL = mapSquint(rawSquintR);
    target.eyeSquintR = mapSquint(rawSquintL);
  } else {
    target.eyeOpenL = mapOpen(rawBlinkL, rawWideL);
    target.eyeOpenR = mapOpen(rawBlinkR, rawWideR);
    target.eyeSquintL = mapSquint(rawSquintL);
    target.eyeSquintR = mapSquint(rawSquintR);
  }

  const bInner = getBlend(bs, "browInnerUp");
  const bOutL = getBlend(bs, "browOuterUpLeft");
  const bOutR = getBlend(bs, "browOuterUpRight");
  const bDownL = getBlend(bs, "browDownLeft");
  const bDownR = getBlend(bs, "browDownRight");

  const liftL = clamp((bOutL * 0.9 + bInner * 0.65) * 1.45 - bDownL * 1.35, -1, 1);
  const liftR = clamp((bOutR * 0.9 + bInner * 0.65) * 1.45 - bDownR * 1.35, -1, 1);
  const tiltL = clamp(bDownL * 0.22 - bInner * 0.14 + bOutL * 0.08, -0.22, 0.22);
  const tiltR = clamp(-(bDownR * 0.22 - bInner * 0.14 + bOutR * 0.08), -0.22, 0.22);

  if (settings.mirror) {
    target.browL = liftR;
    target.browR = liftL;
    target.browTiltL = -tiltR;
    target.browTiltR = -tiltL;
  } else {
    target.browL = liftL;
    target.browR = liftR;
    target.browTiltL = tiltL;
    target.browTiltR = tiltR;
  }

  const lookL = (getBlend(bs, "eyeLookOutLeft") + getBlend(bs, "eyeLookInRight")) * 0.5;
  const lookR = (getBlend(bs, "eyeLookInLeft") + getBlend(bs, "eyeLookOutRight")) * 0.5;
  const lookU = (getBlend(bs, "eyeLookUpLeft") + getBlend(bs, "eyeLookUpRight")) * 0.5;
  const lookD = (getBlend(bs, "eyeLookDownLeft") + getBlend(bs, "eyeLookDownRight")) * 0.5;
  const gazeSign = settings.mirror ? -1 : 1;
  target.gazeX = clamp((lookR - lookL) * 1.9 * gazeSign, -1, 1);
  target.gazeY = clamp((lookD - lookU) * 1.9, -1, 1);

  const jawRaw = getBlend(bs, "jawOpen");
  const mouthClose = getBlend(bs, "mouthClose");
  const funnel = getBlend(bs, "mouthFunnel");
  const pucker = getBlend(bs, "mouthPucker");
  const frown = (getBlend(bs, "mouthFrownLeft") + getBlend(bs, "mouthFrownRight")) * 0.5;
  const stretch = (getBlend(bs, "mouthStretchLeft") + getBlend(bs, "mouthStretchRight")) * 0.5;

  camMouthOpenVal = clamp((jawRaw - mouthClose * 0.72 - 0.026) / 0.27, 0, 1);
  camMouthClosedHard = mouthClose > 0.22 && jawRaw < 0.15;
  camMouthFormVal = clamp((smile * 1.25 + stretch * 0.45) - frown * 1.15 - pucker * 0.35, -1, 1);
  camMouthPuckerVal = clamp((Math.max(funnel * 1.15, pucker * 0.85) - 0.30) / 0.38, 0, 1);

  target.smile = clamp(smile * 1.15, 0, 1);

  if (settings.autoEmo && manualEmotion === "normal") {
    if (bInner > 0.58 && camMouthOpenVal > 0.72) {
      target.emotion = "shock";
    } else if (smile > 0.72 && camMouthOpenVal > 0.42) {
      target.emotion = "laugh";
    } else {
      target.emotion = "normal";
    }
  } else {
    target.emotion = manualEmotion;
  }
}

function bandEnergy(freqData, sampleRate, fftSize, hzLow, hzHigh) {
  const binHz = sampleRate / fftSize;
  const i0 = Math.max(1, Math.floor(hzLow / binHz));
  const i1 = Math.min(freqData.length - 1, Math.ceil(hzHigh / binHz));
  if (i1 <= i0) return 0;
  let sum = 0;
  for (let i = i0; i <= i1; i++) {
    const v = freqData[i] / 255;
    sum += v * v;
  }
  return Math.sqrt(sum / (i1 - i0 + 1));
}

function processMicrophone(now) {
  if (!micActive || !analyser || !audioTimeData || !audioFreqData) {
    target.voiceVol = 0;
    rawMeterLevel = 0;
    gateIsOpen = false;
    micFormDrift = 0;
    return;
  }

  analyser.getFloatTimeDomainData(audioTimeData);
  analyser.getByteFrequencyData(audioFreqData);

  const sr = audioCtx.sampleRate || 48000;
  const fft = analyser.fftSize;

  let sumSq = 0;
  for (let i = 0; i < audioTimeData.length; i++) sumSq += audioTimeData[i] * audioTimeData[i];
  const rms = Math.sqrt(sumSq / audioTimeData.length);

  const voiceCore = bandEnergy(audioFreqData, sr, fft, 180, 3200);
  const bMid = bandEnergy(audioFreqData, sr, fft, 650, 1650);
  const bHigh = bandEnergy(audioFreqData, sr, fft, 1750, 3400);

  const level = clamp((rms * 4.2 + voiceCore * 0.62) * settings.micGain, 0, 1);
  rawMeterLevel = lerp(rawMeterLevel, level, level > rawMeterLevel ? 0.65 : 0.32);

  if (noiseCalUntil > now) {
    noiseCalPeak = Math.max(noiseCalPeak, level);
    target.voiceVol = 0;
    return;
  } else if (noiseCalUntil > 0 && now >= noiseCalUntil) {
    noiseCalUntil = 0;
    const suggested = clamp(Math.round((noiseCalPeak + 0.07) * 100) / 100, 0.06, 0.62);
    settings.noiseGate = suggested;
    rngGate.value = String(suggested);
    updateGateMarker();
    saveSettings();
    btnNoiseCal.classList.remove("active");
    btnNoiseCal.textContent = "Шум 1.5с";
    statusText.textContent = `Шум замерен! Порог: ${Math.round(suggested * 100)}%`;
  }

  const gateOpen = settings.noiseGate;
  const gateClose = gateOpen * 0.65;

  if (!gateIsOpen) {
    if (level >= gateOpen && voiceCore > 0.05) {
      if (aboveGateSince === 0) aboveGateSince = now;
      if ((now - aboveGateSince) >= 38) {
        gateIsOpen = true;
        lastSpeechTime = now;
      }
    } else {
      aboveGateSince = 0;
    }
  } else {
    if (level >= gateClose) {
      lastSpeechTime = now;
    } else if ((now - lastSpeechTime) > 65) {
      gateIsOpen = false;
      aboveGateSince = 0;
    }
  }

  if (!gateIsOpen) {
    fastEnv = lerp(fastEnv, 0, 0.65);
    slowEnv = lerp(slowEnv, 0, 0.22);
    target.voiceVol = fastEnv < 0.02 ? 0 : fastEnv;
    micFormDrift = lerp(micFormDrift, 0, 0.2);
    return;
  }

  const speechNorm = clamp((level - gateClose) / Math.max(0.24, 0.90 - gateClose), 0, 1);
  const syllBoost = slowEnv > 0.12 ? clamp(speechNorm / Math.max(0.18, slowEnv * 1.12), 0.28, 1.32) : 1.0;
  const shaped = clamp(speechNorm * syllBoost, 0, 1);

  fastEnv = lerp(fastEnv, shaped, shaped > fastEnv ? 0.72 : 0.48);
  slowEnv = lerp(slowEnv, speechNorm, 0.10);
  target.voiceVol = fastEnv;

  const brightRatio = clamp((bHigh - bMid * 0.45) * 1.4, -0.25, 0.45);
  micFormDrift = lerp(micFormDrift, brightRatio, 0.22);
}

function resolveLipSync() {
  if (demoMode) return;
  const mode = settings.lipsyncMode;

  if (mode === "mic" || (!camActive && micActive)) {
    target.mouthOpen = target.voiceVol;
    target.mouthForm = micFormDrift * target.voiceVol;
    target.mouthPucker = 0;
  } else if (mode === "cam" || (camActive && !micActive)) {
    target.mouthOpen = camMouthClosedHard ? 0 : camMouthOpenVal;
    target.mouthForm = camMouthFormVal;
    target.mouthPucker = camMouthPuckerVal;
  } else if (camActive && micActive) {
    if (camMouthClosedHard && target.voiceVol < 0.18) {
      target.mouthOpen = 0;
    } else {
      target.mouthOpen = clamp(Math.max(camMouthOpenVal, target.voiceVol * 0.96), 0, 1);
    }
    target.mouthForm = clamp(camMouthFormVal + micFormDrift * 0.25, -1, 1);
    target.mouthPucker = camMouthPuckerVal;
  } else {
    target.mouthOpen = 0;
    target.mouthForm = 0;
    target.mouthPucker = 0;
  }
}

function updateAutoBehavior(now) {
  if (IS_OBS && obsConnectedToController) return;

  if (sculptMode && sculptLockPose && activeTab === "rigger" && !IS_OBS) {
    const km = KEYFORM_META[activeKeyform] || KEYFORM_META.base;
    const eyeOpen = km.previewEyeOpen ?? 1;
    const smileVal = km.previewSmile ?? 0;
    target.yaw = km.previewYaw;
    target.pitch = km.previewPitch;
    target.roll = 0;
    target.gazeX = 0;
    target.gazeY = 0;
    target.eyeOpenL = eyeOpen;
    target.eyeOpenR = eyeOpen;
    target.eyeSquintL = smileVal * 0.55;
    target.eyeSquintR = smileVal * 0.55;
    target.browL = smileVal * 0.18;
    target.browR = smileVal * 0.18;
    target.browTiltL = 0;
    target.browTiltR = 0;
    target.mouthOpen = km.previewMouth;
    target.mouthForm = smileVal;
    target.mouthPucker = 0;
    target.smile = smileVal;
    target.voiceVol = 0;
    return;
  }

  if (demoMode) {
    const t = now * 0.001;
    target.yaw = Math.sin(t * 1.05) * 0.68;
    target.pitch = Math.sin(t * 0.68) * 0.34;
    target.roll = Math.sin(t * 0.85) * 0.14;
    target.gazeX = Math.sin(t * 1.5) * 0.78;
    target.gazeY = Math.cos(t * 1.0) * 0.35;
    target.browL = Math.sin(t * 1.35) * 0.7;
    target.browR = Math.sin(t * 1.35 + 0.8) * 0.55;
    target.browTiltL = Math.sin(t * 1.35) * -0.09;
    target.browTiltR = Math.sin(t * 1.35 + 0.8) * 0.09;

    const talk = Math.pow(Math.max(0, Math.sin(t * 7.2) * (0.55 + 0.45 * Math.sin(t * 2.1))), 0.82);
    target.mouthOpen = talk * 0.92;
    target.mouthForm = Math.sin(t * 0.9) * 0.65;
    target.mouthPucker = Math.max(0, Math.sin(t * 0.75 + 2.4) - 0.55) * 1.85;
    target.smile = Math.max(0, target.mouthForm);
    target.eyeSquintL = target.smile * 0.65;
    target.eyeSquintR = target.smile * 0.65;
    target.voiceVol = talk * 0.85;
  }

  if (!camActive) {
    if (now >= nextAutoBlink) {
      autoBlinkStart = now;
      nextAutoBlink = now + 2800 + Math.random() * 2400;
    }
    const elapsed = now - autoBlinkStart;
    let openVal = 1.0;
    if (elapsed >= 0 && elapsed < 170) {
      openVal = 1.0 - Math.sin((elapsed / 170) * Math.PI);
    }
    target.eyeOpenL = openVal;
    target.eyeOpenR = openVal;

    if (!demoMode) {
      const t = now * 0.001;
      target.yaw = Math.sin(t * 0.48) * 0.18;
      target.pitch = Math.sin(t * 0.34) * 0.10;
      target.roll = Math.sin(t * 0.40) * 0.045;
      target.gazeX = Math.sin(t * 0.65) * 0.30;
      target.gazeY = Math.cos(t * 0.50) * 0.12;
      target.browL = Math.sin(t * 0.55) * 0.12 + target.voiceVol * 0.35;
      target.browR = Math.sin(t * 0.55) * 0.12 + target.voiceVol * 0.35;
      target.browTiltL = 0;
      target.browTiltR = 0;
      target.smile = target.voiceVol * 0.25;
      target.eyeSquintL = target.voiceVol * 0.18;
      target.eyeSquintR = target.voiceVol * 0.18;
    }
  }
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function stepPhysics(dt) {
  const speed = clamp(settings.smooth / 0.24, 0.45, 2.1);
  const headStiff = 155 * speed;
  const headDamp = 17.5 * Math.sqrt(speed);
  const bodyStiff = 48 * speed;
  const bodyDamp = 10.5 * Math.sqrt(speed);

  current.yaw = stepSpring(springs.yaw, target.yaw, headStiff, headDamp, dt);
  current.pitch = stepSpring(springs.pitch, target.pitch, headStiff, headDamp, dt);
  current.roll = stepSpring(springs.roll, target.roll, headStiff, headDamp, dt);

  current.bodyYaw = stepSpring(springs.bodyYaw, current.yaw * 0.62, bodyStiff, bodyDamp, dt);
  current.bodyPitch = stepSpring(springs.bodyPitch, current.pitch * 0.45, bodyStiff, bodyDamp, dt);
  current.bodyRoll = stepSpring(springs.bodyRoll, current.roll * 0.26 + current.yaw * 0.04, bodyStiff, bodyDamp, dt);

  const fast = clamp(1 - Math.pow(1 - Math.min(0.65, settings.smooth * 1.9), dt * 60), 0.12, 0.92);
  current.gazeX = lerp(current.gazeX, target.gazeX, fast);
  current.gazeY = lerp(current.gazeY, target.gazeY, fast);

  current.eyeOpenL = lerp(current.eyeOpenL, target.eyeOpenL, target.eyeOpenL < current.eyeOpenL ? 0.65 : 0.45);
  current.eyeOpenR = lerp(current.eyeOpenR, target.eyeOpenR, target.eyeOpenR < current.eyeOpenR ? 0.65 : 0.45);
  current.eyeSquintL = lerp(current.eyeSquintL, target.eyeSquintL, 0.32);
  current.eyeSquintR = lerp(current.eyeSquintR, target.eyeSquintR, 0.32);

  current.browL = stepSpring(springs.browL, target.browL, 210, 22, dt);
  current.browR = stepSpring(springs.browR, target.browR, 210, 22, dt);
  current.browTiltL = lerp(current.browTiltL, target.browTiltL, fast);
  current.browTiltR = lerp(current.browTiltR, target.browTiltR, fast);

  current.mouthOpen = clamp(stepSpring(springs.mouthOpen, target.mouthOpen, 420, 32, dt), 0, 1);
  current.mouthForm = clamp(stepSpring(springs.mouthForm, target.mouthForm, 220, 22, dt), -1, 1);
  current.mouthPucker = clamp(stepSpring(springs.mouthPucker, target.mouthPucker, 260, 24, dt), 0, 1);
  current.smile = lerp(current.smile, target.smile, 0.25);

  const bounceGoal = Math.pow(Math.max(target.voiceVol, current.mouthOpen * 0.5), 1.35) * 9.5;
  current.voiceBounce = Math.max(0, stepSpring(springs.bounce, bounceGoal, 160, 16, dt));

  const headX = current.yaw * 20;
  const accelX = (headX - current.prevHeadX) / Math.max(dt, 0.008);
  const accelRoll = (current.roll - current.prevRoll) / Math.max(dt, 0.008);
  current.prevHeadX = headX;
  current.prevRoll = current.roll;

  const restAngle = -current.roll * 0.95;
  const torque = (restAngle - current.earringAngle) * 62.0 - accelX * 0.02 - accelRoll * 0.38;
  current.earringVel += torque * dt;
  current.earringVel *= Math.pow(0.08, dt);
  current.earringAngle = clamp(current.earringAngle + current.earringVel * dt, -0.68, 0.68);

  // Step independent pendulum physics for EVERY layer in loaded PSD project!
  if (modelMode === "psd" && psdProject) {
    stepPsdLayerPhysics(psdProject, dt, accelX, accelRoll, current.roll);
  }

  current.glassesSlide = lerp(current.glassesSlide, settings.showGlasses ? 1 : 0, 0.20);
  current.gamepadSlide = lerp(current.gamepadSlide, settings.showGamepad ? 1 : 0, 0.16);
  current.micSlide = lerp(current.micSlide, settings.showMicProp ? 1 : 0, 0.16);

  for (const e of ["laugh", "rage", "shock", "smug"]) {
    current.emoBlend[e] = lerp(current.emoBlend[e], target.emotion === e ? 1 : 0, 0.22);
  }
  current.emoPulse = Math.max(0, current.emoPulse - dt * 3.2);
}

function drawEyeClipped(targetCtx, side, gazePxX, gazePxY, irisScale) {
  const eye = rigMeta.eyes[side];
  const irisImg = side === "left" ? assets.irisLeft : assets.irisRight;
  const poly = eye.socket_poly;

  targetCtx.save();
  targetCtx.beginPath();
  targetCtx.moveTo(poly[0][0], poly[0][1]);
  for (let i = 1; i < poly.length; i++) targetCtx.lineTo(poly[i][0], poly[i][1]);
  targetCtx.closePath();
  targetCtx.clip();

  const cx = eye.cx + gazePxX;
  const cy = eye.cy + gazePxY;
  targetCtx.translate(cx, cy);
  targetCtx.scale(irisScale, irisScale);
  targetCtx.drawImage(irisImg, -eye.box_r, -eye.box_r);
  targetCtx.restore();
}

function drawEyebrow(targetCtx, side, liftVal, tiltRad) {
  const b = rigMeta.brows[side];
  const img = side === "left" ? assets.browLeft : assets.browRight;
  const dy = -liftVal * 12.0;

  targetCtx.save();
  targetCtx.translate(b.cx, b.cy + dy);
  targetCtx.rotate(tiltRad);
  targetCtx.translate(-b.cx, -b.cy);
  targetCtx.drawImage(img, b.x, b.y);
  targetCtx.restore();
}

function drawStudioMicProp(now, voiceVol, slide, rw, rh) {
  if (slide < 0.02) return;
  const mp = settings.props.mic || { x: 0, y: 0, scale: 1, rot: 0, opacity: 1 };
  const sx = rw / 864;
  const sy = rh / 1152;
  const enterX = (1 - slide) * 240;
  const bob = Math.sin(now * 0.0021) * 1.5;

  ctx.save();
  ctx.scale(sx, sy);
  ctx.globalAlpha = clamp(mp.opacity ?? 1, 0.1, 1);
  // Pivot at microphone capsule (648, 822) so scale/rotate feel super intuitive!
  ctx.translate(648 + enterX + (mp.x || 0), 822 + bob + (mp.y || 0));
  if (mp.rot) ctx.rotate(mp.rot);
  ctx.scale(mp.scale ?? 1, mp.scale ?? 1);
  ctx.translate(-648, -822);

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#12151d";
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(890, 1080);
  ctx.lineTo(748, 910);
  ctx.lineTo(665, 845);
  ctx.stroke();

  ctx.strokeStyle = "#2b3140";
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(890, 1080);
  ctx.lineTo(748, 910);
  ctx.lineTo(665, 845);
  ctx.stroke();

  ctx.fillStyle = "#5b657c";
  ctx.strokeStyle = "#12151d";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(748, 910, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.translate(648, 822);
  ctx.rotate(-0.62);

  ctx.fillStyle = "#1e232e";
  ctx.strokeStyle = "#0e1118";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(-34, -68, 68, 128, 28);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = "rgba(255, 145, 58, 0.72)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(27, -42);
  ctx.lineTo(27, 42);
  ctx.stroke();

  ctx.fillStyle = "#141821";
  ctx.beginPath();
  ctx.roundRect(-32, -68, 64, 58, [26, 26, 4, 4]);
  ctx.fill();
  ctx.strokeStyle = "#0e1118";
  ctx.lineWidth = 4;
  ctx.stroke();

  const glow = 0.35 + voiceVol * 0.65;
  ctx.save();
  ctx.shadowColor = voiceVol > 0.35 ? "#ff7b29" : "#2fd6e8";
  ctx.shadowBlur = 10 + voiceVol * 24;
  ctx.fillStyle = voiceVol > 0.35
    ? `rgba(255, 132, 48, ${glow})`
    : `rgba(47, 214, 232, ${glow})`;
  ctx.fillRect(-31, -12, 62, 7);
  ctx.restore();

  ctx.fillStyle = voiceVol > 0.08 ? "#34d399" : "#ef4444";
  ctx.beginPath();
  ctx.arc(0, 26, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

function drawComicFx(targetCtx, now, rw, rh) {
  if (!target.fx) return;
  const t = (now - target.fxStamp) * 0.001;
  targetCtx.save();
  targetCtx.scale(rw / 864, rh / 1152);

  if (target.fx === "anger") {
    const pulse = 1 + Math.sin(now * 0.022) * 0.14;
    targetCtx.save();
    targetCtx.translate(542, 236);
    targetCtx.scale(pulse, pulse);
    targetCtx.lineCap = "round";
    targetCtx.lineWidth = 10;
    targetCtx.strokeStyle = "#18090c";
    const drawVein = () => {
      for (let i = 0; i < 4; i++) {
        targetCtx.save();
        targetCtx.rotate((i * Math.PI) / 2 + 0.25);
        targetCtx.beginPath();
        targetCtx.moveTo(8, -22);
        targetCtx.quadraticCurveTo(10, -8, 22, -8);
        targetCtx.stroke();
        targetCtx.restore();
      }
    };
    drawVein();
    targetCtx.lineWidth = 5.5;
    targetCtx.strokeStyle = "#ff3b3b";
    drawVein();
    targetCtx.restore();
  } else if (target.fx === "sweat") {
    const dropY = 235 + ((t * 28) % 52);
    const alpha = 1 - ((t * 28) % 52) / 60;
    targetCtx.save();
    targetCtx.globalAlpha = clamp(alpha + 0.25, 0, 1);
    targetCtx.translate(556, dropY);
    targetCtx.beginPath();
    targetCtx.moveTo(0, -24);
    targetCtx.bezierCurveTo(16, 2, 16, 22, 0, 22);
    targetCtx.bezierCurveTo(-16, 22, -16, 2, 0, -24);
    targetCtx.closePath();
    const grad = targetCtx.createLinearGradient(0, -24, 0, 22);
    grad.addColorStop(0, "#d8fbff");
    grad.addColorStop(1, "#2fd6e8");
    targetCtx.fillStyle = grad;
    targetCtx.fill();
    targetCtx.lineWidth = 4;
    targetCtx.strokeStyle = "#132230";
    targetCtx.stroke();
    targetCtx.fillStyle = "#ffffff";
    targetCtx.beginPath();
    targetCtx.ellipse(-5, 6, 3, 6, -0.25, 0, Math.PI * 2);
    targetCtx.fill();
    targetCtx.restore();
  } else if (target.fx === "hype") {
    const sparks = [
      { x: 255, y: 215, phase: 0, color: "#2fd6e8", s: 1.0 },
      { x: 615, y: 200, phase: 1.7, color: "#ff9b3d", s: 1.15 },
      { x: 230, y: 350, phase: 3.1, color: "#facc15", s: 0.85 },
      { x: 625, y: 340, phase: 4.5, color: "#2fd6e8", s: 0.9 },
    ];
    for (const sp of sparks) {
      const k = 0.65 + 0.55 * Math.abs(Math.sin(now * 0.008 + sp.phase));
      targetCtx.save();
      targetCtx.translate(sp.x, sp.y);
      targetCtx.rotate(Math.sin(now * 0.003 + sp.phase) * 0.3);
      targetCtx.scale(sp.s * k, sp.s * k);
      targetCtx.beginPath();
      for (let i = 0; i < 8; i++) {
        const r = i % 2 === 0 ? 26 : 8;
        const a = (i * Math.PI) / 4;
        if (i === 0) targetCtx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else targetCtx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      targetCtx.closePath();
      targetCtx.fillStyle = sp.color;
      targetCtx.fill();
      targetCtx.lineWidth = 3.5;
      targetCtx.strokeStyle = "#141821";
      targetCtx.stroke();
      targetCtx.restore();
    }
  }
  targetCtx.restore();
}

function composeBuiltinHead(now) {
  const hctx = headCompCtx;
  hctx.clearRect(0, 0, rigMeta.width, rigMeta.height);

  const er = rigMeta.earring;
  hctx.save();
  hctx.translate(er.pivotX, er.pivotY);
  hctx.rotate(current.earringAngle);
  hctx.translate(-er.pivotX, -er.pivotY);
  hctx.drawImage(assets.earring, er.x, er.y);
  hctx.restore();

  hctx.drawImage(assets.sclera, 0, 0);
  const gazePxX = clamp(current.gazeX * 7.8 + current.yaw * 2.2, -8.8, 8.8);
  const gazePxY = clamp(current.gazeY * 4.2 + current.pitch * 1.4, -4.8, 4.8);
  const irisScaleL = 1.0 - Math.max(0, current.eyeOpenL - 1.0) * 0.6;
  const irisScaleR = 1.0 - Math.max(0, current.eyeOpenR - 1.0) * 0.6;
  drawEyeClipped(hctx, "left", gazePxX, gazePxY, irisScaleL);
  drawEyeClipped(hctx, "right", gazePxX, gazePxY, irisScaleR);

  hctx.drawImage(assets.headBase, 0, 0);

  const fullEmoWeight = Math.max(
    current.emoBlend.laugh,
    current.emoBlend.rage,
    current.emoBlend.shock,
    current.emoBlend.smug
  );

  if (fullEmoWeight < 0.94) {
    hctx.save();
    hctx.globalAlpha = 1 - fullEmoWeight;
    drawLive2DEyelid(hctx, rigMeta, "left", current.eyeOpenL, current.eyeSquintL);
    drawLive2DEyelid(hctx, rigMeta, "right", current.eyeOpenR, current.eyeSquintR);
    if (current.eyeOpenL < 0.32) {
      hctx.save();
      hctx.globalAlpha = clamp((0.32 - current.eyeOpenL) / 0.28, 0, 1) * (1 - fullEmoWeight);
      hctx.drawImage(assets.blinkLeft, 0, 0);
      hctx.restore();
    }
    if (current.eyeOpenR < 0.32) {
      hctx.save();
      hctx.globalAlpha = clamp((0.32 - current.eyeOpenR) / 0.28, 0, 1) * (1 - fullEmoWeight);
      hctx.drawImage(assets.blinkRight, 0, 0);
      hctx.restore();
    }
    drawEyebrow(hctx, "left", current.browL, current.browTiltL);
    drawEyebrow(hctx, "right", current.browR, current.browTiltR);
    hctx.restore();
  }

  const allowMouth = 1 - current.emoBlend.shock * 0.95 - current.emoBlend.rage * 0.85 - current.emoBlend.laugh * 0.80;
  const open = current.mouthOpen;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  if (allowMouth > 0.04 && (open > 0.05 || current.mouthPucker > 0.32)) {
    const wRound = smoothstep(0.32, 0.58, current.mouthPucker) * (1 - smoothstep(0.68, 0.88, open));
    const wOpen = smoothstep(0.05, 0.16, open) * (1 - wRound);
    const wWide = smoothstep(0.50, 0.66, open) * (1 - wRound);
    const wSmile = smoothstep(0.35, 0.62, current.mouthForm) * wOpen * (1 - wWide * 0.85);
    const wMid = wOpen * (1 - wWide) * (1 - wSmile);

    const drawMouth = (img, w) => {
      if (!img || w <= 0.015) return;
      hctx.save();
      hctx.globalAlpha = clamp(w * allowMouth, 0, 1);
      hctx.drawImage(img, 0, 0);
      hctx.restore();
    };
    drawMouth(assets.mouthMid, wMid);
    drawMouth(assets.mouthEe, wSmile);
    drawMouth(assets.mouthRound, wRound);
    drawMouth(assets.mouthWide, wWide);
  }

  const emoMap = [
    ["laugh", assets.emoLaugh],
    ["rage", assets.emoRage],
    ["shock", assets.emoShock],
    ["smug", assets.emoSmug],
  ];
  for (const [key, img] of emoMap) {
    const w = current.emoBlend[key];
    if (w > 0.015) {
      hctx.save();
      hctx.globalAlpha = w;
      hctx.drawImage(img, 0, 0);
      hctx.restore();
    }
  }

  if (current.glassesSlide > 0.015) {
    const gp = settings.props.glasses || { x: 0, y: 0, scale: 1, rot: 0, opacity: 1 };
    hctx.save();
    const dropY = (1 - current.glassesSlide) * -220;
    hctx.globalAlpha = clamp(current.glassesSlide * 1.35, 0, 1) * clamp(gp.opacity ?? 1, 0.1, 1);
    const gx = 432 + current.yaw * 5.0 + (gp.x || 0);
    const gy = 345 + current.pitch * 3.0 + dropY + (gp.y || 0);
    hctx.translate(gx, gy);
    if (gp.rot) hctx.rotate(gp.rot);
    hctx.scale(gp.scale ?? 1, gp.scale ?? 1);
    hctx.translate(-432, -345);
    hctx.drawImage(assets.glasses, 0, 0);
    hctx.restore();
  }

  drawComicFx(hctx, now, rigMeta.width, rigMeta.height);
}

function drawRigEditorOverlay(rw, rh) {
  if (IS_OBS || activeTab !== "rigger") return;

  const drawHeadMesh = showMeshWireframe || (sculptMode && sculptMeshTarget === "head");
  const drawTorsoMesh = showMeshWireframe || (sculptMode && sculptMeshTarget === "torso");
  const isPsd = modelMode === "psd" && psdProject;
  const cx = isPsd ? (psdProject.faceCenter?.x ?? rw * 0.5) : rw * 0.5;

  if (drawTorsoMesh) {
    ctx.save();
    ctx.translate(meshGroupXform.tpX + meshGroupXform.torsoShiftX, meshGroupXform.tpY + meshGroupXform.torsoShiftY);
    ctx.rotate(meshGroupXform.torsoRoll);
    ctx.translate(-meshGroupXform.tpX, -meshGroupXform.tpY);
    torsoWarper.drawWireframe(ctx, sculptMode && sculptMeshTarget === "torso" ? "rgba(255, 160, 60, 0.45)" : "rgba(255, 160, 60, 0.22)");
    if (sculptMode && sculptMeshTarget === "torso") {
      torsoWarper.drawSculptOverlay(ctx, activeKeyform, {
        hover: sculptHover,
        radius: sculptBrushRadius,
        symmetryX: sculptSymmetryX,
        centerX: rw * 0.5,
      });
    }
    ctx.restore();
  }

  if (drawHeadMesh) {
    ctx.save();
    ctx.translate(meshGroupXform.hpX + meshGroupXform.headShiftX, meshGroupXform.hpY + meshGroupXform.headShiftY);
    ctx.rotate(meshGroupXform.headRoll);
    ctx.translate(-meshGroupXform.hpX, -meshGroupXform.hpY);
    headWarper.drawWireframe(ctx, sculptMode && sculptMeshTarget === "head" ? "rgba(47, 214, 232, 0.52)" : "rgba(47, 214, 232, 0.36)");
    if (sculptMode && sculptMeshTarget === "head") {
      headWarper.drawSculptOverlay(ctx, activeKeyform, {
        hover: sculptHover,
        radius: sculptBrushRadius,
        symmetryX: sculptSymmetryX,
        centerX: cx,
      });
    }
    ctx.restore();
  }

  if (!sculptMode && editPivotsMode && isPsd) {
    const s = rh / 1152;
    const drawHandle = (x, y, color, label) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = "rgba(10, 14, 22, 0.78)";
      ctx.lineWidth = 2.5 * s;
      ctx.beginPath();
      ctx.arc(x, y, 11 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 16 * s, y);
      ctx.lineTo(x + 16 * s, y);
      ctx.moveTo(x, y - 16 * s);
      ctx.lineTo(x, y + 16 * s);
      ctx.stroke();
      ctx.font = `bold ${Math.round(13 * s)}px Inter, sans-serif`;
      ctx.fillStyle = color;
      ctx.fillText(label, x + 16 * s, y - 8 * s);
      ctx.restore();
    };

    // Selected layer bounding box + draggable orange pivot
    const sel = getSelectedLayer();
    if (sel) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 123, 41, 0.85)";
      ctx.lineWidth = 2 * s;
      ctx.setLineDash([8 * s, 6 * s]);
      ctx.strokeRect(sel.left, sel.top, sel.width, sel.height);
      ctx.restore();
      drawHandle(sel.pivotX, sel.pivotY, "#ff7b29", `Пивот: ${sel.name}`);
    }

    // Global head/neck pivot handle (cyan)
    drawHandle(psdProject.headPivot.x, psdProject.headPivot.y, "#2fd6e8", "Шея (Head Pivot)");
  }
}

function renderAvatar(now) {
  if (!rigReady) return;

  const cw = canvas.width;
  const ch = canvas.height;
  ctx.clearRect(0, 0, cw, ch);

  const isPsd = modelMode === "psd" && psdProject;
  const rw = isPsd ? psdProject.width : rigMeta.width;
  const rh = isPsd ? psdProject.height : rigMeta.height;
  const tp = isPsd ? psdProject.torsoPivot : rigMeta.torsoPivot;
  const hp = isPsd ? psdProject.headPivot : rigMeta.headPivot;
  const faceCenter = isPsd ? psdProject.faceCenter : null;
  const mStr = settings.meshStrength;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const baseScale = (ch / rh) * settings.scale;
  const breath = Math.sin(now * 0.0021);
  const breathY = breath * 3.5 * (rh / 1152);

  const rageW = current.emoBlend.rage;
  const shockW = current.emoBlend.shock;
  const laughW = current.emoBlend.laugh;

  const rageShakeX = rageW > 0.1 ? Math.sin(now * 0.065) * 4.5 * rageW : 0;
  const rageShakeY = rageW > 0.1 ? Math.cos(now * 0.082) * 3.5 * rageW : 0;
  const laughBobY = laughW > 0.1 ? Math.abs(Math.sin(now * 0.018)) * -8 * laughW : 0;
  const shockJumpY = shockW > 0.1 ? -14 * shockW * (0.4 + 0.6 * current.emoPulse) : 0;

  const centerX = cw * 0.5 + rageShakeX;
  const anchorY = ch + settings.offsetY * dpr + rageShakeY;

  // Cache world transform for mouse pivot dragging
  worldXform.centerX = centerX;
  worldXform.anchorY = anchorY;
  worldXform.scale = baseScale;
  worldXform.rw = rw;
  worldXform.rh = rh;

  ctx.save();
  ctx.translate(centerX, anchorY);
  ctx.scale(baseScale, baseScale);
  ctx.translate(-rw * 0.5, -rh);

  const glowPower = Math.max(rageW, current.voiceBounce > 5 ? (current.voiceBounce - 5) / 14 : 0);
  if (glowPower > 0.05) {
    ctx.save();
    ctx.shadowColor = rageW > 0.2
      ? `rgba(255, 110, 24, ${0.78 * rageW})`
      : `rgba(47, 214, 232, ${0.42 * glowPower})`;
    ctx.shadowBlur = 26 * glowPower;
  }

  // Build runtime render state (includes activeCustomExprs for PSD expression overrides!)
  const renderState = isPsd
    ? { ...current, activeCustomExprs: Array.from(activeCustomExprIds) }
    : current;

  // === 1. GPU MESH-WARPED TORSO ===
  let torsoSource = assets.torso;
  if (isPsd) {
    composePsdGroup(psdTorsoCtx, psdProject, "torso", renderState);
    torsoSource = psdTorsoCanvas;
  }
  const torsoShiftX = current.bodyYaw * 8 * (rw / 864);
  const torsoShiftY = laughBobY * 0.45 + shockJumpY * 0.45;
  const torsoRoll = current.bodyRoll;
  const eyeClosedAvg = clamp(1.0 - (current.eyeOpenL + current.eyeOpenR) * 0.5, 0, 1);

  const warpedTorso = torsoWarper.warpTorso(torsoSource, {
    bodyYaw: current.bodyYaw,
    bodyPitch: current.bodyPitch,
    breath,
    bounce: current.voiceBounce,
    mouthOpen: current.mouthOpen,
    smile: current.smile,
    eyeClosed: eyeClosedAvg,
    strength: mStr,
  });

  meshGroupXform.tpX = tp.x;
  meshGroupXform.tpY = tp.y;
  meshGroupXform.torsoShiftX = torsoShiftX;
  meshGroupXform.torsoShiftY = torsoShiftY;
  meshGroupXform.torsoRoll = torsoRoll;

  ctx.save();
  ctx.translate(tp.x + torsoShiftX, tp.y + torsoShiftY);
  ctx.rotate(torsoRoll);
  ctx.translate(-tp.x, -tp.y);
  ctx.drawImage(warpedTorso, 0, 0);
  ctx.restore();

  // === 2. LIVE HEAD -> GPU 24×24 WEBGL MESH WARP ===
  if (isPsd) {
    composePsdGroup(headCompCtx, psdProject, "head", renderState);
    drawComicFx(headCompCtx, now, rw, rh);
  } else {
    composeBuiltinHead(now);
  }

  const rawO = current.mouthOpen * (1 - shockW * 0.8 - laughW * 0.7);
  const jawMorph = rawO < 0.55
    ? (rawO / 0.55) * 0.65
    : 0.20 + ((rawO - 0.55) / 0.45) * 0.80;

  const warpedHead = headWarper.warpHead(headCompCanvas, {
    yaw: current.yaw,
    pitch: current.pitch,
    jawMorph,
    mouthForm: current.mouthForm,
    mouthPucker: current.mouthPucker,
    smile: current.smile,
    eyeClosed: eyeClosedAvg,
    faceCenter,
    strength: mStr,
  });

  const headShiftX = (current.yaw * 10 + current.bodyYaw * 6) * (rw / 864);
  const headShiftY = (current.pitch * 8 + breathY * 0.9 - current.voiceBounce + laughBobY + shockJumpY) * (rh / 1152);
  const headRoll = current.roll;

  meshGroupXform.hpX = hp.x;
  meshGroupXform.hpY = hp.y;
  meshGroupXform.headShiftX = headShiftX;
  meshGroupXform.headShiftY = headShiftY;
  meshGroupXform.headRoll = headRoll;

  ctx.save();
  ctx.translate(hp.x + headShiftX, hp.y + headShiftY);
  ctx.rotate(headRoll);
  ctx.translate(-hp.x, -hp.y);
  ctx.drawImage(warpedHead, 0, 0);
  ctx.restore();

  if (glowPower > 0.05) ctx.restore();

  // === 3. FOREGROUND PROPS ===
  if (isPsd) {
    composePsdGroup(psdFgCtx, psdProject, "fg", renderState);
    ctx.drawImage(psdFgCanvas, 0, 0);
  } else if (current.gamepadSlide > 0.015) {
    const pp = settings.props.gamepad || { x: 0, y: 0, scale: 1, rot: 0, opacity: 1 };
    const gpSlideY = (1 - current.gamepadSlide) * 320;
    const playTilt = Math.sin(now * 0.0055) * 0.022 + current.roll * 0.12 + (pp.rot || 0);
    const playX = Math.sin(now * 0.004) * 5 + current.bodyYaw * 12 + (pp.x || 0);
    const playY = Math.cos(now * 0.009) * 3.5 + breathY * 0.65 - current.voiceBounce * 0.6 + gpSlideY + (pp.y || 0);

    ctx.save();
    ctx.globalAlpha = clamp(pp.opacity ?? 1, 0.1, 1);
    ctx.translate(432 + playX, 980 + playY);
    ctx.rotate(playTilt);
    ctx.scale(pp.scale ?? 1, pp.scale ?? 1);
    ctx.translate(-432, -980);
    ctx.drawImage(assets.gamepadHands, 0, 0);
    ctx.restore();
  }

  drawStudioMicProp(now, Math.max(target.voiceVol, current.mouthOpen * 0.5), current.micSlide, rw, rh);

  // Subtle selection outline when Stream -> "⚙ Настроить" prop editor is open
  if (!IS_OBS && activeTab === "stream" && propEditOpen) {
    const boxMap = {
      glasses: { cx: 432, cy: 345, w: 260, h: 100, show: settings.showGlasses, label: "Очки" },
      gamepad: { cx: 432, cy: 980, w: 390, h: 250, show: settings.showGamepad, label: "Геймпад" },
      mic: { cx: 648, cy: 822, w: 120, h: 165, show: settings.showMicProp, label: "Микрофон" },
    };
    const b = boxMap[activePropKey];
    const p = settings.props[activePropKey];
    if (b && b.show && p) {
      ctx.save();
      ctx.scale(rw / 864, rh / 1152);
      ctx.translate(b.cx + (p.x || 0), b.cy + (p.y || 0));
      if (p.rot) ctx.rotate(p.rot);
      const bw = b.w * (p.scale ?? 1);
      const bh = b.h * (p.scale ?? 1);
      ctx.strokeStyle = "rgba(47, 214, 232, 0.9)";
      ctx.lineWidth = 2.4;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(-bw * 0.5, -bh * 0.5, bw, bh);
      ctx.setLineDash([]);
      ctx.font = "bold 14px Inter, sans-serif";
      ctx.fillStyle = "#7eeeff";
      ctx.fillText(`${b.label} · тяни мышкой`, -bw * 0.5, -bh * 0.5 - 8);
      ctx.restore();
    }
  }

  // === 4. INOCHI2D / LIVE2D EDITOR OVERLAY (Wireframe Mesh + Draggable Pivots!) ===
  drawRigEditorOverlay(rw, rh);

  ctx.restore();
}

let prevTime = performance.now();
let fpsFrames = 0;
let fpsLast = performance.now();

function loop(now) {
  const dt = Math.min((now - prevTime) / 1000, 0.05);
  prevTime = now;

  if (!IS_OBS) {
    processMicrophone(now);
    processWebcam(now);
    resolveLipSync();
    updateAutoBehavior(now);
    sendStateToObs(now);

    barMic.style.width = `${Math.round(rawMeterLevel * 100)}%`;
    barMouth.style.width = `${Math.round(current.mouthOpen * 100)}%`;
    if (current.mouthOpen < 0.04 && current.mouthPucker < 0.35) {
      visemeVal.textContent = current.mouthForm > 0.35 ? "Улыбка" : "Закрыт";
    } else if (current.mouthPucker > 0.42) {
      visemeVal.textContent = "О / У";
    } else if (current.mouthForm > 0.38) {
      visemeVal.textContent = "И / Улыб";
    } else if (current.mouthOpen > 0.58) {
      visemeVal.textContent = "Широко А";
    } else {
      visemeVal.textContent = "Речь";
    }

    fpsFrames++;
    if (now - fpsLast >= 500) {
      fpsVal.textContent = String(Math.round((fpsFrames * 1000) / (now - fpsLast)));
      fpsFrames = 0;
      fpsLast = now;
    }
  } else {
    updateAutoBehavior(now);
  }

  stepPhysics(dt);
  renderAvatar(now);

  requestAnimationFrame(loop);
}

function syncPropButtons() {
  btnGlasses.classList.toggle("active", settings.showGlasses);
  btnGamepad.classList.toggle("active", settings.showGamepad);
  btnMicProp.classList.toggle("active", settings.showMicProp);
}

function updateGateMarker() {
  gateMarker.style.left = `${Math.round(clamp(settings.noiseGate, 0, 1) * 100)}%`;
}

async function uploadAndAddPngAccessory(file) {
  if (modelMode !== "psd" || !psdProject) {
    statusText.textContent = "Сначала открой наш .PSD или загрузи свой .PSD!";
    return;
  }
  try {
    statusText.textContent = `Загрузка аксессуара ${file.name}...`;
    const buf = await file.arrayBuffer();
    const up = await fetch("/api/upload-accessory", {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Filename": encodeURIComponent(file.name),
      },
      body: buf,
    });
    const res = await up.json();
    if (!res?.ok) throw new Error(res?.error || "Ошибка загрузки PNG");

    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = res.url;
    });

    const layer = appendCustomAccessoryLayer(psdProject, {
      id: res.id,
      name: res.name,
      img,
      url: res.url,
      role: "accessory",
      visible: true,
    });
    baseLayerVisibility.set(layer.id, false); // default base = hidden so capturing into emotion marks it "+ Показать"!
    selectedLayerId = layer.id;
    renderLayerListUI();
    selectLayer(layer.id);
    if (editingExprId) renderExprEditor();
    syncPsdConfigToServer();
    statusText.textContent = `Добавлен PNG-аксессуар: ${layer.name}`;
  } catch (err) {
    console.error(err);
    statusText.textContent = `Ошибка PNG: ${err.message}`;
  }
}

function initRigEditorUI() {
  // Populate Role <select>
  inspRole.innerHTML = "";
  for (const r of LAYER_ROLES) {
    const opt = document.createElement("option");
    opt.value = r.id;
    opt.textContent = r.label;
    inspRole.appendChild(opt);
  }

  // Tab switcher
  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.addEventListener("click", () => {
      activeTab = b.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach((x) => x.classList.toggle("active", x.dataset.tab === activeTab));
      document.getElementById("tab-stream").classList.toggle("hidden", activeTab !== "stream");
      document.getElementById("tab-rigger").classList.toggle("hidden", activeTab !== "rigger");
    });
  });

  // Upload .PSD button & file picker
  btnUploadPsd.addEventListener("click", () => filePsdInput.click());
  filePsdInput.addEventListener("change", async () => {
    const f = filePsdInput.files?.[0];
    if (!f) return;
    const buf = await f.arrayBuffer();
    await loadPsdFromArrayBuffer(buf, f.name);
    filePsdInput.value = "";
  });

  btnLoadOurPsd.addEventListener("click", openBuiltInExportedPsd);
  btnResetBuiltin.addEventListener("click", resetToBuiltinRig);

  // Add custom PNG accessory button & file input
  btnAddPngAcc.addEventListener("click", () => {
    if (modelMode !== "psd" || !psdProject) {
      statusText.textContent = "Сначала нажми «Открыть наш .PSD» или загрузи свой .PSD!";
      return;
    }
    filePngAccInput.click();
  });
  btnOpenPsdHint.addEventListener("click", () => {
    statusText.textContent = "Перетащи .PSD (модель) или .PNG (аксессуар) прямо в окно браузера!";
  });
  filePngAccInput.addEventListener("change", async () => {
    const f = filePngAccInput.files?.[0];
    if (f) await uploadAndAddPngAccessory(f);
    filePngAccInput.value = "";
  });

  // Drag-and-Drop .PSD anywhere onto the window!
  if (!IS_OBS) {
    let dragDepth = 0;
    window.addEventListener("dragenter", (e) => {
      e.preventDefault();
      dragDepth++;
      dropOverlay.classList.remove("hidden");
    });
    window.addEventListener("dragover", (e) => e.preventDefault());
    window.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropOverlay.classList.add("hidden");
    });
    window.addEventListener("drop", async (e) => {
      e.preventDefault();
      dragDepth = 0;
      dropOverlay.classList.add("hidden");
      const f = e.dataTransfer?.files?.[0];
      if (!f) return;
      if (f.name.toLowerCase().endsWith(".psd")) {
        document.querySelector('.tab-btn[data-tab="rigger"]')?.click();
        const buf = await f.arrayBuffer();
        await loadPsdFromArrayBuffer(buf, f.name);
      } else if (/\.(png|webp|jpe?g)$/i.test(f.name)) {
        document.querySelector('.tab-btn[data-tab="rigger"]')?.click();
        await uploadAndAddPngAccessory(f);
      } else if (f.name.toLowerCase().endsWith(".json")) {
        const text = await f.text();
        if (psdProject) {
          const parsed = JSON.parse(text);
          applyRigConfig(psdProject, parsed);
          if (parsed.customLayers) await hydrateCustomLayers(psdProject, parsed.customLayers);
          importAllKeyforms(psdProject.meshKeyforms);
          renderLayerListUI();
          selectLayer(selectedLayerId);
          renderCustomExpressionsUI();
          syncPsdConfigToServer();
        }
      }
    });
  }

  // Export / Import .vtub.json project
  btnExportVtub.addEventListener("click", () => {
    if (!psdProject) {
      statusText.textContent = "Сначала открой или загрузи .PSD модель!";
      return;
    }
    const cfg = serializeRigConfig(psdProject, exportAllKeyforms());
    const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${psdProject.filename.replace(/\.psd$/i, "")}.vtub.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    statusText.textContent = "Проект рига (.vtub.json с keyforms и эмоциями) сохранён!";
  });

  btnImportVtub.addEventListener("click", () => fileVtubInput.click());
  fileVtubInput.addEventListener("change", async () => {
    const f = fileVtubInput.files?.[0];
    if (!f || !psdProject) return;
    try {
      const cfg = JSON.parse(await f.text());
      applyRigConfig(psdProject, cfg);
      if (cfg.customLayers) await hydrateCustomLayers(psdProject, cfg.customLayers);
      importAllKeyforms(psdProject.meshKeyforms);
      renderLayerListUI();
      selectLayer(selectedLayerId);
      renderCustomExpressionsUI();
      syncPsdConfigToServer();
      statusText.textContent = `Применён проект рига: ${f.name}`;
    } catch (err) {
      statusText.textContent = `Ошибка .vtub.json: ${err.message}`;
    }
    fileVtubInput.value = "";
  });

  // Inspector controls
  chkShowMesh.addEventListener("change", () => { showMeshWireframe = chkShowMesh.checked; });
  chkEditPivots.addEventListener("change", () => { editPivotsMode = chkEditPivots.checked; });
  rngMeshStr.value = String(settings.meshStrength);
  rngMeshStr.addEventListener("input", () => {
    settings.meshStrength = Number(rngMeshStr.value);
    if (psdProject) psdProject.meshStrength = settings.meshStrength;
    saveSettings();
    syncPsdConfigToServer();
  });

  inspRole.addEventListener("change", () => {
    const l = getSelectedLayer();
    if (!l) return;
    l.role = inspRole.value;
    renderLayerListUI();
    syncPsdConfigToServer();
  });

  inspPx.addEventListener("input", () => {
    const l = getSelectedLayer();
    if (!l) return;
    l.parallaxX = Number(inspPx.value);
    valPx.textContent = l.parallaxX.toFixed(2);
    syncPsdConfigToServer();
  });
  inspPy.addEventListener("input", () => {
    const l = getSelectedLayer();
    if (!l) return;
    l.parallaxY = Number(inspPy.value);
    valPy.textContent = l.parallaxY.toFixed(2);
    syncPsdConfigToServer();
  });
  inspPhysAmp.addEventListener("input", () => {
    const l = getSelectedLayer();
    if (!l) return;
    l.physicsAmp = Number(inspPhysAmp.value);
    valPhys.textContent = l.physicsAmp.toFixed(2);
    syncPsdConfigToServer();
  });
  inspPhysStiff.addEventListener("input", () => {
    const l = getSelectedLayer();
    if (!l) return;
    l.physicsStiff = Number(inspPhysStiff.value);
    valStiff.textContent = String(Math.round(l.physicsStiff));
    syncPsdConfigToServer();
  });
  inspPhysDamp.addEventListener("input", () => {
    const l = getSelectedLayer();
    if (!l) return;
    l.physicsDamp = Number(inspPhysDamp.value);
    valDamp.textContent = l.physicsDamp.toFixed(1);
    syncPsdConfigToServer();
  });

  btnPivotCenter.addEventListener("click", () => {
    const l = getSelectedLayer();
    if (!l) return;
    l.pivotX = l.left + l.width * 0.5;
    l.pivotY = l.top + l.height * 0.5;
    syncPsdConfigToServer();
  });
  btnPivotTop.addEventListener("click", () => {
    const l = getSelectedLayer();
    if (!l) return;
    l.pivotX = l.left + l.width * 0.5;
    l.pivotY = l.top + l.height * 0.12;
    syncPsdConfigToServer();
  });

  // Custom PNG layer Position / Scale / Opacity / Attach to Emotion / Delete
  const moveCustomPivotWithDelta = (l, dx, dy) => {
    l.pivotX += dx;
    l.pivotY += dy;
  };
  inspPosX.addEventListener("input", () => {
    const l = getSelectedLayer();
    if (!l || !l.isCustom) return;
    const next = Number(inspPosX.value);
    moveCustomPivotWithDelta(l, next - l.left, 0);
    l.left = next;
    valCx.textContent = String(Math.round(next));
    syncPsdConfigToServer();
  });
  inspPosY.addEventListener("input", () => {
    const l = getSelectedLayer();
    if (!l || !l.isCustom) return;
    const next = Number(inspPosY.value);
    moveCustomPivotWithDelta(l, 0, next - l.top);
    l.top = next;
    valCy.textContent = String(Math.round(next));
    syncPsdConfigToServer();
  });
  inspScale.addEventListener("input", () => {
    const l = getSelectedLayer();
    if (!l || !l.isCustom) return;
    l.scale = Number(inspScale.value);
    valCscale.textContent = l.scale.toFixed(2);
    syncPsdConfigToServer();
  });
  inspOpacity.addEventListener("input", () => {
    const l = getSelectedLayer();
    if (!l || !l.isCustom) return;
    l.opacity = Number(inspOpacity.value);
    valCopac.textContent = String(Math.round(l.opacity * 100));
    syncPsdConfigToServer();
  });
  btnAccToExpr.addEventListener("click", () => {
    const l = getSelectedLayer();
    if (!l || !l.isCustom || !psdProject) return;
    let expr = getEditingExpr();
    if (!expr) {
      const defaultKeys = ["6", "7", "8", "9", "0", "r", "t", "y", "f"];
      const usedKeys = new Set(psdProject.customExpressions.map((e) => e.hotkey));
      const freeKey = defaultKeys.find((k) => !usedKeys.has(k)) || "";
      expr = {
        id: `expr_${Date.now().toString(36)}`,
        name: l.name,
        hotkey: freeKey,
        mode: "toggle",
        fx: "",
        showLayers: [l.id],
        hideLayers: [],
      };
      psdProject.customExpressions.push(expr);
      editingExprId = expr.id;
      l.visible = false; // hide by default so hotkey cleanly toggles it ON/OFF!
    } else {
      if (!expr.showLayers.includes(l.id)) expr.showLayers.push(l.id);
      expr.hideLayers = expr.hideLayers.filter((id) => id !== l.id);
    }
    renderLayerListUI();
    renderCustomExpressionsUI();
    renderExprEditor();
    syncPsdConfigToServer();
    statusText.textContent = `«${l.name}» привязан к эмоции «${expr.name}»`;
  });
  btnAccDelete.addEventListener("click", async () => {
    const l = getSelectedLayer();
    if (!l || !l.isCustom || !psdProject) return;
    const removedId = l.id;
    const removedName = l.name;
    removeCustomLayer(psdProject, removedId);
    baseLayerVisibility.delete(removedId);
    selectedLayerId = psdProject.layers.length > 0 ? psdProject.layers[psdProject.layers.length - 1].id : null;
    renderLayerListUI();
    selectLayer(selectedLayerId);
    renderCustomExpressionsUI();
    if (editingExprId) renderExprEditor();
    syncPsdConfigToServer();
    fetch(`/api/accessory/${encodeURIComponent(removedId)}`, { method: "DELETE" }).catch(() => {});
    statusText.textContent = `Удалён PNG-аксессуар: ${removedName}`;
  });

  setupCanvasPivotEditor();
  initSculptAndExpressionsUI();
}

function getEditingExpr() {
  if (!psdProject || !editingExprId) return null;
  return psdProject.customExpressions.find((e) => e.id === editingExprId) || null;
}

function activateCustomExpr(expr, forceState = null) {
  if (!expr) return;
  const shouldActivate = forceState !== null ? forceState : !activeCustomExprIds.has(expr.id);
  if (shouldActivate) {
    activeCustomExprIds.add(expr.id);
    if (expr.fx) {
      target.fx = expr.fx;
      target.fxStamp = performance.now();
    }
  } else {
    activeCustomExprIds.delete(expr.id);
    if (expr.fx && target.fx === expr.fx) target.fx = null;
  }
  document.querySelectorAll(".fx-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.fx === target.fx);
  });
  renderCustomExpressionsUI();
}

function renderCustomExpressionsUI() {
  const exprs = psdProject?.customExpressions || [];
  exprCount.textContent = `${exprs.length} шт.`;

  if (exprs.length === 0) {
    exprEmptyHint.classList.remove("hidden");
    customExprList.classList.add("hidden");
    customEmoStreamWrap.classList.add("hidden");
    exprEditor.classList.add("hidden");
    return;
  }

  exprEmptyHint.classList.add("hidden");
  customExprList.classList.remove("hidden");
  customExprList.innerHTML = "";

  customEmoStreamWrap.classList.remove("hidden");
  customEmoStreamGrid.innerHTML = "";

  for (const expr of exprs) {
    const isLive = activeCustomExprIds.has(expr.id);
    const isEditing = expr.id === editingExprId;

    // 1. Rig Editor tab row
    const item = document.createElement("div");
    item.className = `expr-item${isLive ? " active-live" : ""}${isEditing ? " editing" : ""}`;

    const keyPill = document.createElement("span");
    keyPill.className = "expr-key-pill";
    keyPill.textContent = expr.hotkey ? expr.hotkey.toUpperCase() : "—";

    const nameEl = document.createElement("span");
    nameEl.className = "expr-item-name";
    nameEl.textContent = expr.name;
    nameEl.title = "Нажми, чтобы редактировать";
    nameEl.addEventListener("click", () => {
      editingExprId = expr.id;
      renderCustomExpressionsUI();
      renderExprEditor();
    });

    const playBtn = document.createElement("button");
    playBtn.className = isLive ? "secondary active" : "ghost";
    playBtn.textContent = isLive ? "⏹" : "▶";
    playBtn.title = "Включить / выключить эмоцию";
    playBtn.addEventListener("click", () => activateCustomExpr(expr));

    item.appendChild(keyPill);
    item.appendChild(nameEl);
    item.appendChild(playBtn);
    customExprList.appendChild(item);

    // 2. Quick-trigger button inside Stream tab
    const sBtn = document.createElement("button");
    sBtn.className = `emo-btn${isLive ? " active" : ""}`;
    sBtn.innerHTML = `<span>${expr.hotkey ? expr.hotkey.toUpperCase() : "★"}</span> `;
    sBtn.appendChild(document.createTextNode(expr.name));
    sBtn.addEventListener("click", () => activateCustomExpr(expr));
    customEmoStreamGrid.appendChild(sBtn);
  }
}

function renderExprEditor() {
  const expr = getEditingExpr();
  if (!expr || !psdProject) {
    exprEditor.classList.add("hidden");
    return;
  }
  exprEditor.classList.remove("hidden");
  exprEdTitle.textContent = `Эмоция: ${expr.name}`;
  exprNameInput.value = expr.name;
  btnExprHotkey.textContent = listeningHotkey ? "Нажми клавишу..." : `[ ${expr.hotkey ? expr.hotkey.toUpperCase() : "—"} ]`;
  btnExprHotkey.classList.toggle("listening", listeningHotkey);
  exprModeSelect.value = expr.mode || "toggle";
  exprFxSelect.value = expr.fx || "";
  btnExprTest.textContent = activeCustomExprIds.has(expr.id) ? "⏹ Выкл. тест" : "▶ Проверить";

  const showSet = new Set(expr.showLayers);
  const hideSet = new Set(expr.hideLayers);
  exprLayerToggles.innerHTML = "";

  for (let i = psdProject.layers.length - 1; i >= 0; i--) {
    const l = psdProject.layers[i];
    const row = document.createElement("div");
    row.className = "expr-lt-row";
    const nm = document.createElement("span");
    nm.textContent = l.name;
    nm.title = l.folder ? `${l.folder}/${l.name}` : l.name;

    const btn = document.createElement("button");
    btn.className = "tri-btn ghost";
    const updateTri = () => {
      btn.classList.remove("state-show", "state-hide");
      if (showSet.has(l.id)) {
        btn.classList.add("state-show");
        btn.textContent = "Показать";
      } else if (hideSet.has(l.id)) {
        btn.classList.add("state-hide");
        btn.textContent = "Скрыть";
      } else {
        btn.textContent = "—";
      }
    };
    updateTri();

    btn.addEventListener("click", () => {
      if (showSet.has(l.id)) {
        showSet.delete(l.id);
        hideSet.add(l.id);
      } else if (hideSet.has(l.id)) {
        hideSet.delete(l.id);
      } else {
        showSet.add(l.id);
      }
      expr.showLayers = Array.from(showSet);
      expr.hideLayers = Array.from(hideSet);
      updateTri();
      syncPsdConfigToServer();
    });

    row.appendChild(nm);
    row.appendChild(btn);
    exprLayerToggles.appendChild(row);
  }
}

function captureDiffIntoExpr(expr) {
  if (!psdProject || !expr) return;
  const showLayers = [];
  const hideLayers = [];
  for (const l of psdProject.layers) {
    const baseVis = baseLayerVisibility.has(l.id) ? baseLayerVisibility.get(l.id) : l.visible;
    if (l.visible && !baseVis) showLayers.push(l.id);
    if (!l.visible && baseVis) hideLayers.push(l.id);
  }
  expr.showLayers = showLayers;
  expr.hideLayers = hideLayers;
}

function initSculptAndExpressionsUI() {
  // === Sculpt / Keyforms controls ===
  chkSculptMode.addEventListener("change", () => {
    sculptMode = chkSculptMode.checked;
    sculptControls.classList.toggle("hidden", !sculptMode);
    if (sculptMode) {
      statusText.textContent = "Режим деформера: тяни вершины прямо на персонаже!";
      canvas.style.cursor = "crosshair";
    } else {
      sculptHover = null;
      canvas.style.cursor = "";
    }
    updateKeyformBadges();
  });

  document.querySelectorAll(".seg-btn[data-mesh-target]").forEach((b) => {
    b.addEventListener("click", () => {
      sculptMeshTarget = b.dataset.meshTarget;
      document.querySelectorAll(".seg-btn[data-mesh-target]").forEach((x) => {
        x.classList.toggle("active", x.dataset.meshTarget === sculptMeshTarget);
      });
      updateKeyformBadges();
    });
  });

  document.querySelectorAll(".kf-btn").forEach((b) => {
    b.addEventListener("click", () => {
      activeKeyform = b.dataset.kf;
      updateKeyformBadges();
    });
  });

  rngBrush.addEventListener("input", () => {
    sculptBrushRadius = Number(rngBrush.value);
    valBrush.textContent = String(sculptBrushRadius);
  });
  chkSculptSym.addEventListener("change", () => { sculptSymmetryX = chkSculptSym.checked; });
  chkSculptLock.addEventListener("change", () => { sculptLockPose = chkSculptLock.checked; });

  btnKfUndo.addEventListener("click", undoSculpt);
  btnKfMirror.addEventListener("click", () => {
    const w = getActiveWarper();
    if (!w) return;
    pushSculptUndo();
    w.mirrorKeyformLR(activeKeyform);
    syncKeyformsAfterEdit();
    statusText.textContent = "Отразил вершины слева направо (L → R)";
  });
  btnKfReset.addEventListener("click", () => {
    const w = getActiveWarper();
    if (!w) return;
    pushSculptUndo();
    w.resetKeyform(activeKeyform);
    syncKeyformsAfterEdit();
    statusText.textContent = `Сброшен ключ: ${KEYFORM_META[activeKeyform]?.label || activeKeyform}`;
  });
  btnKfResetAll.addEventListener("click", () => {
    pushSculptUndo();
    if (headWarper) headWarper.resetAllKeyforms();
    if (torsoWarper) torsoWarper.resetAllKeyforms();
    syncKeyformsAfterEdit();
    statusText.textContent = "Все ключевые деформации сброшены";
  });

  // === Custom Expressions Editor ===
  btnAddExpr.addEventListener("click", () => {
    if (modelMode !== "psd" || !psdProject) {
      statusText.textContent = "Нажми «Открыть наш .PSD» или загрузи свой .PSD!";
      return;
    }
    const idx = psdProject.customExpressions.length + 1;
    const defaultKeys = ["6", "7", "8", "9", "0", "r", "t", "y", "f"];
    const usedKeys = new Set(psdProject.customExpressions.map((e) => e.hotkey));
    const freeKey = defaultKeys.find((k) => !usedKeys.has(k)) || "";
    const expr = {
      id: `expr_${Date.now().toString(36)}`,
      name: `Эмоция #${idx}`,
      hotkey: freeKey,
      mode: "toggle",
      fx: "",
      showLayers: [],
      hideLayers: [],
    };
    captureDiffIntoExpr(expr);
    psdProject.customExpressions.push(expr);
    editingExprId = expr.id;
    renderCustomExpressionsUI();
    renderExprEditor();
    syncPsdConfigToServer();
    statusText.textContent = `Создана «${expr.name}»${freeKey ? ` [хоткей ${freeKey.toUpperCase()}]` : ""}`;
  });

  btnClearExprs.addEventListener("click", () => {
    activeCustomExprIds.clear();
    renderCustomExpressionsUI();
    if (editingExprId) renderExprEditor();
  });

  btnExprClose.addEventListener("click", () => {
    listeningHotkey = false;
    editingExprId = null;
    exprEditor.classList.add("hidden");
    renderCustomExpressionsUI();
  });

  exprNameInput.addEventListener("input", () => {
    const expr = getEditingExpr();
    if (!expr) return;
    expr.name = exprNameInput.value || "Эмоция";
    exprEdTitle.textContent = `Эмоция: ${expr.name}`;
    renderCustomExpressionsUI();
    syncPsdConfigToServer();
  });

  btnExprHotkey.addEventListener("click", () => {
    listeningHotkey = !listeningHotkey;
    renderExprEditor();
  });

  exprModeSelect.addEventListener("change", () => {
    const expr = getEditingExpr();
    if (!expr) return;
    expr.mode = exprModeSelect.value;
    syncPsdConfigToServer();
  });

  exprFxSelect.addEventListener("change", () => {
    const expr = getEditingExpr();
    if (!expr) return;
    expr.fx = exprFxSelect.value;
    syncPsdConfigToServer();
  });

  btnExprCapture.addEventListener("click", () => {
    const expr = getEditingExpr();
    if (!expr) return;
    captureDiffIntoExpr(expr);
    renderExprEditor();
    syncPsdConfigToServer();
    statusText.textContent = `Снято слоёв: +${expr.showLayers.length} / −${expr.hideLayers.length}`;
  });

  btnExprTest.addEventListener("click", () => {
    const expr = getEditingExpr();
    if (!expr) return;
    activateCustomExpr(expr);
    renderExprEditor();
  });

  btnExprDelete.addEventListener("click", () => {
    if (!psdProject || !editingExprId) return;
    activeCustomExprIds.delete(editingExprId);
    psdProject.customExpressions = psdProject.customExpressions.filter((e) => e.id !== editingExprId);
    editingExprId = null;
    exprEditor.classList.add("hidden");
    renderCustomExpressionsUI();
    syncPsdConfigToServer();
  });
}

function initUI() {
  loadSavedSettings();

  if (IS_OBS) {
    document.body.classList.add("obs-mode");
  }
  applyBg(settings.bg);
  syncPropButtons();

  chkAutoEmo.checked = settings.autoEmo;
  chkMirror.checked = settings.mirror;
  rngHead.value = String(settings.headSens);
  rngSmooth.value = String(settings.smooth);
  rngMic.value = String(settings.micGain);
  rngGate.value = String(settings.noiseGate);
  updateGateMarker();
  rngScale.value = String(settings.scale);
  rngOffsetY.value = String(settings.offsetY);
  document.querySelectorAll(".ls-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.ls === settings.lipsyncMode);
  });

  if (!IS_OBS) refreshMicList();

  selMic.addEventListener("change", async () => {
    settings.micDeviceId = selMic.value;
    saveSettings();
    if (micActive) {
      await stopMic();
      await toggleMic();
    }
  });

  btnNoiseCal.addEventListener("click", async () => {
    if (!micActive) await toggleMic();
    if (!micActive) return;
    noiseCalPeak = 0;
    noiseCalUntil = performance.now() + 1500;
    btnNoiseCal.classList.add("active");
    btnNoiseCal.textContent = "Тишина...";
    statusText.textContent = "Помолчи 1.5 сек — замеряю шум комнаты...";
  });

  obsUrlInput.value = `${location.origin}/?obs=1`;

  btnCam.addEventListener("click", toggleCamera);
  btnMic.addEventListener("click", toggleMic);
  btnCalibrate.addEventListener("click", calibrateNeutral);
  btnDemo.addEventListener("click", () => {
    demoMode = !demoMode;
    btnDemo.classList.toggle("active", demoMode);
    statusText.textContent = demoMode ? "Live2D демо активно" : "Демо выключено";
  });

  btnGlasses.addEventListener("click", () => {
    settings.showGlasses = !settings.showGlasses;
    syncPropButtons();
    saveSettings();
  });
  btnGamepad.addEventListener("click", () => {
    settings.showGamepad = !settings.showGamepad;
    syncPropButtons();
    saveSettings();
  });
  btnMicProp.addEventListener("click", () => {
    settings.showMicProp = !settings.showMicProp;
    syncPropButtons();
    saveSettings();
  });

  // === Inline Prop Transform Editor (Glasses / Gamepad / Mic: Move, Scale, Rotate, Opacity + Drag/Wheel!) ===
  const btnTogglePropEd = document.getElementById("btn-toggle-prop-ed");
  const btnQuickAddPng = document.getElementById("btn-quick-add-png");
  const propEditor = document.getElementById("prop-editor");
  const rngPropScale = document.getElementById("rng-prop-scale");
  const rngPropX = document.getElementById("rng-prop-x");
  const rngPropY = document.getElementById("rng-prop-y");
  const rngPropRot = document.getElementById("rng-prop-rot");
  const rngPropOpac = document.getElementById("rng-prop-opac");
  const valPropScale = document.getElementById("val-prop-scale");
  const valPropX = document.getElementById("val-prop-x");
  const valPropY = document.getElementById("val-prop-y");
  const valPropRot = document.getElementById("val-prop-rot");
  const valPropOpac = document.getElementById("val-prop-opac");
  const btnPropReset = document.getElementById("btn-prop-reset");
  const btnPropResetAll = document.getElementById("btn-prop-reset-all");

  const syncPropSliders = () => {
    const p = settings.props[activePropKey];
    if (!p) return;
    rngPropScale.value = String(p.scale);
    rngPropX.value = String(Math.round(p.x));
    rngPropY.value = String(Math.round(p.y));
    rngPropRot.value = String(Math.round((p.rot * 180) / Math.PI));
    rngPropOpac.value = String(p.opacity);
    valPropScale.textContent = p.scale.toFixed(2);
    valPropX.textContent = String(Math.round(p.x));
    valPropY.textContent = String(Math.round(p.y));
    valPropRot.textContent = String(Math.round((p.rot * 180) / Math.PI));
    valPropOpac.textContent = String(Math.round(p.opacity * 100));
    document.querySelectorAll(".prop-tab").forEach((t) => t.classList.toggle("active", t.dataset.pt === activePropKey));
  };

  const ensurePropVisible = (k) => {
    if (k === "glasses") settings.showGlasses = true;
    else if (k === "gamepad") settings.showGamepad = true;
    else if (k === "mic") settings.showMicProp = true;
    syncPropButtons();
  };

  btnTogglePropEd.addEventListener("click", () => {
    propEditOpen = !propEditOpen;
    propEditor.classList.toggle("hidden", !propEditOpen);
    btnTogglePropEd.classList.toggle("active", propEditOpen);
    if (propEditOpen) {
      ensurePropVisible(activePropKey);
      syncPropSliders();
      canvas.style.cursor = "grab";
      statusText.textContent = "Тащи очки/геймпад/микрофон мышкой · колёсико = размер";
    } else if (!sculptMode) {
      canvas.style.cursor = "";
    }
  });

  // One-click "+ Своя PNG" directly from Stream tab (switches to PSD rig + opens PNG picker!)
  btnQuickAddPng.addEventListener("click", async () => {
    document.querySelector('.tab-btn[data-tab="rigger"]')?.click();
    if (modelMode !== "psd" || !psdProject) {
      await openBuiltInExportedPsd();
    }
    filePngAccInput.click();
  });

  document.querySelectorAll(".prop-tab").forEach((t) => {
    t.addEventListener("click", () => {
      activePropKey = t.dataset.pt;
      ensurePropVisible(activePropKey);
      syncPropSliders();
      saveSettings();
    });
  });

  rngPropScale.addEventListener("input", () => {
    settings.props[activePropKey].scale = Number(rngPropScale.value);
    syncPropSliders();
    saveSettings();
  });
  rngPropX.addEventListener("input", () => {
    settings.props[activePropKey].x = Number(rngPropX.value);
    syncPropSliders();
    saveSettings();
  });
  rngPropY.addEventListener("input", () => {
    settings.props[activePropKey].y = Number(rngPropY.value);
    syncPropSliders();
    saveSettings();
  });
  rngPropRot.addEventListener("input", () => {
    settings.props[activePropKey].rot = (Number(rngPropRot.value) * Math.PI) / 180;
    syncPropSliders();
    saveSettings();
  });
  rngPropOpac.addEventListener("input", () => {
    settings.props[activePropKey].opacity = Number(rngPropOpac.value);
    syncPropSliders();
    saveSettings();
  });
  btnPropReset.addEventListener("click", () => {
    settings.props[activePropKey] = { x: 0, y: 0, scale: 1.0, rot: 0, opacity: 1.0 };
    syncPropSliders();
    saveSettings();
  });
  btnPropResetAll.addEventListener("click", () => {
    settings.props = DEFAULT_PROPS();
    syncPropSliders();
    saveSettings();
  });

  // Direct mouse drag & scroll-wheel resize for Glasses / Gamepad / Mic when Prop Editor is open!
  if (!IS_OBS) {
    canvas.addEventListener("pointerdown", (e) => {
      if (activeTab !== "stream" || !propEditOpen) return;
      const pt = clientToModelCoords(e.clientX, e.clientY);
      const sx = 864 / worldXform.rw;
      const sy = 1152 / worldXform.rh;
      const mx = pt.x * sx;
      const my = pt.y * sy;

      // Smart hit-test visible props (pick closest center inside box), fallback to activePropKey
      const candidates = [
        { key: "mic", cx: 648 + settings.props.mic.x, cy: 822 + settings.props.mic.y, r: 105 * settings.props.mic.scale, show: settings.showMicProp },
        { key: "glasses", cx: 432 + settings.props.glasses.x, cy: 345 + settings.props.glasses.y, r: 145 * settings.props.glasses.scale, show: settings.showGlasses },
        { key: "gamepad", cx: 432 + settings.props.gamepad.x, cy: 980 + settings.props.gamepad.y, r: 215 * settings.props.gamepad.scale, show: settings.showGamepad },
      ].filter((c) => c.show && Math.hypot(mx - c.cx, my - c.cy) <= c.r);

      let chosen = activePropKey;
      if (candidates.length > 0) {
        candidates.sort((a, b) => Math.hypot(mx - a.cx, my - a.cy) - Math.hypot(mx - b.cx, my - b.cy));
        chosen = candidates[0].key;
      }
      activePropKey = chosen;
      ensurePropVisible(chosen);
      syncPropSliders();
      propDragStart = {
        key: chosen,
        startX: mx,
        startY: my,
        origX: settings.props[chosen].x,
        origY: settings.props[chosen].y,
      };
      canvas.style.cursor = "grabbing";
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!propDragStart) return;
      const pt = clientToModelCoords(e.clientX, e.clientY);
      const mx = pt.x * (864 / worldXform.rw);
      const my = pt.y * (1152 / worldXform.rh);
      const p = settings.props[propDragStart.key];
      p.x = clamp(propDragStart.origX + (mx - propDragStart.startX), -340, 340);
      p.y = clamp(propDragStart.origY + (my - propDragStart.startY), -340, 340);
      syncPropSliders();
    });

    const endPropDrag = () => {
      if (!propDragStart) return;
      propDragStart = null;
      canvas.style.cursor = propEditOpen ? "grab" : "";
      saveSettings();
    };
    canvas.addEventListener("pointerup", endPropDrag);
    canvas.addEventListener("pointercancel", endPropDrag);

    canvas.addEventListener("wheel", (e) => {
      if (activeTab !== "stream" || !propEditOpen) return;
      e.preventDefault();
      const p = settings.props[activePropKey];
      const delta = e.deltaY < 0 ? 0.05 : -0.05;
      p.scale = clamp(Math.round((p.scale + delta) * 100) / 100, 0.3, 2.5);
      syncPropSliders();
      saveSettings();
    }, { passive: false });
  }

  document.querySelectorAll(".fx-btn").forEach((b) => {
    b.addEventListener("click", () => triggerFx(b.dataset.fx));
  });

  const toggleHelp = (forceState = null) => {
    if (IS_OBS || !helpModal) return;
    const isHidden = helpModal.classList.contains("hidden");
    const open = forceState !== null ? forceState : isHidden;
    helpModal.classList.toggle("hidden", !open);
  };
  btnHelp.addEventListener("click", () => toggleHelp(true));
  btnHelpClose.addEventListener("click", () => toggleHelp(false));
  btnHelpOk.addEventListener("click", () => toggleHelp(false));
  helpModal.addEventListener("click", (e) => {
    if (e.target === helpModal) toggleHelp(false);
  });
  document.querySelectorAll(".help-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const targetTab = tab.dataset.htab;
      document.querySelectorAll(".help-tab").forEach((t) => t.classList.toggle("active", t.dataset.htab === targetTab));
      document.querySelectorAll(".help-pane").forEach((p) => p.classList.toggle("active", p.dataset.hpane === targetTab));
    });
  });

  // Expose toggleHelp on window for F1/Esc handler
  window.__toggleVtuberHelp = toggleHelp;

  const togglePanel = () => {
    const hidden = document.body.classList.toggle("panel-hidden");
    btnShowPanel.classList.toggle("hidden", !hidden);
    setTimeout(resizeCanvas, 260);
  };
  btnHide.addEventListener("click", togglePanel);
  btnShowPanel.addEventListener("click", togglePanel);

  document.querySelectorAll(".emo-btn").forEach((b) => {
    b.addEventListener("click", () => setManualEmotion(b.dataset.emo));
  });

  document.querySelectorAll(".bg-btn").forEach((b) => {
    b.addEventListener("click", () => applyBg(b.dataset.bg));
  });

  btnCopyObs.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(obsUrlInput.value);
      btnCopyObs.textContent = "Скопировано!";
      setTimeout(() => { btnCopyObs.textContent = "Копировать"; }, 1400);
    } catch {
      obsUrlInput.select();
      document.execCommand("copy");
    }
  });

  document.querySelectorAll(".ls-btn").forEach((b) => {
    b.addEventListener("click", () => {
      settings.lipsyncMode = b.dataset.ls;
      document.querySelectorAll(".ls-btn").forEach((x) => x.classList.toggle("active", x.dataset.ls === settings.lipsyncMode));
      saveSettings();
    });
  });

  chkAutoEmo.addEventListener("change", () => { settings.autoEmo = chkAutoEmo.checked; saveSettings(); });
  chkMirror.addEventListener("change", () => { settings.mirror = chkMirror.checked; saveSettings(); });
  rngHead.addEventListener("input", () => { settings.headSens = Number(rngHead.value); saveSettings(); });
  rngSmooth.addEventListener("input", () => { settings.smooth = Number(rngSmooth.value); saveSettings(); });
  rngMic.addEventListener("input", () => { settings.micGain = Number(rngMic.value); saveSettings(); });
  rngGate.addEventListener("input", () => { settings.noiseGate = Number(rngGate.value); updateGateMarker(); saveSettings(); });
  rngScale.addEventListener("input", () => { settings.scale = Number(rngScale.value); saveSettings(); });
  rngOffsetY.addEventListener("input", () => { settings.offsetY = Number(rngOffsetY.value); saveSettings(); });

  window.addEventListener("keydown", (e) => {
    if (IS_OBS) return;

    if (e.key === "F1") {
      e.preventDefault();
      window.__toggleVtuberHelp?.();
      return;
    }
    if (e.key === "Escape" && !listeningHotkey && helpModal && !helpModal.classList.contains("hidden")) {
      window.__toggleVtuberHelp?.(false);
      return;
    }

    // Hotkey capture mode for Custom Expression Editor
    if (listeningHotkey) {
      e.preventDefault();
      const expr = getEditingExpr();
      if (e.key === "Escape") {
        listeningHotkey = false;
      } else if (e.key === "Backspace" || e.key === "Delete") {
        if (expr) expr.hotkey = "";
        listeningHotkey = false;
        syncPsdConfigToServer();
      } else if (e.key.length === 1 || /^F\d{1,2}$/i.test(e.key)) {
        if (expr) expr.hotkey = e.key.toLowerCase();
        listeningHotkey = false;
        syncPsdConfigToServer();
      }
      renderCustomExpressionsUI();
      renderExprEditor();
      return;
    }

    if (["INPUT", "SELECT"].includes(e.target.tagName)) return;

    // Ctrl+Z Undo inside Mesh Keyform Editor
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && sculptMode) {
      e.preventDefault();
      undoSculpt();
      return;
    }

    const k = e.key.toLowerCase();

    // Custom PSD expression hotkeys (toggle or hold!)
    if (psdProject?.customExpressions?.length && !e.repeat) {
      const matched = psdProject.customExpressions.find((ex) => ex.hotkey && ex.hotkey === k);
      if (matched) {
        if (matched.mode === "hold") activateCustomExpr(matched, true);
        else activateCustomExpr(matched);
        if (editingExprId === matched.id) renderExprEditor();
        return;
      }
    }

    if (k === "1") setManualEmotion("normal");
    else if (k === "2") setManualEmotion("laugh");
    else if (k === "3") setManualEmotion("rage");
    else if (k === "4") setManualEmotion("shock");
    else if (k === "5") setManualEmotion("smug");
    else if (k === "g") { settings.showGlasses = !settings.showGlasses; syncPropButtons(); saveSettings(); }
    else if (k === "p") { settings.showGamepad = !settings.showGamepad; syncPropButtons(); saveSettings(); }
    else if (k === "m") { settings.showMicProp = !settings.showMicProp; syncPropButtons(); saveSettings(); }
    else if (k === "q") triggerFx("anger");
    else if (k === "w") triggerFx("sweat");
    else if (k === "e") triggerFx("hype");
    else if (k === "c") calibrateNeutral();
    else if (k === "h") togglePanel();
  });

  window.addEventListener("keyup", (e) => {
    if (IS_OBS || !psdProject?.customExpressions?.length) return;
    const k = e.key.toLowerCase();
    const matched = psdProject.customExpressions.find((ex) => ex.hotkey && ex.hotkey === k && ex.mode === "hold");
    if (matched) {
      activateCustomExpr(matched, false);
      if (editingExprId === matched.id) renderExprEditor();
    }
  });

  initRigEditorUI();
  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();
}

initUI();
connectWebSocket();
loadRig().then(() => {
  requestAnimationFrame(loop);
});

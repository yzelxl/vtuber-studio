/**
 * Universal Live2D / Inochi2D-style PSD Rig Engine for Browser & OBS:
 *  - Parses any multi-layer .PSD locally via ag-psd (preserving layer order, folders, blend modes, alpha)
 *  - Smart multilingual auto-rigger (EN / RU / JP Live2D naming conventions)
 *  - Per-layer editable Pivot (drag on canvas!), Role, Visibility, Parallax X/Y, Pendulum Physics (hair/ears/earrings/accessories!)
 *  - Works with GPU WebGL 24x24 Mesh-Warp (3D spherical head turn, elastic jaw, 3D shoulder turn)
 *  - Supports exporting/importing .vtub.json rig projects & syncing custom PSD models live to OBS!
 */

import { readPsd } from "./vendor/ag-psd.mjs";

export const LAYER_ROLES = [
  { id: "torso", label: "Тело / Одежда (Торс)", group: "torso" },
  { id: "hair_back", label: "Волосы сзади (физика)", group: "torso" },
  { id: "head", label: "Голова / Лицо", group: "head" },
  { id: "sclera", label: "Белки глаз (Склера)", group: "head" },
  { id: "iris_l", label: "Зрачок Левый (взгляд)", group: "head" },
  { id: "iris_r", label: "Зрачок Правый (взгляд)", group: "head" },
  { id: "eye_l", label: "Глаз Левый (откр / сжим)", group: "head" },
  { id: "eye_r", label: "Глаз Правый (откр / сжим)", group: "head" },
  { id: "blink_l", label: "Моргание Левый глаз", group: "head" },
  { id: "blink_r", label: "Моргание Правый глаз", group: "head" },
  { id: "brow_l", label: "Бровь Левая", group: "head" },
  { id: "brow_r", label: "Бровь Правая", group: "head" },
  { id: "mouth_closed", label: "Рот (Закрыт)", group: "head" },
  { id: "mouth_mid", label: "Рот (Речь / Средний)", group: "head" },
  { id: "mouth_wide", label: "Рот (Широкий А)", group: "head" },
  { id: "mouth_round", label: "Рот (О / У)", group: "head" },
  { id: "mouth_ee", label: "Рот (Улыбка / И)", group: "head" },
  { id: "hair_front", label: "Волосы / Серьга (физика)", group: "head" },
  { id: "accessory", label: "Аксессуар головы (Очки/Рога)", group: "head" },
  { id: "emo_laugh", label: "Эмоция [2] Смех", group: "head" },
  { id: "emo_rage", label: "Эмоция [3] Ярость", group: "head" },
  { id: "emo_shock", label: "Эмоция [4] Шок", group: "head" },
  { id: "emo_smug", label: "Эмоция [5] Прищур", group: "head" },
  { id: "prop_fg", label: "Передний план (Геймпад/Руки)", group: "fg" },
];

export const ROLE_MAP = Object.fromEntries(LAYER_ROLES.map((r) => [r.id, r]));

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function guessSide(fullPathLower, cx, docW) {
  if (/(\b|_|-)(left|l|лев|左)(\b|_|-|$)/i.test(fullPathLower)) return "l";
  if (/(\b|_|-)(right|r|прав|右)(\b|_|-|$)/i.test(fullPathLower)) return "r";
  return cx < docW * 0.5 ? "l" : "r";
}

function autoDetectRole(name, folderPath, cx, cy, docW, docH) {
  const full = `${folderPath}/${name}`.toLowerCase();
  const n = name.toLowerCase();
  const side = guessSide(full, cx, docW);

  // Foreground props
  if (/(gamepad|controller|prop_fg|props_foreground|геймпад|руки_впереди)/i.test(full)) return "prop_fg";

  // Emotions
  if (/(emo_laugh|emotion.*laugh|смех)/i.test(full)) return "emo_laugh";
  if (/(emo_rage|emotion.*rage|angry|ярост|берсерк)/i.test(full)) return "emo_rage";
  if (/(emo_shock|emotion.*shock|surpris|шок)/i.test(full)) return "emo_shock";
  if (/(emo_smug|emotion.*smug|прищур)/i.test(full)) return "emo_smug";

  // Accessories
  if (/(glasses|visor|hat|crown|horn|mask|очки|шляп|рог|маск)/i.test(full)) return "accessory";

  // Earrings / Physics front hair / bangs / ahoge / ribbons
  if (/(earring|bang|front.?hair|hair.?front|ahoge|ribbon|bow|twintail|side.?hair|前髪|アホ毛|серьг|чёлка|челка|бант)/i.test(full)) {
    return "hair_front";
  }
  if (/(back.?hair|hair.?back|rear.?hair|後ろ髪|волосы.?зад)/i.test(full)) {
    return "hair_back";
  }

  // Blink / Closed eyelids
  if (/(blink|eye.?close|closed.?eye|sleep|閉じ目|морган|веко.?закр)/i.test(full)) {
    return side === "l" ? "blink_l" : "blink_r";
  }

  // Irises / Pupils / Eye highlights
  if (/(iris|pupil|eyeball|eye.?light|highlight.*eye|瞳|黒目|зрачок|радужк)/i.test(full)) {
    return side === "l" ? "iris_l" : "iris_r";
  }

  // Sclera / Eye white
  if (/(sclera|eye.?white|white.?eye|白目|склер|белок)/i.test(full)) {
    return "sclera";
  }

  // Eyebrows
  if (/(eyebrow|brow|眉|бров)/i.test(full)) {
    return side === "l" ? "brow_l" : "brow_r";
  }

  // Open eyes / lashes
  if (/(eye|lash|lid|目|まつ毛|глаз|ресниц)/i.test(full) && !/(brow|eyebrow|glasses)/i.test(full)) {
    return side === "l" ? "eye_l" : "eye_r";
  }

  // Mouths
  if (/(mouth_wide|mouth.?a\b|wide.?mouth|рот.?широк)/i.test(full)) return "mouth_wide";
  if (/(mouth_round|mouth.?o\b|mouth.?u\b|round.?mouth|рот.?о)/i.test(full)) return "mouth_round";
  if (/(mouth_ee|mouth.?i\b|mouth.?e\b|mouth.?smile|рот.?и|улыбк)/i.test(full)) return "mouth_ee";
  if (/(mouth_closed|closed.?mouth|mouth.?close|рот.?закр)/i.test(full)) return "mouth_closed";
  if (/(mouth|lip|teeth|tongue|jaw|口|歯|舌|рот|губ|зуб|язык)/i.test(full) && !/(mustache|head_mouthless)/i.test(full)) {
    return "mouth_mid";
  }

  // Torso / Body / Neck / Clothes / Arms / Headphones on neck
  if (/(torso|body|neck|cloth|shirt|jacket|coat|hoodie|dress|chest|shoulder|arm|hand|chain|headphone|胴|体|服|首|торс|тело|куртк|шея|одежд|наушник)/i.test(full)) {
    return "torso";
  }

  // Head / Face / Ears / Beard / Nose / Mustache
  if (/(head|face|ear|nose|beard|mustache|cheek|blush|chin|skin|頭|顔|耳|голов|лиц|ух|бород|ус|нос)/i.test(full)) {
    return "head";
  }

  // Fallback by vertical center in canvas
  return cy < docH * 0.56 ? "head" : "torso";
}

function defaultLayerParams(role, left, top, w, h) {
  const cx = left + w * 0.5;
  const cy = top + h * 0.5;
  let pivotX = cx;
  let pivotY = cy;
  let parallaxX = 0;
  let parallaxY = 0;
  let physicsAmp = 0;
  let physicsStiff = 55;
  let physicsDamp = 6.5;

  if (role === "hair_front") {
    pivotX = cx;
    pivotY = top + h * 0.12; // hang from roots / lobe!
    parallaxX = 0.25;
    parallaxY = 0.15;
    physicsAmp = 1.0;
    physicsStiff = 60;
    physicsDamp = 6.0;
  } else if (role === "hair_back") {
    pivotX = cx;
    pivotY = top + h * 0.15;
    parallaxX = -0.35;
    parallaxY = -0.15;
    physicsAmp = 0.85;
    physicsStiff = 38;
    physicsDamp = 5.2;
  } else if (role === "accessory") {
    parallaxX = 0.55;
    parallaxY = 0.35;
  } else if (role === "brow_l" || role === "brow_r") {
    parallaxX = 0.22;
    parallaxY = 0.16;
  } else if (role === "torso") {
    pivotX = cx;
    pivotY = top + h * 0.95;
  }

  return { pivotX, pivotY, parallaxX, parallaxY, physicsAmp, physicsStiff, physicsDamp };
}

/**
 * Parse an ArrayBuffer of a .PSD file into a ready-to-animate Live2D/Inochi2D rig project.
 */
export function parsePsdToRig(arrayBuffer, filename = "custom.psd", savedConfig = null) {
  const psd = readPsd(arrayBuffer, {
    skipCompositeImageData: true,
    skipThumbnail: true,
    useCanvas: true,
  });

  const width = psd.width || 1024;
  const height = psd.height || 1024;
  const flatLayers = [];
  let seq = 0;

  function walk(nodes, folderPath = [], parentHidden = false) {
    if (!nodes) return;
    for (const node of nodes) {
      const isHidden = parentHidden || Boolean(node.hidden);
      if (node.children && node.children.length > 0) {
        walk(node.children, [...folderPath, node.name || "Group"], isHidden);
      } else if (node.canvas && node.canvas.width > 0 && node.canvas.height > 0) {
        const id = `L${seq++}_${(node.name || "layer").replace(/[^\wа-яА-ЯёЁ-]+/g, "_")}`;
        const left = node.left || 0;
        const top = node.top || 0;
        const w = node.canvas.width;
        const h = node.canvas.height;
        const folderStr = folderPath.join("/");
        const role = autoDetectRole(node.name || "", folderStr, left + w * 0.5, top + h * 0.5, width, height);
        const defs = defaultLayerParams(role, left, top, w, h);

        // Always enable animation-driven layers even if hidden in PSD (like Blink / Mouth visemes / Emotions!)
        const isAnimSpecial = [
          "blink_l", "blink_r", "mouth_mid", "mouth_wide", "mouth_round", "mouth_ee",
          "emo_laugh", "emo_rage", "emo_shock", "emo_smug",
        ].includes(role);

        // Create tiny 32x32 dataURL thumbnail for the Layer Tree UI
        const thumbC = document.createElement("canvas");
        thumbC.width = 32;
        thumbC.height = 32;
        const tctx = thumbC.getContext("2d");
        const sc = Math.min(30 / w, 30 / h);
        const dw = w * sc, dh = h * sc;
        tctx.drawImage(node.canvas, (32 - dw) * 0.5, (32 - dh) * 0.5, dw, dh);

        flatLayers.push({
          id,
          name: node.name || `Layer ${seq}`,
          folder: folderStr,
          canvas: node.canvas,
          thumb: thumbC.toDataURL("image/png"),
          left,
          top,
          width: w,
          height: h,
          opacity: node.opacity != null ? node.opacity : 1,
          visible: isAnimSpecial ? true : !isHidden,
          role,
          ...defs,
          // Live runtime pendulum state for this layer
          physAngle: 0,
          physVel: 0,
        });
      }
    }
  }

  walk(psd.children || [], [], false);

  // Estimate global headPivot (bottom center of head layers) & torsoPivot
  const headLayers = flatLayers.filter((l) => ROLE_MAP[l.role]?.group === "head" && l.visible);
  let headPivot = { x: width * 0.5, y: height * 0.48 };
  let faceCenter = { x: width * 0.5, y: height * 0.34 };
  if (headLayers.length > 0) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const l of headLayers) {
      if (l.role === "head") {
        minX = Math.min(minX, l.left);
        maxX = Math.max(maxX, l.left + l.width);
        minY = Math.min(minY, l.top);
        maxY = Math.max(maxY, l.top + l.height);
      }
    }
    if (maxX > minX) {
      headPivot = { x: (minX + maxX) * 0.5, y: minY + (maxY - minY) * 0.86 };
      faceCenter = { x: (minX + maxX) * 0.5, y: minY + (maxY - minY) * 0.50 };
    }
  }

  const project = {
    filename,
    width,
    height,
    headPivot,
    faceCenter,
    torsoPivot: { x: width * 0.5, y: height * 0.96 },
    meshStrength: 1.0,
    layers: flatLayers,
    // Custom Live2D-style hotkey expressions: [{ id, name, hotkey, mode: "toggle"|"hold", fx, showLayers:[], hideLayers:[] }]
    customExpressions: [],
    // Saved sparse WebGL Mesh-deformer keyforms: { head: {...}, torso: {...} }
    meshKeyforms: { head: {}, torso: {} },
  };

  if (savedConfig) {
    applyRigConfig(project, savedConfig);
  }

  return project;
}

function makeThumbDataUrl(drawable, w, h) {
  const thumbC = document.createElement("canvas");
  thumbC.width = 32;
  thumbC.height = 32;
  const tctx = thumbC.getContext("2d");
  const sc = Math.min(30 / Math.max(1, w), 30 / Math.max(1, h));
  const dw = w * sc, dh = h * sc;
  tctx.drawImage(drawable, (32 - dw) * 0.5, (32 - dh) * 0.5, dw, dh);
  return thumbC.toDataURL("image/png");
}

function loadImageAsync(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

/**
 * Append a custom PNG/WebP/JPG accessory layer onto a loaded PSD project.
 */
export function appendCustomAccessoryLayer(project, { id, name, img, url, role = "accessory", visible = true, opts = null }) {
  const maxDim = Math.min(project.width, project.height) * 0.42;
  const srcW = img.naturalWidth || img.width || 256;
  const srcH = img.naturalHeight || img.height || 256;
  const fitScale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = opts?.width ?? Math.max(16, Math.round(srcW * fitScale));
  const h = opts?.height ?? Math.max(16, Math.round(srcH * fitScale));

  const fc = project.faceCenter || { x: project.width * 0.5, y: project.height * 0.34 };
  const left = opts?.left ?? Math.round(fc.x - w * 0.5);
  const top = opts?.top ?? Math.round(fc.y - h * 0.5);

  const canvas = document.createElement("canvas");
  canvas.width = srcW;
  canvas.height = srcH;
  canvas.getContext("2d").drawImage(img, 0, 0);

  const defs = defaultLayerParams(role, left, top, w, h);
  const layer = {
    id,
    name: name || "Аксессуар PNG",
    folder: "Custom_PNG",
    isCustom: true,
    assetUrl: url,
    canvas,
    thumb: makeThumbDataUrl(canvas, srcW, srcH),
    left,
    top,
    width: w,
    height: h,
    scale: opts?.scale ?? 1.0,
    opacity: opts?.opacity ?? 1,
    visible,
    role,
    pivotX: opts?.pivotX ?? defs.pivotX,
    pivotY: opts?.pivotY ?? defs.pivotY,
    parallaxX: opts?.parallaxX ?? defs.parallaxX,
    parallaxY: opts?.parallaxY ?? defs.parallaxY,
    physicsAmp: opts?.physicsAmp ?? defs.physicsAmp,
    physicsStiff: opts?.physicsStiff ?? defs.physicsStiff,
    physicsDamp: opts?.physicsDamp ?? defs.physicsDamp,
    physAngle: 0,
    physVel: 0,
  };
  project.layers.push(layer);
  return layer;
}

export function removeCustomLayer(project, layerId) {
  if (!project) return false;
  const before = project.layers.length;
  project.layers = project.layers.filter((l) => l.id !== layerId);
  if (project.layers.length === before) return false;
  for (const expr of project.customExpressions || []) {
    expr.showLayers = (expr.showLayers || []).filter((id) => id !== layerId);
    expr.hideLayers = (expr.hideLayers || []).filter((id) => id !== layerId);
  }
  return true;
}

/**
 * Sync/hydrate custom PNG accessory layers from serialized config (used by OBS & .vtub.json import).
 */
export async function hydrateCustomLayers(project, customLayersMeta) {
  if (!project || !Array.isArray(customLayersMeta)) return;
  const desiredIds = new Set(customLayersMeta.map((c) => c.id));
  // Remove custom layers no longer present
  project.layers = project.layers.filter((l) => !l.isCustom || desiredIds.has(l.id));

  for (const meta of customLayersMeta) {
    const existing = project.layers.find((l) => l.id === meta.id);
    if (existing) {
      existing.name = meta.name ?? existing.name;
      existing.role = meta.role ?? existing.role;
      existing.visible = typeof meta.visible === "boolean" ? meta.visible : existing.visible;
      existing.left = typeof meta.left === "number" ? meta.left : existing.left;
      existing.top = typeof meta.top === "number" ? meta.top : existing.top;
      existing.width = typeof meta.width === "number" ? meta.width : existing.width;
      existing.height = typeof meta.height === "number" ? meta.height : existing.height;
      existing.scale = typeof meta.scale === "number" ? meta.scale : existing.scale;
      existing.opacity = typeof meta.opacity === "number" ? meta.opacity : existing.opacity;
      existing.pivotX = typeof meta.pivotX === "number" ? meta.pivotX : existing.pivotX;
      existing.pivotY = typeof meta.pivotY === "number" ? meta.pivotY : existing.pivotY;
      existing.parallaxX = typeof meta.parallaxX === "number" ? meta.parallaxX : existing.parallaxX;
      existing.parallaxY = typeof meta.parallaxY === "number" ? meta.parallaxY : existing.parallaxY;
      existing.physicsAmp = typeof meta.physicsAmp === "number" ? meta.physicsAmp : existing.physicsAmp;
      existing.physicsStiff = typeof meta.physicsStiff === "number" ? meta.physicsStiff : existing.physicsStiff;
      existing.physicsDamp = typeof meta.physicsDamp === "number" ? meta.physicsDamp : existing.physicsDamp;
      continue;
    }
    if (!meta.assetUrl) continue;
    try {
      const img = await loadImageAsync(meta.assetUrl);
      appendCustomAccessoryLayer(project, {
        id: meta.id,
        name: meta.name,
        img,
        url: meta.assetUrl,
        role: meta.role || "accessory",
        visible: meta.visible !== false,
        opts: meta,
      });
    } catch (err) {
      console.warn("Failed to hydrate custom accessory:", meta.assetUrl, err);
    }
  }
}

export function serializeRigConfig(project, extraKeyforms = null) {
  const customLayers = project.layers
    .filter((l) => l.isCustom && l.assetUrl)
    .map((l) => ({
      id: l.id,
      name: l.name,
      assetUrl: l.assetUrl,
      role: l.role,
      visible: l.visible,
      left: Math.round(l.left),
      top: Math.round(l.top),
      width: Math.round(l.width),
      height: Math.round(l.height),
      scale: l.scale ?? 1.0,
      opacity: l.opacity ?? 1,
      pivotX: Math.round(l.pivotX),
      pivotY: Math.round(l.pivotY),
      parallaxX: l.parallaxX,
      parallaxY: l.parallaxY,
      physicsAmp: l.physicsAmp,
      physicsStiff: l.physicsStiff,
      physicsDamp: l.physicsDamp,
    }));

  return {
    filename: project.filename,
    headPivot: project.headPivot,
    faceCenter: project.faceCenter,
    torsoPivot: project.torsoPivot,
    meshStrength: project.meshStrength,
    customExpressions: Array.isArray(project.customExpressions) ? project.customExpressions : [],
    meshKeyforms: extraKeyforms || project.meshKeyforms || { head: {}, torso: {} },
    customLayers,
    layers: project.layers.map((l) => ({
      id: l.id,
      name: l.name,
      role: l.role,
      visible: l.visible,
      left: Math.round(l.left),
      top: Math.round(l.top),
      width: Math.round(l.width),
      height: Math.round(l.height),
      scale: l.scale ?? 1.0,
      pivotX: Math.round(l.pivotX),
      pivotY: Math.round(l.pivotY),
      parallaxX: l.parallaxX,
      parallaxY: l.parallaxY,
      physicsAmp: l.physicsAmp,
      physicsStiff: l.physicsStiff,
      physicsDamp: l.physicsDamp,
    })),
  };
}

export function applyRigConfig(project, cfg) {
  if (!cfg) return;
  if (cfg.headPivot) project.headPivot = { ...cfg.headPivot };
  if (cfg.faceCenter) project.faceCenter = { ...cfg.faceCenter };
  if (cfg.torsoPivot) project.torsoPivot = { ...cfg.torsoPivot };
  if (typeof cfg.meshStrength === "number") project.meshStrength = cfg.meshStrength;
  if (Array.isArray(cfg.customExpressions)) {
    project.customExpressions = cfg.customExpressions.map((e) => ({
      id: String(e.id || `expr_${Math.random().toString(36).slice(2, 8)}`),
      name: String(e.name || "Эмоция"),
      hotkey: String(e.hotkey || "").toLowerCase(),
      mode: e.mode === "hold" ? "hold" : "toggle",
      fx: e.fx || "",
      showLayers: Array.isArray(e.showLayers) ? [...e.showLayers] : [],
      hideLayers: Array.isArray(e.hideLayers) ? [...e.hideLayers] : [],
    }));
  }
  if (cfg.meshKeyforms && typeof cfg.meshKeyforms === "object") {
    project.meshKeyforms = {
      head: cfg.meshKeyforms.head || {},
      torso: cfg.meshKeyforms.torso || {},
    };
  }

  if (Array.isArray(cfg.layers)) {
    const byId = new Map(cfg.layers.map((c) => [c.id, c]));
    for (const l of project.layers) {
      const saved = byId.get(l.id);
      if (!saved) continue;
      if (saved.role) l.role = saved.role;
      if (typeof saved.visible === "boolean") l.visible = saved.visible;
      if (l.isCustom && typeof saved.left === "number") l.left = saved.left;
      if (l.isCustom && typeof saved.top === "number") l.top = saved.top;
      if (l.isCustom && typeof saved.scale === "number") l.scale = saved.scale;
      if (typeof saved.pivotX === "number") l.pivotX = saved.pivotX;
      if (typeof saved.pivotY === "number") l.pivotY = saved.pivotY;
      if (typeof saved.parallaxX === "number") l.parallaxX = saved.parallaxX;
      if (typeof saved.parallaxY === "number") l.parallaxY = saved.parallaxY;
      if (typeof saved.physicsAmp === "number") l.physicsAmp = saved.physicsAmp;
      if (typeof saved.physicsStiff === "number") l.physicsStiff = saved.physicsStiff;
      if (typeof saved.physicsDamp === "number") l.physicsDamp = saved.physicsDamp;
    }
  }
}

/**
 * Step independent pendulum spring physics for every physics-enabled layer in the PSD project.
 */
export function stepPsdLayerPhysics(project, dt, accelX, accelRoll, headRoll) {
  for (const l of project.layers) {
    if (l.physicsAmp <= 0.01) {
      l.physAngle = 0;
      l.physVel = 0;
      continue;
    }
    const rest = -headRoll * 0.72 * l.physicsAmp;
    const torque = (rest - l.physAngle) * l.physicsStiff
      - accelX * 0.015 * l.physicsAmp
      - accelRoll * 0.32 * l.physicsAmp;
    l.physVel += torque * dt;
    l.physVel *= Math.exp(-l.physicsDamp * dt);
    l.physAngle = clamp(l.physAngle + l.physVel * dt, -0.58, 0.58);
  }
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Compose PSD layers belonging to a target group ("torso" | "head" | "fg") onto a 2D canvas
 * with full Live2D tracking (eyes, blinking, brows, multi-viseme or elastic mouth, pendulum hair/earring, emotions!).
 */
export function composePsdGroup(ctx, project, group, state) {
  ctx.clearRect(0, 0, project.width, project.height);

  const hasDedicatedBlinkL = project.layers.some((l) => l.visible && l.role === "blink_l");
  const hasDedicatedBlinkR = project.layers.some((l) => l.visible && l.role === "blink_r");
  const hasMouthWide = project.layers.some((l) => l.visible && l.role === "mouth_wide");
  const hasMouthRound = project.layers.some((l) => l.visible && l.role === "mouth_round");
  const hasMouthEe = project.layers.some((l) => l.visible && l.role === "mouth_ee");
  const hasMouthClosed = project.layers.some((l) => l.visible && l.role === "mouth_closed");

  const fullEmoWeight = Math.max(
    state.emoBlend.laugh,
    state.emoBlend.rage,
    state.emoBlend.shock,
    state.emoBlend.smug
  );

  const open = state.mouthOpen;
  const allowMouth = 1 - state.emoBlend.shock * 0.9 - state.emoBlend.rage * 0.85 - state.emoBlend.laugh * 0.8;

  // Compute viseme weights (adapts cleanly whether PSD has 1 mouth layer or 5 mouth layers!)
  const wRound = hasMouthRound ? smoothstep(0.32, 0.58, state.mouthPucker) * (1 - smoothstep(0.68, 0.88, open)) : 0;
  const wOpenAny = smoothstep(0.05, 0.16, open) * (1 - wRound);
  const wWide = hasMouthWide ? smoothstep(0.50, 0.66, open) * (1 - wRound) : 0;
  const wEe = hasMouthEe ? smoothstep(0.35, 0.62, state.mouthForm) * wOpenAny * (1 - wWide * 0.85) : 0;
  const wMid = wOpenAny * (1 - wWide) * (1 - wEe);

  // Build active custom expression visibility overrides (like VTube Studio Expressions!)
  const forcedShow = new Set();
  const forcedHide = new Set();
  const activeCustomIds = Array.isArray(state.activeCustomExprs) ? state.activeCustomExprs : [];
  if (activeCustomIds.length > 0 && Array.isArray(project.customExpressions)) {
    for (const eid of activeCustomIds) {
      const expr = project.customExpressions.find((e) => e.id === eid);
      if (!expr) continue;
      for (const lid of expr.hideLayers || []) {
        forcedHide.add(lid);
        forcedShow.delete(lid);
      }
      for (const lid of expr.showLayers || []) {
        forcedShow.add(lid);
        forcedHide.delete(lid);
      }
    }
  }

  for (const l of project.layers) {
    const isForcedShown = forcedShow.has(l.id);
    const isForcedHidden = forcedHide.has(l.id);
    if (isForcedHidden) continue;
    if (!l.visible && !isForcedShown) continue;
    const roleMeta = ROLE_MAP[l.role] || { group: "head" };
    if (roleMeta.group !== group) continue;

    let alpha = l.opacity;
    let dx = state.yaw * l.parallaxX * 22;
    let dy = state.pitch * l.parallaxY * 16;
    let rot = l.physAngle;
    let sx = 1.0;
    let sy = 1.0;

    // When a custom expression explicitly turns a layer ON, display it directly at full opacity
    // (unless it's a live blink/iris/brow/mouth driver that should still animate!)
    const isExprRole = ["emo_laugh", "emo_rage", "emo_shock", "emo_smug", "accessory", "prop_fg"].includes(l.role);
    if (isForcedShown && isExprRole) {
      const lScale = l.isCustom ? (l.scale ?? 1.0) : 1.0;
      const dw = l.width * lScale;
      const dh = l.height * lScale;
      const cx = l.left + l.width * 0.5;
      const cy = l.top + l.height * 0.5;
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(l.pivotX + dx, l.pivotY + dy);
      if (Math.abs(rot) > 0.0005) ctx.rotate(rot);
      ctx.translate(-l.pivotX, -l.pivotY);
      ctx.drawImage(l.canvas, cx - dw * 0.5, cy - dh * 0.5, dw, dh);
      ctx.restore();
      continue;
    }

    switch (l.role) {
      case "iris_l":
      case "iris_r": {
        const gazeScale = Math.max(project.width, project.height) / 1152;
        dx += clamp(state.gazeX * 8.5 * gazeScale, -12 * gazeScale, 12 * gazeScale);
        dy += clamp(state.gazeY * 4.8 * gazeScale, -7 * gazeScale, 7 * gazeScale);
        const eyeOpen = l.role === "iris_l" ? state.eyeOpenL : state.eyeOpenR;
        if (eyeOpen < 0.22) alpha *= clamp(eyeOpen / 0.22, 0, 1);
        break;
      }
      case "eye_l":
      case "eye_r": {
        const eyeOpen = l.role === "eye_l" ? state.eyeOpenL : state.eyeOpenR;
        const hasBlink = l.role === "eye_l" ? hasDedicatedBlinkL : hasDedicatedBlinkR;
        // Smooth Live2D vertical squash on eye layer when blinking!
        sy = clamp(eyeOpen, 0.08, 1.12);
        if (hasBlink && eyeOpen < 0.35) alpha *= clamp(eyeOpen / 0.35, 0, 1);
        alpha *= (1 - fullEmoWeight);
        break;
      }
      case "blink_l":
      case "blink_r": {
        const eyeOpen = l.role === "blink_l" ? state.eyeOpenL : state.eyeOpenR;
        const closed = clamp((0.42 - eyeOpen) / 0.35, 0, 1);
        alpha *= closed * (1 - fullEmoWeight);
        break;
      }
      case "brow_l": {
        dy += -state.browL * 13 * (project.height / 1152);
        rot += state.browTiltL;
        alpha *= (1 - fullEmoWeight);
        break;
      }
      case "brow_r": {
        dy += -state.browR * 13 * (project.height / 1152);
        rot += state.browTiltR;
        alpha *= (1 - fullEmoWeight);
        break;
      }
      case "mouth_closed": {
        alpha *= clamp(1 - wOpenAny - wRound, 0, 1) * allowMouth;
        break;
      }
      case "mouth_mid": {
        if (!hasMouthWide && !hasMouthClosed) {
          // Single-mouth PSD: keep visible and elastically squash/stretch with mouthOpen!
          sy = 0.25 + open * 1.15;
          sx = 1.0 + state.mouthForm * 0.14 - state.mouthPucker * 0.25;
          alpha *= allowMouth;
        } else {
          alpha *= wMid * allowMouth;
          sy = 0.92 + open * 0.16;
        }
        break;
      }
      case "mouth_wide": {
        alpha *= wWide * allowMouth;
        break;
      }
      case "mouth_round": {
        alpha *= wRound * allowMouth;
        break;
      }
      case "mouth_ee": {
        alpha *= wEe * allowMouth;
        break;
      }
      case "emo_laugh":
        alpha *= state.emoBlend.laugh;
        break;
      case "emo_rage":
        alpha *= state.emoBlend.rage;
        break;
      case "emo_shock":
        alpha *= state.emoBlend.shock;
        break;
      case "emo_smug":
        alpha *= state.emoBlend.smug;
        break;
      case "accessory": {
        // Respect toggle button if named glasses!
        if (/glass|очки/i.test(l.name) && state.glassesSlide !== undefined) {
          if (state.glassesSlide < 0.02) { alpha = 0; break; }
          dy += (1 - state.glassesSlide) * -220;
          alpha *= clamp(state.glassesSlide * 1.35, 0, 1);
        }
        break;
      }
      case "prop_fg": {
        if (/gamepad|геймпад/i.test(l.name) && state.gamepadSlide !== undefined) {
          if (state.gamepadSlide < 0.02) { alpha = 0; break; }
          dy += (1 - state.gamepadSlide) * 320;
        }
        break;
      }
    }

    if (alpha <= 0.015) continue;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.translate(l.pivotX + dx, l.pivotY + dy);
    if (Math.abs(rot) > 0.0005) ctx.rotate(rot);
    if (Math.abs(sx - 1) > 0.002 || Math.abs(sy - 1) > 0.002) ctx.scale(sx, sy);
    ctx.translate(-l.pivotX, -l.pivotY);
    if (l.isCustom) {
      const lScale = l.scale ?? 1.0;
      const dw = l.width * lScale;
      const dh = l.height * lScale;
      const cx = l.left + l.width * 0.5;
      const cy = l.top + l.height * 0.5;
      ctx.drawImage(l.canvas, cx - dw * 0.5, cy - dh * 0.5, dw, dh);
    } else {
      ctx.drawImage(l.canvas, l.left, l.top);
    }
    ctx.restore();
  }
}

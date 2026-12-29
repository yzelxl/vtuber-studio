/**
 * Universal zero-dependency WebGL 2.5D Mesh-Warp renderer (Live2D / Inochi2D-style triangle deformer).
 * Works on ANY canvas resolution (builtin 864x1152 OR any imported PSD width x height!).
 * Features:
 *  - Procedural 3D spherical head turn, elastic jaw/mouth morph, cheek smile lift, torso breathing
 *  - Live2D Cubism style Keyform Vertex Sculpting (Base, AngleX-/+, AngleY-/+, MouthOpen)
 *  - Interactive soft brush drag, X-axis symmetry mirror, Undo snapshots, sparse JSON export/import
 *  - Real-time deformed triangle Mesh Wireframe + interactive vertex/brush overlay
 */

export const KEYFORM_KEYS = [
  "base",
  "angleX_neg",
  "angleX_pos",
  "angleY_neg",
  "angleY_pos",
  "mouthOpen",
  "smile",
  "blink",
];

export const KEYFORM_META = {
  base: { label: "База", previewYaw: 0, previewPitch: 0, previewMouth: 0, previewSmile: 0, previewEyeOpen: 1 },
  angleX_neg: { label: "AngleX −", previewYaw: -1, previewPitch: 0, previewMouth: 0, previewSmile: 0, previewEyeOpen: 1 },
  angleX_pos: { label: "AngleX +", previewYaw: 1, previewPitch: 0, previewMouth: 0, previewSmile: 0, previewEyeOpen: 1 },
  angleY_neg: { label: "AngleY −", previewYaw: 0, previewPitch: -1, previewMouth: 0, previewSmile: 0, previewEyeOpen: 1 },
  angleY_pos: { label: "AngleY +", previewYaw: 0, previewPitch: 1, previewMouth: 0, previewSmile: 0, previewEyeOpen: 1 },
  mouthOpen: { label: "Рот открыт", previewYaw: 0, previewPitch: 0, previewMouth: 0.92, previewSmile: 0, previewEyeOpen: 1 },
  smile: { label: "Улыбка", previewYaw: 0, previewPitch: 0, previewMouth: 0.12, previewSmile: 1.0, previewEyeOpen: 1 },
  blink: { label: "Моргание", previewYaw: 0, previewPitch: 0, previewMouth: 0, previewSmile: 0, previewEyeOpen: 0 },
};

const VERT_SRC = `
attribute vec2 a_pos;
attribute vec2 a_uv;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
uniform sampler2D u_tex;
varying vec2 v_uv;
void main() {
  gl_FragColor = texture2D(u_tex, v_uv);
}
`;

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(sh) || "Shader compile error");
  }
  return sh;
}

export class MeshWarper {
  constructor(width = 864, height = 1152, cols = 24, rows = 24) {
    this.width = width;
    this.height = height;
    this.cols = cols;
    this.rows = rows;
    this.vxCount = (cols + 1) * (rows + 1);
    this.canvas = document.createElement("canvas");
    this.canvas.width = width;
    this.canvas.height = height;

    // Live2D-style sculpted vertex offsets per keyform (dx, dy in model pixels)
    this.keyforms = {};
    for (const k of KEYFORM_KEYS) {
      this.keyforms[k] = new Float32Array(this.vxCount * 2);
    }

    const gl = this.canvas.getContext("webgl", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });

    this.gl = gl;
    this.supported = Boolean(gl);
    if (!gl) return;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);
    this.prog = prog;

    this.baseUV = new Float32Array(this.vxCount * 2);
    this.positions = new Float32Array(this.vxCount * 2);
    this.pixelVerts = new Float32Array(this.vxCount * 2);

    let k = 0;
    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        this.baseUV[k++] = u;
        this.baseUV[k++] = v;
      }
    }

    const indices = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i0 = r * (cols + 1) + c;
        const i1 = i0 + 1;
        const i2 = i0 + (cols + 1);
        const i3 = i2 + 1;
        indices.push(i0, i1, i2, i1, i3, i2);
      }
    }
    this.indexCount = indices.length;

    this.posBuf = gl.createBuffer();
    this.uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.baseUV, gl.STATIC_DRAW);

    this.idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

    this.locPos = gl.getAttribLocation(prog, "a_pos");
    this.locUv = gl.getAttribLocation(prog, "a_uv");

    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.enableVertexAttribArray(this.locUv);
    gl.vertexAttribPointer(this.locUv, 2, gl.FLOAT, false, 0, 0);

    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.viewport(0, 0, width, height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  }

  resize(width, height) {
    if (this.width === width && this.height === height) return;
    const sx = width / this.width;
    const sy = height / this.height;
    // Scale any sculpted vertex offsets proportionally when switching canvas sizes
    for (const k of KEYFORM_KEYS) {
      const arr = this.keyforms[k];
      for (let i = 0; i < arr.length; i += 2) {
        arr[i] *= sx;
        arr[i + 1] *= sy;
      }
    }
    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;
    if (this.gl) this.gl.viewport(0, 0, width, height);
  }

  /**
   * Snapshot / restore a single keyform for Undo stack.
   */
  getSnapshot(keyformName) {
    const arr = this.keyforms[keyformName];
    return arr ? new Float32Array(arr) : null;
  }

  restoreSnapshot(keyformName, snapshot) {
    const arr = this.keyforms[keyformName];
    if (!arr || !snapshot || snapshot.length !== arr.length) return;
    arr.set(snapshot);
  }

  resetKeyform(keyformName) {
    const arr = this.keyforms[keyformName];
    if (arr) arr.fill(0);
  }

  resetAllKeyforms() {
    for (const k of KEYFORM_KEYS) {
      this.keyforms[k].fill(0);
    }
  }

  /**
   * Mirror sculpted vertex deltas from left half (c < cols/2) to right half symmetrically.
   */
  mirrorKeyformLR(keyformName) {
    const arr = this.keyforms[keyformName];
    if (!arr) return;
    const cols = this.cols;
    const rows = this.rows;
    const half = Math.floor(cols / 2);
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c < half; c++) {
        const iL = (r * (cols + 1) + c) * 2;
        const iR = (r * (cols + 1) + (cols - c)) * 2;
        arr[iR] = -arr[iL];
        arr[iR + 1] = arr[iL + 1];
      }
    }
  }

  hasAnyEdits(keyformName = null) {
    const keys = keyformName ? [keyformName] : KEYFORM_KEYS;
    for (const k of keys) {
      const arr = this.keyforms[k];
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        if (Math.abs(arr[i]) > 0.05) return true;
      }
    }
    return false;
  }

  countEditedVerts(keyformName) {
    const arr = this.keyforms[keyformName];
    if (!arr) return 0;
    let count = 0;
    for (let i = 0; i < arr.length; i += 2) {
      if (Math.hypot(arr[i], arr[i + 1]) > 0.15) count++;
    }
    return count;
  }

  /**
   * Apply a soft cosine-falloff brush drag onto a keyform using current deformed vertex positions.
   */
  applyBrushDelta(keyformName, modelX, modelY, dx, dy, radius, symmetryX = false, centerX = null) {
    const arr = this.keyforms[keyformName];
    if (!arr || radius <= 0) return false;
    const pv = this.pixelVerts;
    const cx = centerX != null ? centerX : this.width * 0.5;
    const mirX = cx * 2 - modelX;
    let touched = false;

    const r2Limit = radius * radius;
    for (let i = 0; i < this.vxCount; i++) {
      const pi = i * 2;
      const vx = pv[pi];
      const vy = pv[pi + 1];

      const d2 = (vx - modelX) * (vx - modelX) + (vy - modelY) * (vy - modelY);
      if (d2 <= r2Limit) {
        const t = Math.sqrt(d2) / radius;
        const w = 0.5 * (1 + Math.cos(Math.PI * t));
        arr[pi] += dx * w;
        arr[pi + 1] += dy * w;
        touched = true;
      }

      if (symmetryX) {
        const md2 = (vx - mirX) * (vx - mirX) + (vy - modelY) * (vy - modelY);
        if (md2 <= r2Limit && Math.abs(modelX - mirX) > radius * 0.25) {
          const mt = Math.sqrt(md2) / radius;
          const mw = 0.5 * (1 + Math.cos(Math.PI * mt));
          arr[pi] -= dx * mw;
          arr[pi + 1] += dy * mw;
          touched = true;
        }
      }
    }
    return touched;
  }

  /**
   * Export only non-zero deltas as compact sparse JSON for .vtub.json & OBS sync.
   * Stored normalized to canvas width/height so it survives resolution scaling cleanly.
   */
  exportKeyforms() {
    const out = {};
    for (const k of KEYFORM_KEYS) {
      const arr = this.keyforms[k];
      const sparse = [];
      for (let i = 0; i < this.vxCount; i++) {
        const dx = arr[i * 2];
        const dy = arr[i * 2 + 1];
        if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
          sparse.push([
            i,
            Math.round((dx / this.width) * 100000) / 100000,
            Math.round((dy / this.height) * 100000) / 100000,
          ]);
        }
      }
      if (sparse.length > 0) out[k] = sparse;
    }
    return out;
  }

  importKeyforms(data) {
    this.resetAllKeyforms();
    if (!data || typeof data !== "object") return;
    for (const k of KEYFORM_KEYS) {
      const sparse = data[k];
      const arr = this.keyforms[k];
      if (!Array.isArray(sparse) || !arr) continue;
      for (const entry of sparse) {
        if (!Array.isArray(entry) || entry.length < 3) continue;
        const idx = entry[0] | 0;
        if (idx < 0 || idx >= this.vxCount) continue;
        arr[idx * 2] = Number(entry[1]) * this.width;
        arr[idx * 2 + 1] = Number(entry[2]) * this.height;
      }
    }
  }

  /**
   * Warp ANY head canvas (builtin or imported PSD) with 3D spherical head turn,
   * elastic jaw/mouth mesh-morph, cheek smile lift, AND user-sculpted Live2D keyforms!
   */
  warpHead(sourceCanvas, {
    yaw = 0,
    pitch = 0,
    jawMorph = 0,
    mouthForm = 0,
    mouthPucker = 0,
    smile = 0,
    eyeClosed = 0,
    faceCenter = null,
    strength = 1.0,
  }) {
    if (!this.supported) return sourceCanvas;
    const w = this.width;
    const h = this.height;
    const cols = this.cols;
    const rows = this.rows;
    const scale = h / 1152.0;

    const cx = faceCenter ? faceCenter.x : w * 0.5;
    const cy = faceCenter ? faceCenter.y : h * 0.334;
    const rx = w * 0.215;
    const ry = h * 0.195;
    const jawY = cy + ry * 0.25;
    const chinEndY = cy + ry * 1.04;

    const wBase = 1.0;
    const wXn = Math.max(0, -yaw);
    const wXp = Math.max(0, yaw);
    const wYn = Math.max(0, -pitch);
    const wYp = Math.max(0, pitch);
    const wMouth = Math.max(0, Math.min(1, jawMorph));
    const wSmile = Math.max(0, Math.min(1, Math.max(mouthForm, smile)));
    const wBlink = Math.max(0, Math.min(1, eyeClosed));

    const kBase = this.keyforms.base;
    const kXn = this.keyforms.angleX_neg;
    const kXp = this.keyforms.angleX_pos;
    const kYn = this.keyforms.angleY_neg;
    const kYp = this.keyforms.angleY_pos;
    const kMo = this.keyforms.mouthOpen;
    const kSm = this.keyforms.smile;
    const kBl = this.keyforms.blink;

    let p = 0;
    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      const y0 = v * h;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const x0 = u * w;

        const nx = (x0 - cx) / rx;
        const ny = (y0 - cy) / ry;
        const r2 = nx * nx + ny * ny;

        const dome = Math.exp(-r2 * 0.92);
        const edgeSide = Math.max(-1.4, Math.min(1.4, nx));

        // 1. Procedural 3D Head Yaw & Pitch perspective warp
        let dx = yaw * (24.0 * dome - 6.0 * (1.0 - dome)) * scale * strength;
        dx -= Math.abs(yaw) * edgeSide * 11.0 * Math.exp(-ny * ny * 0.6) * scale * strength;
        dx += yaw * edgeSide * edgeSide * 5.5 * (yaw > 0 ? -1 : 1) * Math.exp(-ny * ny * 0.7) * scale * strength;

        let dy = pitch * (20.0 * dome - 4.0 * (1.0 - dome)) * scale * strength;
        dy += yaw * edgeSide * pitch * 4.0 * scale * strength;

        // 2. Smooth Live2D Artmesh Morph on Mouth & Lower Jaw
        if (y0 > jawY) {
          const jx = (x0 - cx) / (rx * 0.62);
          const horizFalloff = Math.exp(-jx * jx * 1.18);
          const vertRamp = Math.min(1.0, Math.max(0.0, (y0 - jawY) / (42.0 * scale)));
          const vertTail = y0 > chinEndY ? Math.exp(-(((y0 - chinEndY) / (80.0 * scale)) ** 2)) : 1.0;
          const jawWeight = horizFalloff * vertRamp * vertTail;

          dy += jawMorph * 9.0 * scale * jawWeight * strength;
          const widthFactor = (mouthForm * 0.065 - mouthPucker * 0.08) * strength;
          dx += (x0 - cx) * widthFactor * jawWeight;

          if (Math.abs(mouthForm) > 0.05 && y0 > jawY && y0 < jawY + 42 * scale) {
            const cDist = rx * 0.24;
            const cRad = 24 * scale;
            const cVert = 16 * scale;
            const clx = (x0 - (cx - cDist)) / cRad, cly = (y0 - (jawY + 12 * scale)) / cVert;
            const crx = (x0 - (cx + cDist)) / cRad, cry = (y0 - (jawY + 12 * scale)) / cVert;
            const cornerL = Math.exp(-(clx * clx + cly * cly));
            const cornerR = Math.exp(-(crx * crx + cry * cry));
            dy -= mouthForm * 4.5 * scale * (cornerL + cornerR) * strength;
          }
        }

        // 3. Soft Cheek Lift when smiling
        if (smile > 0.02) {
          const cOff = rx * 0.41;
          const cR = 52 * scale;
          const lcx = (x0 - (cx - cOff)) / cR, lcy = (y0 - (cy + 7 * scale)) / cR;
          const rcx = (x0 - (cx + cOff)) / cR, rcy = (y0 - (cy + 7 * scale)) / cR;
          const cheekW = Math.exp(-(lcx * lcx + lcy * lcy)) + Math.exp(-(rcx * rcx + rcy * rcy));
          dy -= smile * 6.5 * scale * cheekW * strength;
          dx += (x0 < cx ? -1 : 1) * smile * 3.5 * scale * cheekW * strength;
        }

        // 4. User-sculpted Live2D Keyform Vertex Deltas
        dx += kBase[p] * wBase + kXn[p] * wXn + kXp[p] * wXp + kYn[p] * wYn + kYp[p] * wYp + kMo[p] * wMouth + kSm[p] * wSmile + kBl[p] * wBlink;
        dy += kBase[p + 1] * wBase + kXn[p + 1] * wXn + kXp[p + 1] * wXp + kYn[p + 1] * wYn + kYp[p + 1] * wYp + kMo[p + 1] * wMouth + kSm[p + 1] * wSmile + kBl[p + 1] * wBlink;

        const x = x0 + dx;
        const y = y0 + dy;

        this.pixelVerts[p] = x;
        this.pixelVerts[p + 1] = y;
        this.positions[p] = (x / w) * 2.0 - 1.0;
        this.positions[p + 1] = 1.0 - (y / h) * 2.0;
        p += 2;
      }
    }

    return this._draw(sourceCanvas);
  }

  /**
   * Warp ANY torso canvas (jacket + neck + shoulders) with 3D shoulder turn, breathing & user keyforms.
   */
  warpTorso(sourceImg, { bodyYaw = 0, bodyPitch = 0, breath = 0, bounce = 0, mouthOpen = 0, smile = 0, eyeClosed = 0, strength = 1.0 }) {
    if (!this.supported) return sourceImg;
    const w = this.width;
    const h = this.height;
    const cols = this.cols;
    const rows = this.rows;
    const scale = h / 1152.0;
    const cx = w * 0.5;

    const wXn = Math.max(0, -bodyYaw);
    const wXp = Math.max(0, bodyYaw);
    const wYn = Math.max(0, -bodyPitch);
    const wYp = Math.max(0, bodyPitch);
    const wMouth = Math.max(0, Math.min(1, mouthOpen));
    const wSmile = Math.max(0, Math.min(1, smile));
    const wBlink = Math.max(0, Math.min(1, eyeClosed));

    const kBase = this.keyforms.base;
    const kXn = this.keyforms.angleX_neg;
    const kXp = this.keyforms.angleX_pos;
    const kYn = this.keyforms.angleY_neg;
    const kYp = this.keyforms.angleY_pos;
    const kMo = this.keyforms.mouthOpen;
    const kSm = this.keyforms.smile;
    const kBl = this.keyforms.blink;

    let p = 0;
    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      const y0 = v * h;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const x0 = u * w;

        const upperW = Math.min(1.0, Math.max(0.0, (h - y0) / (h * 0.60)));
        const nx = (x0 - cx) / (w * 0.42);

        let dx = (bodyYaw * 14.0 * upperW - Math.abs(bodyYaw) * nx * 16.0 * upperW) * scale * strength;
        const cb = (y0 - h * 0.64) / (h * 0.19);
        const chestBand = Math.exp(-(cb * cb));
        dx += nx * breath * 6.0 * scale * chestBand;

        let dy = (bodyPitch * 7.0 * upperW - breath * 5.5 * upperW - bounce * 0.45 * upperW) * scale;
        dy += bodyYaw * nx * 7.5 * scale * upperW * strength;

        // User-sculpted torso keyform deltas
        dx += kBase[p] + kXn[p] * wXn + kXp[p] * wXp + kYn[p] * wYn + kYp[p] * wYp + kMo[p] * wMouth + kSm[p] * wSmile + kBl[p] * wBlink;
        dy += kBase[p + 1] + kXn[p + 1] * wXn + kXp[p + 1] * wXp + kYn[p + 1] * wYn + kYp[p + 1] * wYp + kMo[p + 1] * wMouth + kSm[p + 1] * wSmile + kBl[p + 1] * wBlink;

        const x = x0 + dx;
        const y = y0 + dy;

        this.pixelVerts[p] = x;
        this.pixelVerts[p + 1] = y;
        this.positions[p] = (x / w) * 2.0 - 1.0;
        this.positions[p + 1] = 1.0 - (y / h) * 2.0;
        p += 2;
      }
    }

    return this._draw(sourceImg);
  }

  /**
   * Draw Live2D Cubism / Inochi2D style deformed triangle mesh wireframe onto a 2D overlay context.
   */
  drawWireframe(ctx, color = "rgba(47, 214, 232, 0.34)") {
    if (!this.supported) return;
    const cols = this.cols;
    const rows = this.rows;
    const pv = this.pixelVerts;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, this.width / 864);
    ctx.beginPath();
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const i = (r * (cols + 1) + c) * 2;
        const x = pv[i], y = pv[i + 1];
        if (c < cols) {
          const iR = i + 2;
          ctx.moveTo(x, y);
          ctx.lineTo(pv[iR], pv[iR + 1]);
        }
        if (r < rows) {
          const iD = ((r + 1) * (cols + 1) + c) * 2;
          ctx.moveTo(x, y);
          ctx.lineTo(pv[iD], pv[iD + 1]);
        }
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Draw interactive sculpting dots + highlighted brush influence + cursor ring.
   */
  drawSculptOverlay(ctx, keyformName, { hover = null, radius = 90, symmetryX = false, centerX = null } = {}) {
    if (!this.supported) return;
    const pv = this.pixelVerts;
    const arr = this.keyforms[keyformName];
    const s = Math.max(0.8, this.height / 1152);
    const r2Limit = radius * radius;
    const cx = centerX != null ? centerX : this.width * 0.5;

    ctx.save();

    // Symmetry guideline when X-mirror sculpting is active
    if (symmetryX) {
      ctx.strokeStyle = "rgba(255, 196, 61, 0.45)";
      ctx.lineWidth = 1.5 * s;
      ctx.setLineDash([6 * s, 6 * s]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, this.height);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draw vertex control dots (amber = edited in this keyform, cyan = hovered inside brush)
    for (let i = 0; i < this.vxCount; i++) {
      const pi = i * 2;
      const vx = pv[pi];
      const vy = pv[pi + 1];
      const edited = arr ? Math.hypot(arr[pi], arr[pi + 1]) > 0.2 : false;
      const inBrush = hover ? ((vx - hover.x) ** 2 + (vy - hover.y) ** 2) <= r2Limit : false;
      const inMirrorBrush = (hover && symmetryX)
        ? ((vx - (cx * 2 - hover.x)) ** 2 + (vy - hover.y) ** 2) <= r2Limit
        : false;

      if (!edited && !inBrush && !inMirrorBrush) {
        // Tiny subtle vertex node
        ctx.fillStyle = "rgba(47, 214, 232, 0.28)";
        ctx.fillRect(vx - 1.5 * s, vy - 1.5 * s, 3 * s, 3 * s);
        continue;
      }

      ctx.beginPath();
      const dotR = (inBrush || inMirrorBrush) ? 4.4 * s : 3.4 * s;
      ctx.arc(vx, vy, dotR, 0, Math.PI * 2);
      if (inBrush || inMirrorBrush) {
        ctx.fillStyle = "#ff7b29";
      } else {
        ctx.fillStyle = "#facc15";
      }
      ctx.fill();
      ctx.lineWidth = 1.1 * s;
      ctx.strokeStyle = "#0b0f17";
      ctx.stroke();
    }

    // Draw soft brush radius ring
    if (hover) {
      ctx.strokeStyle = "rgba(255, 123, 41, 0.85)";
      ctx.fillStyle = "rgba(255, 123, 41, 0.08)";
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.arc(hover.x, hover.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (symmetryX) {
        const mirX = cx * 2 - hover.x;
        ctx.strokeStyle = "rgba(255, 196, 61, 0.55)";
        ctx.setLineDash([5 * s, 5 * s]);
        ctx.beginPath();
        ctx.arc(mirX, hover.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    ctx.restore();
  }

  _draw(source) {
    const gl = this.gl;
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.positions, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.locPos);
    gl.vertexAttribPointer(this.locPos, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);

    return this.canvas;
  }
}

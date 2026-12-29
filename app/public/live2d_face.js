/**
 * Parametric Live2D-style facial renderer (infinite smooth interpolation at 60 FPS):
 *  1. Parametric Mouth (MouthOpen x MouthForm x MouthPucker):
 *     Smoothly deforms upper lip, lower lip, dark cavity, upper/lower teeth, tongue,
 *     lip highlight & chin shadow in the exact sampled comic-ink palette of the character,
 *     tucked cleanly UNDER mustache_overlay.png!
 *  2. Smooth Live2D Eyelids (EyeOpenL/R 0..1.15 x EyeSquint 0..1):
 *     Upper eyelid smoothly slides down with skin fill, crease & dynamic curved lash line;
 *     lower eyelid smoothly rises on smile/squint for genuine happy eyes!
 */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Draw smooth Live2D upper & lower eyelids directly over an eye socket
 * (preserving moving irises underneath while supporting half-lids, smile squint, and full blink).
 */
export function drawLive2DEyelid(ctx, rigMeta, side, openVal, squintVal) {
  const eye = rigMeta.eyes[side];
  const pal = rigMeta.palette || {};
  const poly = eye.socket_poly;

  // Compute eye socket bounding box
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [px, py] of poly) {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const cx = (minX + maxX) * 0.5;
  const w = maxX - minX;
  const h = maxY - minY;

  const closed = clamp(1.0 - openVal, 0, 1); // 0 = open, 1 = fully closed
  const squint = clamp(squintVal, 0, 1);     // 0 = relaxed, 1 = happy lower-lid rise

  if (closed < 0.02 && squint < 0.04) return;

  // Slightly expanded clip region so upper lid cleanly covers the upper lash line when closing
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < poly.length; i++) {
    const px = poly[i][0] + (poly[i][0] < cx ? -4 : 4);
    const py = poly[i][1] + (poly[i][1] < (minY + maxY) * 0.5 ? -5 : 4);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.clip();

  // --- 1. Lower eyelid rising on smile / squint ---
  if (squint > 0.03) {
    const rise = squint * h * 0.52;
    const lowY = maxY + 3 - rise;
    const archPeak = lowY - squint * 6.5; // happy upward curve!

    ctx.beginPath();
    ctx.moveTo(minX - 6, maxY + 12);
    ctx.lineTo(minX - 6, lowY + 2);
    ctx.quadraticCurveTo(cx, archPeak, maxX + 6, lowY + 2);
    ctx.lineTo(maxX + 6, maxY + 12);
    ctx.closePath();

    ctx.fillStyle = pal.eyelidLower || "#d99b7f";
    ctx.fill();

    // Subtle soft lower-lid line
    ctx.beginPath();
    ctx.moveTo(minX - 2, lowY + 2);
    ctx.quadraticCurveTo(cx, archPeak, maxX + 2, lowY + 2);
    ctx.strokeStyle = pal.eyelidCrease || "#855a49";
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // --- 2. Upper eyelid smoothly closing downward ---
  if (closed > 0.015) {
    // Meeting line shifts slightly upward when smiling
    const meetY = maxY - 2 - squint * h * 0.34;
    const edgeY = lerp(minY - 2, meetY, closed);
    // Curve flips smoothly from open upward arch to closed gentle downward/smile arch!
    const openArch = -10.0;
    const closedArch = squint > 0.45 ? -7.5 * squint : 5.5;
    const archOffset = lerp(openArch, closedArch, Math.pow(closed, 0.85));
    const midY = edgeY + archOffset;

    ctx.beginPath();
    ctx.moveTo(minX - 8, minY - 14);
    ctx.lineTo(maxX + 8, minY - 14);
    ctx.lineTo(maxX + 8, edgeY);
    ctx.quadraticCurveTo(cx, midY, minX - 8, edgeY);
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, minY - 10, 0, edgeY + 6);
    grad.addColorStop(0, pal.eyelidLower || "#d99b7f");
    grad.addColorStop(1, pal.eyelidUpper || "#c3856b");
    ctx.fillStyle = grad;
    ctx.fill();

    // Subtle eyelid crease following the closing lid
    if (closed > 0.35) {
      ctx.beginPath();
      ctx.moveTo(minX + 3, edgeY - 6);
      ctx.quadraticCurveTo(cx, midY - 8, maxX - 3, edgeY - 6);
      ctx.strokeStyle = pal.eyelidCrease || "#855a49";
      ctx.globalAlpha = 0.55 * clamp((closed - 0.35) / 0.5, 0, 1);
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.globalAlpha = 1.0;
    }

    // Crisp comic upper eyelash contour
    ctx.beginPath();
    ctx.moveTo(minX - 2, edgeY);
    ctx.quadraticCurveTo(cx, midY, maxX + 2, edgeY);
    ctx.strokeStyle = pal.lashOutline || "#231715";
    ctx.lineWidth = lerp(2.2, 3.2, closed);
    ctx.lineCap = "round";
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draw true continuous parametric Live2D mouth (infinite smooth shapes!)
 * matching the character's comic-book ink lineart and warm skin/lip palette.
 * Must be drawn BEFORE mustache_overlay.png so mustache rests naturally over the upper lip!
 */
export function drawParametricLive2DMouth(ctx, rigMeta, state) {
  const m = rigMeta.mouth || { cx: 432, cy: 444, halfW: 44 };
  const pal = rigMeta.palette || {};

  const open = clamp(state.mouthOpen || 0, 0, 1);
  const form = clamp(state.mouthForm || 0, -1, 1);     // -1 frown/narrow .. 0 neutral .. +1 wide smile
  const pucker = clamp(state.mouthPucker || 0, 0, 1);  // 0 .. 1 ("O / U" narrowing)

  const cx = m.cx;
  const cy = m.cy + 1;

  // Dynamic horizontal half-width: narrows cleanly for O/U, widens for smile/EE
  const halfW = m.halfW * clamp(1.0 + form * 0.16 - pucker * 0.44 - open * 0.04, 0.46, 1.22);

  // Corner vertical bend (positive form = smiling corners up; negative = frown down)
  const cornerLift = -form * 7.5 + pucker * 2.5 + open * 1.5;
  const leftX = cx - halfW;
  const rightX = cx + halfW;
  const cornerY = cy + 1.5 + cornerLift;

  // Upper & lower center lip positions
  const upperMidY = cy - 1.5 - open * 3.8 + pucker * 2.2 - form * 1.0;
  // Continuous vertical jaw opening from 0px (closed) up to 34px (wide open "AAH")
  const cavityH = Math.pow(open, 0.88) * lerp(34.0, 26.0, pucker) * (1.0 - Math.max(0, form) * 0.12);
  const lowerMidY = cy + 2.5 + cavityH + form * 2.2;

  ctx.save();

  // --- 1. Warm lower lip fullness & subtle chin shadow (moves smoothly with jaw!) ---
  const lipFullH = lerp(11.0, 8.5, open) + pucker * 2.0;
  const lipCenterY = lowerMidY + lipFullH * 0.48;
  const lipHalfW = halfW * lerp(0.76, 0.86, pucker);

  // Soft lower lip color shape
  ctx.beginPath();
  ctx.moveTo(cx - lipHalfW, lowerMidY - 1);
  ctx.quadraticCurveTo(cx, lowerMidY + lipFullH * 1.25, cx + lipHalfW, lowerMidY - 1);
  ctx.quadraticCurveTo(cx, lowerMidY + 2.5, cx - lipHalfW, lowerMidY - 1);
  ctx.closePath();
  const lipGrad = ctx.createLinearGradient(0, lowerMidY - 2, 0, lowerMidY + lipFullH + 2);
  lipGrad.addColorStop(0, pal.lipLower || "#b16255");
  lipGrad.addColorStop(0.55, pal.lipHighlight || "#d47a6b");
  lipGrad.addColorStop(1, pal.chinSkin || "#e8a48c");
  ctx.fillStyle = lipGrad;
  ctx.fill();

  // Subtle comic highlight dab on lower lip
  ctx.beginPath();
  ctx.ellipse(cx, lipCenterY - 0.5, lipHalfW * 0.42, lipFullH * 0.24, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 226, 214, 0.34)";
  ctx.fill();

  // Crisp subtle under-lip shadow line (classic comic style)
  ctx.beginPath();
  ctx.moveTo(cx - lipHalfW * 0.55, lowerMidY + lipFullH * 0.88);
  ctx.quadraticCurveTo(cx, lowerMidY + lipFullH * 1.12, cx + lipHalfW * 0.55, lowerMidY + lipFullH * 0.88);
  ctx.strokeStyle = "rgba(75, 40, 32, 0.45)";
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.stroke();

  // --- 2. Mouth Cavity (Open > 0.03) OR Clean Closed Comic Lip Line ---
  if (open < 0.035 && pucker < 0.35) {
    // Closed mouth: crisp expressive curved comic line (responds live to smile & frown!)
    ctx.beginPath();
    ctx.moveTo(leftX, cornerY);
    ctx.quadraticCurveTo(cx, cy + 3.5 + form * 2.5, rightX, cornerY);
    ctx.strokeStyle = pal.mouthOutline || "#2b1915";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.stroke();

    // Small dark corner accents
    ctx.fillStyle = pal.mouthOutline || "#2b1915";
    ctx.beginPath();
    ctx.arc(leftX, cornerY, 1.5, 0, Math.PI * 2);
    ctx.arc(rightX, cornerY, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    return;
  }

  // Build smooth closed mouth cavity path (upper curve + lower curve)
  const buildCavityPath = () => {
    const pFactor = lerp(0.55, 0.32, pucker); // tighter rounded control points for "O/U"
    const cOff = halfW * pFactor;
    ctx.beginPath();
    ctx.moveTo(leftX, cornerY);
    // Upper inner lip curve
    ctx.bezierCurveTo(
      leftX + cOff * 0.45, upperMidY,
      rightX - cOff * 0.45, upperMidY,
      rightX, cornerY
    );
    // Lower inner lip curve
    ctx.bezierCurveTo(
      rightX - cOff * 0.38, lowerMidY,
      leftX + cOff * 0.38, lowerMidY,
      leftX, cornerY
    );
    ctx.closePath();
  };

  // Fill deep mouth interior gradient
  ctx.save();
  buildCavityPath();
  ctx.clip();

  const cavGrad = ctx.createLinearGradient(0, upperMidY, 0, lowerMidY);
  cavGrad.addColorStop(0, "#290e12");
  cavGrad.addColorStop(0.55, "#4c1a20");
  cavGrad.addColorStop(1, "#69252d");
  ctx.fillStyle = cavGrad;
  ctx.fillRect(leftX - 8, upperMidY - 8, halfW * 2 + 16, (lowerMidY - upperMidY) + 16);

  // --- 2a. Tongue (warm comic rose, appears cleanly when mouth opens > 0.22) ---
  if (cavityH > 7) {
    const tongueY = lowerMidY - cavityH * 0.34;
    const tongueW = halfW * lerp(0.68, 0.56, pucker);
    const tongueH = Math.max(6, cavityH * 0.52);

    ctx.beginPath();
    ctx.ellipse(cx, tongueY + tongueH * 0.42, tongueW, tongueH * 0.72, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(cx + tongueW, lowerMidY + 12);
    ctx.lineTo(cx - tongueW, lowerMidY + 12);
    ctx.closePath();

    const tGrad = ctx.createLinearGradient(0, tongueY - 4, 0, lowerMidY + 4);
    tGrad.addColorStop(0, "#d47980");
    tGrad.addColorStop(0.5, "#b85c64");
    tGrad.addColorStop(1, "#86373f");
    ctx.fillStyle = tGrad;
    ctx.fill();

    // Subtle dark tongue outline
    ctx.strokeStyle = "rgba(52, 16, 20, 0.65)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // --- 2b. Upper Teeth Row (clean comic ivory arch, stronger on smile & speech!) ---
  const teethShow = clamp(open * 1.45 + Math.max(0, form) * 0.45 - pucker * 0.65, 0, 1);
  if (teethShow > 0.08 && cavityH > 2.5) {
    const teethH = clamp(lerp(5.5, 9.5, teethShow) + Math.max(0, form) * 2.5, 4, Math.min(12.5, cavityH * 0.68));
    const teethY = upperMidY + 0.5;
    const teethHalfW = halfW * 0.88;

    ctx.beginPath();
    ctx.moveTo(cx - teethHalfW, teethY - 3);
    ctx.lineTo(cx + teethHalfW, teethY - 3);
    ctx.lineTo(cx + teethHalfW * 0.92, teethY + teethH - 2);
    ctx.quadraticCurveTo(cx, teethY + teethH + 2.2, cx - teethHalfW * 0.92, teethY + teethH - 2);
    ctx.closePath();

    const toothGrad = ctx.createLinearGradient(0, teethY, 0, teethY + teethH + 2);
    toothGrad.addColorStop(0, "#d8cec6");
    toothGrad.addColorStop(0.35, "#f5f1ec");
    toothGrad.addColorStop(1, "#ebe4dc");
    ctx.fillStyle = toothGrad;
    ctx.fill();

    // Crisp comic bottom edge of upper teeth
    ctx.strokeStyle = "rgba(58, 32, 28, 0.72)";
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }

  // --- 2c. Lower Teeth hint (only on very wide open mouth) ---
  if (open > 0.58 && pucker < 0.35 && cavityH > 18) {
    const ltH = 4.5 * clamp((open - 0.58) / 0.35, 0, 1);
    ctx.beginPath();
    ctx.moveTo(cx - halfW * 0.62, lowerMidY + 2);
    ctx.quadraticCurveTo(cx, lowerMidY - ltH, cx + halfW * 0.62, lowerMidY + 2);
    ctx.closePath();
    ctx.fillStyle = "#e6dfd7";
    ctx.fill();
  }

  ctx.restore(); // end mouth cavity clip

  // --- 3. Crisp Comic Ink Outline around the mouth cavity ---
  buildCavityPath();
  ctx.strokeStyle = pal.mouthOutline || "#2b1915";
  ctx.lineWidth = 2.4;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.restore();
}

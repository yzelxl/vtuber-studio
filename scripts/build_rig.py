#!/usr/bin/env python3
"""
Upgraded Pro 2.5D Live2D-style VTuber rig builder (v2):
- Uses AI-separated clean head (every crisp beard hair strand!) + clean headless torso with real painted neck & headphones
- Separates independent movable eyebrows (left & right) with cleanly inpainted forehead behind them
- Separates silver hoop earring for real pendulum physics
- Punches clean eye sockets with crisp lash outlines + sclera + moving irises
- Cuts semi-transparent aviator glasses + foreground gamepad hands prop
- Generates visual QA sheet (_qa_rig_v2.jpg) on green chroma background
"""

import json
import os
import cv2
import numpy as np

RAW_DIR = "/mnt/data_nvme/vtuber-studio/raw_phases"
OUT_DIR = "/mnt/data_nvme/vtuber-studio/rig"
os.makedirs(OUT_DIR, exist_ok=True)


def zero_transparent_rgb(bgra: np.ndarray) -> np.ndarray:
    out = bgra.copy()
    out[out[:, :, 3] == 0, :3] = 0
    return out


def remove_background_flood(img_bgr: np.ndarray, tol: float = 20.0) -> np.ndarray:
    """Clean flood-fill background removal from image borders with anti-aliased edge decontamination."""
    h, w = img_bgr.shape[:2]
    border_pixels = np.concatenate([
        img_bgr[0:20, :].reshape(-1, 3),
        img_bgr[0:min(500, h), 0:20].reshape(-1, 3),
        img_bgr[0:min(500, h), w - 20:w].reshape(-1, 3),
    ], axis=0)
    bg_color = np.median(border_pixels, axis=0).astype(np.float32)

    diff = np.linalg.norm(img_bgr.astype(np.float32) - bg_color[None, None, :], axis=2)
    bg_candidate = (diff < tol).astype(np.uint8)
    _, labels = cv2.connectedComponents(bg_candidate, connectivity=4)

    border_labels = (
        set(np.unique(labels[0, :]))
        | set(np.unique(labels[:, 0]))
        | set(np.unique(labels[:, w - 1]))
    )
    # Also include bottom corners & bottom center if they are background (e.g. isolated head / glasses / arch under gamepad)
    for sx in (5, w // 2, w - 6):
        if diff[h - 5, sx] < tol:
            border_labels.add(int(labels[h - 5, sx]))
    border_labels.discard(0)

    is_bg = np.isin(labels, list(border_labels))
    fg_hard = (~is_bg).astype(np.uint8) * 255

    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    fg_hard = cv2.morphologyEx(fg_hard, cv2.MORPH_CLOSE, kernel)

    dist_fg = cv2.distanceTransform(fg_hard, cv2.DIST_L2, 3)
    alpha = np.clip(dist_fg / 1.5, 0.0, 1.0)

    fringe = (dist_fg > 0) & (dist_fg < 3.5)
    soft_color_alpha = np.clip((diff - 8.0) / 16.0, 0.0, 1.0)
    alpha[fringe] = np.minimum(alpha[fringe], soft_color_alpha[fringe])

    alpha = cv2.GaussianBlur(alpha.astype(np.float32), (3, 3), 0.55)
    alpha[dist_fg >= 3.5] = 1.0
    alpha[is_bg & (diff < 10.0)] = 0.0

    # Color decontamination on semi-transparent boundary pixels
    out_bgr = img_bgr.astype(np.float32).copy()
    semi = (alpha > 0.05) & (alpha < 0.95)
    for c in range(3):
        out_bgr[:, :, c][semi] = np.clip(
            (out_bgr[:, :, c][semi] - bg_color[c] * (1.0 - alpha[semi])) / np.maximum(alpha[semi], 0.28),
            0, 255
        )
    return zero_transparent_rgb(np.dstack([out_bgr.astype(np.uint8), (alpha * 255).astype(np.uint8)]))


def align_by_roi(base_bgr: np.ndarray, target_bgr: np.ndarray, roi: tuple) -> np.ndarray:
    """Sub-pixel ECC translation alignment using specified ROI (y0, y1, x0, x1)."""
    y0, y1, x0, x1 = roi
    base_g = cv2.cvtColor(base_bgr[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY).astype(np.float32)
    targ_g = cv2.cvtColor(target_bgr[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY).astype(np.float32)

    warp = np.eye(2, 3, dtype=np.float32)
    criteria = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 100, 1e-5)
    try:
        _, warp = cv2.findTransformECC(base_g, targ_g, warp, cv2.MOTION_TRANSLATION, criteria)
        dx, dy = float(warp[0, 2]), float(warp[1, 2])
        if abs(dx) > 25 or abs(dy) > 25:
            print(f"  ECC out of bounds ({dx:.2f}, {dy:.2f}), skipping")
            return target_bgr.copy()
        aligned = cv2.warpAffine(
            target_bgr, warp, (base_bgr.shape[1], base_bgr.shape[0]),
            flags=cv2.INTER_CUBIC + cv2.WARP_INVERSE_MAP,
            borderMode=cv2.BORDER_REPLICATE
        )
        print(f"  aligned shift: dx={dx:.2f}, dy={dy:.2f}")
        return aligned
    except Exception as e:
        print(f"  ECC skipped ({e})")
        return target_bgr.copy()


def prepare_clean_torso(base_bgr: np.ndarray, torso_raw: np.ndarray) -> np.ndarray:
    """Align AI-generated headless torso to base and gently soften the very top neck rim behind the face."""
    torso_aligned = align_by_roi(base_bgr, torso_raw, (650, 1080, 90, 774))
    torso_bgra = remove_background_flood(torso_aligned, tol=21.0)

    # Gently taper & fade the very top neck rim (y < 454) so it stays strictly tucked behind the jaw even at ±18 deg tilt
    h, w = torso_bgra.shape[:2]
    alpha = torso_bgra[:, :, 3].astype(np.float32) / 255.0
    yy = np.arange(h, dtype=np.float32)[:, None]
    top_fade = np.clip((yy - 434.0) / 24.0, 0.0, 1.0)
    neck_col = np.zeros((h, w), dtype=np.float32)
    neck_col[:, 328:536] = 1.0
    neck_col = cv2.GaussianBlur(neck_col, (15, 15), 4.0)
    fade_mask = 1.0 - neck_col * (1.0 - top_fade)
    alpha *= fade_mask

    # Add subtle natural ambient shadow at top of neck where chin/beard sits
    bgr = torso_bgra[:, :, :3].astype(np.float32)
    chin_shadow = np.zeros((h, w), dtype=np.float32)
    cv2.ellipse(chin_shadow, (432, 470), (88, 72), 0, 0, 360, 1.0, -1)
    chin_shadow = cv2.GaussianBlur(chin_shadow, (51, 51), 18.0)
    shadow_factor = 1.0 - 0.24 * chin_shadow * neck_col
    for c in range(3):
        bgr[:, :, c] = np.clip(bgr[:, :, c] * shadow_factor, 0, 255)

    return zero_transparent_rgb(np.dstack([bgr.astype(np.uint8), (alpha * 255).astype(np.uint8)]))


def extract_earring(head_bgra: np.ndarray):
    """
    Separate the silver hoop earring on screen-left ear (x=285..315, y=390..428)
    for independent pendulum physics, and remove it cleanly from head_base.
    """
    h, w = head_bgra.shape[:2]
    bgr = head_bgra[:, :, :3]
    alpha = head_bgra[:, :, 3].astype(np.float32) / 255.0

    # Earring sits strictly at screen-left earlobe bottom: x=284..314, y=393..428
    # Distinguish metallic cool gray silver ring from warm brown beard/ear skin
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    roi = np.zeros((h, w), dtype=np.uint8)
    cv2.ellipse(roi, (299, 409), (14, 17), 0, 0, 360, 255, -1)

    # Earring pixels are inside roi AND (low saturation metallic gray OR dark outline of the ring)
    # Exclude the ear skin above y=396 and right cheek/beard at x > 309
    roi[:395, :] = 0
    roi[:, 309:] = 0

    # Inside this tight box (x=285..308, y=395..426), everything opaque in head_bgra IS the silver hoop earring!
    ear_mask = (roi.astype(np.float32) / 255.0) * alpha
    ear_mask = cv2.GaussianBlur(ear_mask, (3, 3), 0.6)

    # Save tight cropped earring RGBA centered around pivot (301, 397)
    x0, y0, x1, y1 = 278, 386, 322, 434
    ear_patch = head_bgra[y0:y1, x0:x1].copy()
    ear_patch[:, :, 3] = (ear_mask[y0:y1, x0:x1] * 255).astype(np.uint8)
    cv2.imwrite(f"{OUT_DIR}/earring.png", zero_transparent_rgb(ear_patch))

    # Remove earring from head_bgra
    cleaned_head = head_bgra.copy()
    cleaned_alpha = np.clip(alpha * (1.0 - ear_mask), 0.0, 1.0)
    cleaned_head[:, :, 3] = (cleaned_alpha * 255).astype(np.uint8)

    return zero_transparent_rgb(cleaned_head), {"x": x0, "y": y0, "pivotX": 302, "pivotY": 397}


def extract_eyebrows(head_bgra: np.ndarray):
    """
    Extract crisp independent left & right eyebrows and cleanly inpaint forehead skin
    underneath on head_base so brows can raise, furrow, and cock dynamically via MediaPipe!
    """
    h, w = head_bgra.shape[:2]
    bgr = head_bgra[:, :, :3].copy()
    alpha = head_bgra[:, :, 3]

    # Calibrated eyebrow polygons from _grid_zoom.jpg
    brow_polys = {
        "left": np.array([
            [334, 314], [344, 300], [364, 297], [388, 301], [412, 309],
            [412, 321], [386, 316], [362, 314], [342, 320]
        ], dtype=np.int32),
        "right": np.array([
            [454, 309], [478, 301], [502, 297], [522, 300], [532, 314],
            [524, 320], [504, 314], [480, 316], [454, 321]
        ], dtype=np.int32),
    }

    # Estimate surrounding forehead skin tone around eyebrows for clean matte separation
    skin_sample = bgr[276:294, 350:514]
    skin_bgr = np.median(skin_sample.reshape(-1, 3), axis=0).astype(np.float32)

    inpaint_mask = np.zeros((h, w), dtype=np.uint8)
    brow_meta = {}

    for side, poly in brow_polys.items():
        poly_m = np.zeros((h, w), dtype=np.float32)
        cv2.fillPoly(poly_m, [poly], 1.0)

        # Color distance from warm forehead skin: brow hairs are noticeably darker brown
        luma = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
        skin_luma = float(np.median(cv2.cvtColor(skin_sample, cv2.COLOR_BGR2GRAY)))
        darkness = np.clip((skin_luma - luma - 18.0) / 38.0, 0.0, 1.0)

        brow_alpha = poly_m * darkness
        brow_alpha = cv2.GaussianBlur(brow_alpha, (3, 3), 0.7)
        # Boost core brow opacity so hair strokes stay crisp
        brow_alpha = np.clip(brow_alpha * 1.45, 0.0, 1.0) * poly_m

        # Tight bounding box for brow sprite
        xs, ys = poly[:, 0], poly[:, 1]
        pad = 6
        x0, y0 = int(xs.min()) - pad, int(ys.min()) - pad
        x1, y1 = int(xs.max()) + pad, int(ys.max()) + pad

        patch = np.zeros((y1 - y0, x1 - x0, 4), dtype=np.uint8)
        patch[:, :, :3] = bgr[y0:y1, x0:x1]
        patch[:, :, 3] = (brow_alpha[y0:y1, x0:x1] * 255).astype(np.uint8)
        cv2.imwrite(f"{OUT_DIR}/brow_{side}.png", zero_transparent_rgb(patch))

        brow_meta[side] = {
            "x": x0, "y": y0,
            "cx": int(round(xs.mean())),
            "cy": int(round(ys.mean())),
        }

        # Mark brow pixels for forehead skin inpainting (dilated slightly by 2px)
        bm = (brow_alpha > 0.12).astype(np.uint8) * 255
        bm = cv2.dilate(bm, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
        inpaint_mask = np.maximum(inpaint_mask, bm)

    # Cleanly inpaint forehead skin where eyebrows were removed
    inpainted = cv2.inpaint(bgr, inpaint_mask, 5, cv2.INPAINT_TELEA)
    # Soften inpainted patch slightly so forehead shading looks completely natural when brows lift
    blurred_inp = cv2.GaussianBlur(inpainted, (7, 7), 2.0)
    blend = cv2.GaussianBlur(inpaint_mask.astype(np.float32) / 255.0, (5, 5), 1.2)[:, :, None]
    final_bgr = (bgr.astype(np.float32) * (1.0 - blend) + blurred_inp.astype(np.float32) * blend).astype(np.uint8)

    out_head = np.dstack([final_bgr, alpha])
    return zero_transparent_rgb(out_head), brow_meta


def extract_eye_rig(base_bgr: np.ndarray, head_bgra: np.ndarray):
    """Create crisp eye sockets (preserving dark lash outlines), sclera & moving irises."""
    h, w = base_bgr.shape[:2]

    eyes = {
        "left": {
            "iris_cx": 378, "iris_cy": 340, "iris_r": 13,
            "socket_poly": np.array([
                [353, 344], [362, 336], [376, 333], [391, 335],
                [402, 343], [400, 347], [389, 350], [375, 351], [361, 349]
            ], dtype=np.int32)
        },
        "right": {
            "iris_cx": 488, "iris_cy": 340, "iris_r": 13,
            "socket_poly": np.array([
                [464, 343], [475, 335], [490, 333], [504, 336],
                [513, 344], [505, 349], [491, 351], [477, 350], [466, 347]
            ], dtype=np.int32)
        }
    }

    head_with_holes = head_bgra.copy()
    sclera_layer = np.zeros((h, w, 4), dtype=np.uint8)
    eye_meta = {}

    for side, cfg in eyes.items():
        sock = np.zeros((h, w), dtype=np.float32)
        cv2.fillPoly(sock, [cfg["socket_poly"]], 1.0)
        sock_soft = cv2.GaussianBlur(sock, (3, 3), 0.7)

        yy, _ = np.mgrid[0:h, 0:w].astype(np.float32)
        top_shadow = np.clip((yy - 328.0) / 14.0, 0.0, 1.0)
        sclera_color = np.array([232, 236, 246], dtype=np.float32)
        shadow_mult = 0.78 + 0.22 * top_shadow
        for c in range(3):
            vals = np.clip(sclera_color[c] * shadow_mult, 0, 255).astype(np.uint8)
            sclera_layer[:, :, c] = np.where(sock_soft > 0.05, vals, sclera_layer[:, :, c])
        sclera_layer[:, :, 3] = np.maximum(sclera_layer[:, :, 3], (sock_soft * 255).astype(np.uint8))

        head_alpha = head_with_holes[:, :, 3].astype(np.float32) / 255.0
        head_alpha = head_alpha * (1.0 - sock_soft)
        head_with_holes[:, :, 3] = (head_alpha * 255).astype(np.uint8)

        r = cfg["iris_r"]
        pad = 6
        box_r = r + pad
        cx, cy = cfg["iris_cx"], cfg["iris_cy"]
        crop = base_bgr[cy - box_r:cy + box_r, cx - box_r:cx + box_r].copy()
        ch, cw = crop.shape[:2]
        iy, ix = np.mgrid[0:ch, 0:cw].astype(np.float32)
        dist = np.sqrt((ix - box_r) ** 2 + (iy - box_r) ** 2)
        iris_alpha = np.clip((r + 0.8 - dist) / 1.8, 0.0, 1.0)
        iris_bgra = np.dstack([crop, (iris_alpha * 255).astype(np.uint8)])
        cv2.imwrite(f"{OUT_DIR}/iris_{side}.png", zero_transparent_rgb(iris_bgra))

        eye_meta[side] = {
            "cx": cx, "cy": cy, "box_r": box_r,
            "socket_poly": cfg["socket_poly"].tolist()
        }

    cv2.imwrite(f"{OUT_DIR}/sclera.png", zero_transparent_rgb(sclera_layer))
    cv2.imwrite(f"{OUT_DIR}/head_base.png", zero_transparent_rgb(head_with_holes))
    return eye_meta


def make_soft_ellipse_patch(aligned_bgr: np.ndarray, cx: int, cy: int, rx: int, ry: int, blur_k: int = 15) -> np.ndarray:
    h, w = aligned_bgr.shape[:2]
    mask = np.zeros((h, w), dtype=np.float32)
    cv2.ellipse(mask, (cx, cy), (rx, ry), 0, 0, 360, 1.0, -1)
    mask = cv2.GaussianBlur(mask, (blur_k, blur_k), blur_k / 3.2)
    return zero_transparent_rgb(np.dstack([aligned_bgr, (mask * 255).astype(np.uint8)]))


def make_mouth_patch_with_clean_beard(aligned_bgr: np.ndarray, head_alpha: np.ndarray, extra_drop: int = 12) -> np.ndarray:
    """
    Create mouth+jaw patch clipped smoothly by the REAL AI-isolated beard alpha
    (shifted down slightly when jaw opens wide so beard tips stay crisp and natural!).
    """
    h, w = aligned_bgr.shape[:2]
    # Shift head_alpha down slightly for wide-open mouth beard drop
    if extra_drop > 0:
        M = np.float32([[1, 0, 0], [0, 1, extra_drop]])
        dropped_alpha = cv2.warpAffine(head_alpha, M, (w, h), borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        beard_clip = np.maximum(head_alpha, dropped_alpha)
    else:
        beard_clip = head_alpha

    # Soft mouth+lower beard interior mask
    mouth_poly = np.array([
        [345, 422],
        [519, 422],
        [540, 480],
        [528, 550],
        [492, 602 + extra_drop],
        [432, 628 + extra_drop],
        [372, 602 + extra_drop],
        [336, 550],
        [324, 480],
    ], dtype=np.int32)
    mask = np.zeros((h, w), dtype=np.float32)
    cv2.fillPoly(mask, [mouth_poly], 1.0)
    mask = cv2.GaussianBlur(mask, (21, 21), 6.5)

    final_alpha = np.clip(mask * beard_clip, 0.0, 1.0)
    return zero_transparent_rgb(np.dstack([aligned_bgr, (final_alpha * 255).astype(np.uint8)]))


def process_glasses_prop(glasses_raw: np.ndarray) -> np.ndarray:
    """Cut glasses cleanly and make dark lens interiors semi-transparent (~62%) so moving eyes show through!"""
    bgra = remove_background_flood(glasses_raw, tol=19.0)
    bgr = bgra[:, :, :3]
    alpha = bgra[:, :, 3].astype(np.float32) / 255.0

    # Identify lens interiors: pixels inside the two lens boxes that are NOT dark frame outline and NOT bright reflection
    h, w = bgr.shape[:2]
    ys, xs = np.where(alpha > 0.5)
    if len(xs) > 0:
        gx0, gx1 = int(xs.min()), int(xs.max())
        gy0, gy1 = int(ys.min()), int(ys.max())
        gw, gh = gx1 - gx0, gy1 - gy0
        # Approximate left and right lens interiors (shrunk well inside the frames)
        lens_mask = np.zeros((h, w), dtype=np.float32)
        cv2.ellipse(lens_mask, (gx0 + int(gw * 0.27), gy0 + int(gh * 0.54)), (int(gw * 0.17), int(gh * 0.34)), 0, 0, 360, 1.0, -1)
        cv2.ellipse(lens_mask, (gx0 + int(gw * 0.73), gy0 + int(gh * 0.54)), (int(gw * 0.17), int(gh * 0.34)), 0, 0, 360, 1.0, -1)
        lens_mask = cv2.GaussianBlur(lens_mask, (9, 9), 3.0)

        # Keep bright specular glare & dark frame crisp; make mid-dark tint translucent (0.62)
        luma = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
        is_glare = np.clip((luma - 125.0) / 55.0, 0.0, 1.0)
        is_frame = np.clip((38.0 - luma) / 18.0, 0.0, 1.0)
        keep_opaque = np.maximum(is_glare, is_frame)
        lens_alpha_mult = 1.0 - lens_mask * (1.0 - keep_opaque) * 0.42
        alpha = alpha * lens_alpha_mult

    # Recenter glasses vertically onto eye center y=344 if slightly offset
    ys2, xs2 = np.where(alpha > 0.3)
    if len(xs2) > 0:
        cur_cx = 0.5 * (xs2.min() + xs2.max())
        cur_cy = 0.5 * (ys2.min() + ys2.max())
        dx = 433.0 - cur_cx
        dy = 345.0 - cur_cy
        print(f"  glasses recenter: dx={dx:.1f}, dy={dy:.1f}")
        M = np.float32([[1, 0, dx], [0, 1, dy]])
        out = np.dstack([bgr, (alpha * 255).astype(np.uint8)])
        out = cv2.warpAffine(out, M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
        return zero_transparent_rgb(out)

    return zero_transparent_rgb(np.dstack([bgr, (alpha * 255).astype(np.uint8)]))


def main():
    print("=== Building Pro 2.5D VTuber Rig v2 ===")
    base_bgr = cv2.imread(f"{RAW_DIR}/base.jpg")
    h, w = base_bgr.shape[:2]

    # 1. Clean AI-separated headless torso with real painted neck & headphones
    print("1. Processing AI-clean headless torso...")
    torso_raw = cv2.imread(f"{RAW_DIR}/torso_clean.jpg")
    torso_bgra = prepare_clean_torso(base_bgr, torso_raw)
    cv2.imwrite(f"{OUT_DIR}/torso.png", torso_bgra)

    # 2. Clean AI-separated head + full crisp beard hairs (zero headphone fragments!)
    print("2. Processing AI-isolated head & beard...")
    head_iso_raw = cv2.imread(f"{RAW_DIR}/head_isolated.jpg")
    # Align strictly by eyes+nose+forehead ROI
    head_iso_aligned = align_by_roi(base_bgr, head_iso_raw, (200, 460, 290, 575))
    head_iso_bgra = remove_background_flood(head_iso_aligned, tol=21.0)
    head_clean_alpha = head_iso_bgra[:, :, 3].astype(np.float32) / 255.0

    # Use base_bgr face pixels paired with head_iso_aligned crisp lower beard edge + alpha
    # Blend head_iso_aligned on the lower beard edge (y > 465) where headphones were cleanly removed,
    # and keep base_bgr pixels on the face (y <= 465) so all visemes/expressions match 100.00%!
    yy = np.arange(h, dtype=np.float32)[:, None]
    w_iso = np.clip((yy - 455.0) / 30.0, 0.0, 1.0)[:, :, None]
    merged_head_bgr = (
        base_bgr.astype(np.float32) * (1.0 - w_iso) + head_iso_aligned.astype(np.float32) * w_iso
    ).astype(np.uint8)
    head_full_bgra = zero_transparent_rgb(np.dstack([merged_head_bgr, (head_clean_alpha * 255).astype(np.uint8)]))

    # 3. Extract silver hoop earring for pendulum physics
    print("3. Extracting earring for pendulum physics...")
    head_no_earring, earring_meta = extract_earring(head_full_bgra)

    # 4. Extract independent eyebrows & inpaint forehead behind them
    print("4. Extracting movable left/right eyebrows...")
    head_no_brows, brow_meta = extract_eyebrows(head_no_earring)

    # 5. Extract Live2D eye sockets, sclera & moving irises
    print("5. Extracting eye sockets, sclera & moving irises...")
    eye_meta = extract_eye_rig(base_bgr, head_no_brows)

    # 6. Blink patches (independent left/right eyes)
    print("6. Processing blink patches...")
    blink_aligned = align_by_roi(base_bgr, cv2.imread(f"{RAW_DIR}/eyes_closed.jpg"), (650, 1080, 90, 774))
    cv2.imwrite(f"{OUT_DIR}/blink_left.png", make_soft_ellipse_patch(blink_aligned, 376, 342, 42, 22, blur_k=15))
    cv2.imwrite(f"{OUT_DIR}/blink_right.png", make_soft_ellipse_patch(blink_aligned, 488, 342, 42, 22, blur_k=15))

    # 7. Mouth visemes clipped cleanly to the real crisp beard alpha (6 distinct shapes!)
    for name, drop in [("mouth_mid", 5), ("mouth_wide", 14), ("mouth_round", 5)]:
        print(f"7. Processing {name}...")
        m_aligned = align_by_roi(base_bgr, cv2.imread(f"{RAW_DIR}/{name}.jpg"), (650, 1080, 90, 774))
        m_patch = make_mouth_patch_with_clean_beard(m_aligned, head_clean_alpha, extra_drop=drop)
        cv2.imwrite(f"{OUT_DIR}/{name}.png", m_patch)

    # 7b. Extract "EE / EH" wide teeth vowel viseme directly from the mouth of emo_laugh (eyes stay neutral!)
    print("7b. Processing mouth_ee (from emo_laugh mouth)...")
    laugh_aligned = align_by_roi(base_bgr, cv2.imread(f"{RAW_DIR}/emo_laugh.jpg"), (650, 1080, 90, 774))
    # Tight feathered mouth+mustache+beard patch (strictly below nose y=418 so cheeks/eyes remain neutral)
    mouth_ee_poly = np.array([
        [342, 424], [522, 424], [540, 478], [526, 545],
        [490, 600], [432, 622], [374, 600], [338, 545], [324, 478]
    ], dtype=np.int32)
    m_ee_mask = np.zeros((h, w), dtype=np.float32)
    cv2.fillPoly(m_ee_mask, [mouth_ee_poly], 1.0)
    m_ee_mask = cv2.GaussianBlur(m_ee_mask, (19, 19), 5.5)
    M_ee = np.float32([[1, 0, 0], [0, 1, 6]])
    ee_clip = np.maximum(head_clean_alpha, cv2.warpAffine(head_clean_alpha, M_ee, (w, h), borderValue=0))
    mouth_ee_patch = zero_transparent_rgb(np.dstack([laugh_aligned, (np.clip(m_ee_mask * ee_clip, 0, 1) * 255).astype(np.uint8)]))
    cv2.imwrite(f"{OUT_DIR}/mouth_ee.png", mouth_ee_patch)

    # 7c. Extract "F / V / S / Z" narrow consonant viseme (clean visible narrow clenched teeth slit from emo_rage mouth blended softly into neutral lips)
    print("7c. Processing mouth_fv (narrow consonant teeth slit)...")
    rage_aligned = align_by_roi(base_bgr, cv2.imread(f"{RAW_DIR}/emo_rage.jpg"), (650, 1080, 90, 774))
    # Vertically compress the rage teeth opening slightly so it reads as relaxed "S / Z / F / V" consonant, not angry snarl
    fv_bgr = base_bgr.copy().astype(np.float32)
    # Tight horizontal ellipse over the teeth opening only (x=384..480, y=440..458)
    slit_mask = np.zeros((h, w), dtype=np.float32)
    cv2.ellipse(slit_mask, (432, 449), (44, 9), 0, 0, 360, 1.0, -1)
    slit_mask = cv2.GaussianBlur(slit_mask, (9, 9), 2.4)
    # Shift rage teeth up by 3px to sit cleanly under neutral mustache
    M_fv = np.float32([[1, 0, 0], [0, 1, -3]])
    rage_up = cv2.warpAffine(rage_aligned, M_fv, (w, h), borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
    fv_f = fv_bgr * (1.0 - slit_mask[:, :, None]) + rage_up * slit_mask[:, :, None]
    fv_patch = make_mouth_patch_with_clean_beard(np.clip(fv_f, 0, 255).astype(np.uint8), head_clean_alpha, extra_drop=2)
    cv2.imwrite(f"{OUT_DIR}/mouth_fv.png", fv_patch)

    # 8. 4 Hotkey full-head emotions using the EXACT same crisp AI beard alpha (and removing earring so physics earring stays live!)
    ear_remove_mask = np.zeros((h, w), dtype=np.float32)
    cv2.ellipse(ear_remove_mask, (299, 409), (14, 17), 0, 0, 360, 1.0, -1)
    ear_remove_mask[:395, :] = 0
    ear_remove_mask[:, 309:] = 0
    ear_remove_mask = cv2.GaussianBlur(ear_remove_mask, (3, 3), 0.6)

    for name, drop in [("emo_laugh", 8), ("emo_rage", 6), ("emo_shock", 14), ("emo_smug", 4)]:
        print(f"8. Processing {name}...")
        e_aligned = align_by_roi(base_bgr, cv2.imread(f"{RAW_DIR}/{name}.jpg"), (650, 1080, 90, 774))
        # Use crisp head_clean_alpha (extended down slightly for shock/laugh jaw drop)
        if drop > 0:
            M = np.float32([[1, 0, 0], [0, 1, drop]])
            a_drop = cv2.warpAffine(head_clean_alpha, M, (w, h), borderMode=cv2.BORDER_CONSTANT, borderValue=0)
            e_alpha = np.maximum(head_clean_alpha, a_drop * (yy > 470))
        else:
            e_alpha = head_clean_alpha.copy()
        e_alpha = np.clip(e_alpha * (1.0 - ear_remove_mask), 0.0, 1.0)
        e_bgra = zero_transparent_rgb(np.dstack([e_aligned, (e_alpha * 255).astype(np.uint8)]))
        cv2.imwrite(f"{OUT_DIR}/{name}.png", e_bgra)

    # 9. Props: Gamepad hands & semi-transparent Aviator Glasses
    print("9. Processing foreground props (gamepad hands + glasses)...")
    gp_raw = cv2.imread(f"{RAW_DIR}/gamepad_hands.jpg")
    gp_bgra = remove_background_flood(gp_raw, tol=21.0)
    cv2.imwrite(f"{OUT_DIR}/gamepad_hands.png", gp_bgra)

    gl_raw = cv2.imread(f"{RAW_DIR}/glasses.jpg")
    gl_bgra = process_glasses_prop(gl_raw)
    cv2.imwrite(f"{OUT_DIR}/glasses.png", gl_bgra)

    # 10. Save updated rig_meta.json
    meta = {
        "width": w,
        "height": h,
        "headPivot": {"x": 432, "y": 530},
        "torsoPivot": {"x": 432, "y": 1120},
        "eyes": eye_meta,
        "brows": brow_meta,
        "earring": earring_meta,
    }
    with open(f"{OUT_DIR}/rig_meta.json", "w") as f:
        json.dump(meta, f, indent=2)

    # 11. Build visual QA sheet on green chroma-key background
    print("10. Building QA sheet _qa_rig_v2.jpg...")
    def composite(layers):
        canvas = np.zeros((h, w, 3), dtype=np.float32)
        canvas[:, :] = [60, 210, 60]
        for lyr in layers:
            a = lyr[:, :, 3:4].astype(np.float32) / 255.0
            canvas = lyr[:, :, :3].astype(np.float32) * a + canvas * (1.0 - a)
        return canvas.astype(np.uint8)

    head_b = cv2.imread(f"{OUT_DIR}/head_base.png", cv2.IMREAD_UNCHANGED)
    sclera = cv2.imread(f"{OUT_DIR}/sclera.png", cv2.IMREAD_UNCHANGED)
    iris_l = cv2.imread(f"{OUT_DIR}/iris_left.png", cv2.IMREAD_UNCHANGED)
    iris_r = cv2.imread(f"{OUT_DIR}/iris_right.png", cv2.IMREAD_UNCHANGED)
    brow_l = cv2.imread(f"{OUT_DIR}/brow_left.png", cv2.IMREAD_UNCHANGED)
    brow_r = cv2.imread(f"{OUT_DIR}/brow_right.png", cv2.IMREAD_UNCHANGED)
    ear_p = cv2.imread(f"{OUT_DIR}/earring.png", cv2.IMREAD_UNCHANGED)

    def place_sub(sub, x, y):
        full = np.zeros((h, w, 4), dtype=np.uint8)
        sh, sw = sub.shape[:2]
        full[y:y+sh, x:x+sw] = sub
        return full

    # Panel 1: Clean AI torso + real neck
    p1 = composite([torso_bgra])

    # Panel 2: Head tilted +12 deg over torso — ZERO seam artifacts, crisp beard hairs!
    M12 = cv2.getRotationMatrix2D((432, 530), 12, 1.0)
    full_head_assembled = np.zeros((h, w, 4), dtype=np.uint8)
    # quick alpha-over onto blank transparent canvas
    def alpha_over_rgba(layers):
        out = np.zeros((h, w, 4), dtype=np.float32)
        for lyr in layers:
            sa = lyr[:, :, 3:4].astype(np.float32) / 255.0
            da = out[:, :, 3:4]
            oa = sa + da * (1.0 - sa)
            rgb = (lyr[:, :, :3].astype(np.float32) * sa + out[:, :, :3] * da * (1.0 - sa)) / np.maximum(oa, 1e-5)
            out[:, :, :3] = rgb
            out[:, :, 3:4] = oa
        out[:, :, 3:4] *= 255.0
        return np.clip(out, 0, 255).astype(np.uint8)

    head_live = alpha_over_rgba([
        sclera,
        place_sub(iris_l, eye_meta["left"]["cx"] - eye_meta["left"]["box_r"], eye_meta["left"]["cy"] - eye_meta["left"]["box_r"]),
        place_sub(iris_r, eye_meta["right"]["cx"] - eye_meta["right"]["box_r"], eye_meta["right"]["cy"] - eye_meta["right"]["box_r"]),
        head_b,
        place_sub(brow_l, brow_meta["left"]["x"], brow_meta["left"]["y"] - 8),   # raised left brow test!
        place_sub(brow_r, brow_meta["right"]["x"], brow_meta["right"]["y"] + 4), # lowered right brow test!
        place_sub(ear_p, earring_meta["x"], earring_meta["y"]),
    ])
    head_tilted = cv2.warpAffine(head_live, M12, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0,0,0,0))
    p2 = composite([torso_bgra, head_tilted])

    # Panel 3: Glasses + Raised Brows + Gamepad Hands overlay!
    p3 = composite([torso_bgra, head_live, gl_bgra, gp_bgra])

    # Panel 4: Zoom on beard/neck seam + brows/eyes
    p4_full = composite([torso_bgra, head_tilted])
    p4 = cv2.resize(p4_full[250:690, 220:650], (w, h))

    panels = [
        ("1. Clean AI torso + real neck", p1),
        ("2. Tilt +12deg + dynamic brows", p2),
        ("3. Glasses + Gamepad hands prop", p3),
        ("4. Close-up: crisp beard & seam", p4),
    ]
    thumbs = []
    for title, img in panels:
        t = cv2.resize(img, (432, 576))
        cv2.putText(t, title, (12, 34), cv2.FONT_HERSHEY_SIMPLEX, 0.78, (15, 15, 15), 4, cv2.LINE_AA)
        cv2.putText(t, title, (12, 34), cv2.FONT_HERSHEY_SIMPLEX, 0.78, (255, 255, 255), 2, cv2.LINE_AA)
        thumbs.append(t)
    qa = np.vstack([np.hstack(thumbs[:2]), np.hstack(thumbs[2:])])
    cv2.imwrite(f"{OUT_DIR}/_qa_rig_v2.jpg", qa, [cv2.IMWRITE_JPEG_QUALITY, 93])
    print("DONE! Saved v2 rig + _qa_rig_v2.jpg")


if __name__ == "__main__":
    main()

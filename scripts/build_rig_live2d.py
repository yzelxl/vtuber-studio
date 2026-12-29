#!/usr/bin/env python3
"""
Extends the Pro v2 rig with dedicated Live2D parametric face assets:
- head_mouthless.png: clean head_base with the static mouth slit softly painted out to warm lip/skin tone
- mustache_overlay.png: crisp lower edge of mustache so the parametric Live2D mouth sits NATURALLY UNDER the mustache!
- Exact sampled color palette (skin, eyelid, lip, outline) written into rig_meta.json for seamless comic-matched rendering.
"""

import json
import cv2
import numpy as np

RAW_DIR = "/mnt/data_nvme/vtuber-studio/raw_phases"
RIG_DIR = "/mnt/data_nvme/vtuber-studio/rig"


def zero_transparent_rgb(bgra: np.ndarray) -> np.ndarray:
    out = bgra.copy()
    out[out[:, :, 3] == 0, :3] = 0
    return out


def bgr_to_hex(bgr) -> str:
    b, g, r = [int(np.clip(round(v), 0, 255)) for v in bgr]
    return f"#{r:02x}{g:02x}{b:02x}"


def main():
    head_base = cv2.imread(f"{RIG_DIR}/head_base.png", cv2.IMREAD_UNCHANGED)
    base_bgr = cv2.imread(f"{RAW_DIR}/base.jpg")
    h, w = head_base.shape[:2]

    with open(f"{RIG_DIR}/rig_meta.json", "r") as f:
        meta = json.load(f)

    # 1. Sample exact comic colors from the character so procedural eyelids & parametric mouth blend 100% seamlessly!
    eyelid_skin = np.median(base_bgr[319:328, 360:395].reshape(-1, 3), axis=0)
    lower_lid_skin = np.median(base_bgr[355:364, 362:394].reshape(-1, 3), axis=0)
    upper_lip_col = np.median(base_bgr[437:444, 412:452].reshape(-1, 3), axis=0)
    lower_lip_col = np.median(base_bgr[447:457, 412:452].reshape(-1, 3), axis=0)
    chin_skin_col = np.median(base_bgr[458:466, 416:448].reshape(-1, 3), axis=0)

    palette = {
        "eyelidUpper": bgr_to_hex(eyelid_skin),
        "eyelidLower": bgr_to_hex(lower_lid_skin),
        "eyelidCrease": bgr_to_hex(eyelid_skin * 0.68),
        "lashOutline": "#231715",
        "lipUpper": bgr_to_hex(upper_lip_col),
        "lipLower": bgr_to_hex(lower_lip_col),
        "lipHighlight": bgr_to_hex(np.clip(lower_lip_col * 1.14 + 10, 0, 255)),
        "chinSkin": bgr_to_hex(chin_skin_col),
        "mouthOutline": "#2b1915",
    }
    print("Sampled exact character palette:", palette)

    # 2. Build head_mouthless.png: cleanly remove the static mouth slit AND lower lip shadow (y=442..464)
    # using warm chin/skin fill so the parametric Live2D mouth renders crisp lips & teeth cleanly at any openness!
    mouth_slit_mask = np.zeros((h, w), dtype=np.uint8)
    cv2.ellipse(mouth_slit_mask, (432, 452), (50, 12), 0, 0, 360, 255, -1)
    # Protect mustache hairs above y=442
    mouth_slit_mask[:442, :] = 0
    mouth_slit_mask[465:, :] = 0

    bgr = head_base[:, :, :3].copy()
    alpha = head_base[:, :, 3].copy()

    inpainted = cv2.inpaint(bgr, mouth_slit_mask, 8, cv2.INPAINT_TELEA)
    # Gently harmonize into warm skin tone so no ghost lip line remains
    smooth_inp = cv2.GaussianBlur(inpainted, (13, 13), 3.8)
    blend = cv2.GaussianBlur(mouth_slit_mask.astype(np.float32) / 255.0, (9, 9), 2.4)[:, :, None]
    mouthless_bgr = (bgr.astype(np.float32) * (1.0 - blend) + smooth_inp.astype(np.float32) * blend).astype(np.uint8)

    head_mouthless = zero_transparent_rgb(np.dstack([mouthless_bgr, alpha]))
    cv2.imwrite(f"{RIG_DIR}/head_mouthless.png", head_mouthless)

    # 3. Extract mustache_overlay.png: natural curved mustache arch (no straight horizontal cut!)
    must_roi = np.zeros((h, w), dtype=np.float32)
    must_poly = np.array([
        [348, 456], [358, 430], [386, 416], [432, 413],
        [478, 416], [506, 430], [516, 456],
        [496, 454], [478, 444], [454, 441], [432, 442], [410, 441], [386, 444], [368, 454]
    ], dtype=np.int32)
    cv2.fillPoly(must_roi, [must_poly], 1.0)

    # Select warm dark-brown mustache hairs cleanly against skin
    luma = cv2.cvtColor(base_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
    hair_alpha = np.clip((142.0 - luma) / 44.0, 0.0, 1.0)
    must_roi_soft = cv2.GaussianBlur(must_roi, (5, 5), 1.3)
    must_alpha = np.clip(must_roi_soft * hair_alpha * 1.35, 0.0, 1.0)

    mx0, my0, mx1, my1 = 342, 408, 522, 464
    must_crop = np.zeros((my1 - my0, mx1 - mx0, 4), dtype=np.uint8)
    must_crop[:, :, :3] = base_bgr[my0:my1, mx0:mx1]
    must_crop[:, :, 3] = (must_alpha[my0:my1, mx0:mx1] * 255).astype(np.uint8)
    cv2.imwrite(f"{RIG_DIR}/mustache_overlay.png", zero_transparent_rgb(must_crop))

    # 4. Update rig_meta.json with mouth geometry & palette
    meta["palette"] = palette
    meta["mouth"] = {
        "cx": 432,
        "cy": 444,
        "halfW": 44,
        "mustacheX": mx0,
        "mustacheY": my0,
    }
    with open(f"{RIG_DIR}/rig_meta.json", "w") as f:
        json.dump(meta, f, indent=2)

    # 5. Quick visual QA of mouthless head & mustache overlay
    qa_left = head_mouthless[360:540, 310:554, :3].copy()
    qa_right = np.full((180, 244, 3), (60, 210, 60), dtype=np.uint8)
    ma = must_alpha[360:540, 310:554, None]
    qa_right = (base_bgr[360:540, 310:554].astype(np.float32) * ma + qa_right.astype(np.float32) * (1 - ma)).astype(np.uint8)
    cv2.putText(qa_left, "head_mouthless", (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 255, 220), 2)
    cv2.putText(qa_right, "mustache_overlay", (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 2)
    cv2.imwrite(f"{RIG_DIR}/_qa_live2d_mouth_prep.jpg", np.hstack([qa_left, qa_right]))
    print("DONE! Saved head_mouthless.png, mustache_overlay.png and updated rig_meta.json")


if __name__ == "__main__":
    main()

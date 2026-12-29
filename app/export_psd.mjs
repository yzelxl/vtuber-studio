#!/usr/bin/env node
/**
 * Exports our Pro 2.5D VTuber model into a clean, multi-layered, group-organized .PSD
 * fully compatible with Live2D Cubism, Inochi Creator, Krita, Photoshop, and our own VTuber Studio!
 */

import fs from "node:fs";
import path from "node:path";
import { writePsdBuffer } from "ag-psd";
import { PNG } from "pngjs";

import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RIG_DIR = fs.existsSync(path.join(__dirname, "..", "rig"))
  ? path.join(__dirname, "..", "rig")
  : path.join(__dirname, "public", "rig");
const OUT_FILES = [
  path.join(__dirname, "..", "export", "vtuber_model_live2d.psd"),
  path.join(__dirname, "public", "export", "vtuber_model_live2d.psd"),
];

function loadPngLayer(filename, name, { left = 0, top = 0, hidden = false, trim = true } = {}) {
  const fullPath = path.join(RIG_DIR, filename);
  const png = PNG.sync.read(fs.readFileSync(fullPath));
  const { width, height, data } = png;

  if (!trim) {
    return {
      name,
      left,
      top,
      hidden,
      imageData: { width, height, data: new Uint8ClampedArray(data) },
    };
  }

  // Tightly trim transparent border so Live2D Cubism / Inochi Creator gets clean per-part bounding boxes!
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 2) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { name, left, top, hidden };
  }

  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;
  const trimmed = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const srcOff = ((minY + y) * width + minX) * 4;
    const dstOff = y * tw * 4;
    trimmed.set(data.subarray(srcOff, srcOff + tw * 4), dstOff);
  }

  return {
    name,
    left: left + minX,
    top: top + minY,
    hidden,
    imageData: { width: tw, height: th, data: trimmed },
  };
}

function main() {
  const meta = JSON.parse(fs.readFileSync(path.join(RIG_DIR, "rig_meta.json"), "utf8"));
  const { width, height, eyes, brows, earring, mouth } = meta;

  // PSD layer order is BOTTOM-TO-TOP (first child = bottommost layer, last child = topmost layer)
  const psd = {
    width,
    height,
    channels: 4,
    bitsPerChannel: 8,
    children: [
      {
        name: "Torso",
        opened: true,
        children: [
          loadPngLayer("torso.png", "Torso_Body_Neck_Headphones"),
        ],
      },
      {
        name: "Head",
        opened: true,
        children: [
          loadPngLayer("earring.png", "Earring_Physics", { left: earring.x, top: earring.y }),
          {
            name: "Eyes",
            opened: true,
            children: [
              loadPngLayer("sclera.png", "Eye_Sclera"),
              loadPngLayer("iris_left.png", "Iris_Left", {
                left: eyes.left.cx - eyes.left.box_r,
                top: eyes.left.cy - eyes.left.box_r,
              }),
              loadPngLayer("iris_right.png", "Iris_Right", {
                left: eyes.right.cx - eyes.right.box_r,
                top: eyes.right.cy - eyes.right.box_r,
              }),
            ],
          },
          loadPngLayer("head_base.png", "Head_Base_Face"),
          {
            name: "Eyelids_Blink",
            opened: true,
            children: [
              loadPngLayer("blink_left.png", "Blink_Left", { hidden: true }),
              loadPngLayer("blink_right.png", "Blink_Right", { hidden: true }),
            ],
          },
          {
            name: "Eyebrows",
            opened: true,
            children: [
              loadPngLayer("brow_left.png", "Brow_Left", { left: brows.left.x, top: brows.left.y }),
              loadPngLayer("brow_right.png", "Brow_Right", { left: brows.right.x, top: brows.right.y }),
            ],
          },
          {
            name: "Mouth",
            opened: true,
            children: [
              loadPngLayer("mouth_mid.png", "Mouth_Mid", { hidden: true }),
              loadPngLayer("mouth_ee.png", "Mouth_EE_Smile", { hidden: true }),
              loadPngLayer("mouth_round.png", "Mouth_Round_O", { hidden: true }),
              loadPngLayer("mouth_fv.png", "Mouth_FV_Consonant", { hidden: true }),
              loadPngLayer("mouth_wide.png", "Mouth_Wide_A", { hidden: true }),
              loadPngLayer("mustache_overlay.png", "Mustache_Overlay", {
                left: mouth.mustacheX,
                top: mouth.mustacheY,
                hidden: true,
              }),
            ],
          },
          {
            name: "Emotions",
            opened: false,
            children: [
              loadPngLayer("emo_laugh.png", "Emo_Laugh", { hidden: true }),
              loadPngLayer("emo_rage.png", "Emo_Rage", { hidden: true }),
              loadPngLayer("emo_shock.png", "Emo_Shock", { hidden: true }),
              loadPngLayer("emo_smug.png", "Emo_Smug", { hidden: true }),
            ],
          },
          loadPngLayer("glasses.png", "Accessory_Glasses", { hidden: true }),
        ],
      },
      {
        name: "Props_Foreground",
        opened: true,
        children: [
          loadPngLayer("gamepad_hands.png", "Prop_Gamepad_Hands", { hidden: true }),
        ],
      },
    ],
  };

  const buf = writePsdBuffer(psd, { generateThumbnail: false });
  for (const outPath of OUT_FILES) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, buf);
    console.log(`Exported PSD: ${outPath} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
  }
}

main();

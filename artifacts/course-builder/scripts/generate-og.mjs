// Generates the brand-aligned OpenGraph image at public/og-image.png.
// Run with: pnpm tsx scripts/generate-og.mjs (or `node scripts/generate-og.mjs`).
// Uses @napi-rs/canvas (already a dep of @workspace/api-server) — we resolve it
// from the workspace root so we don't need to add it twice.

import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
// Resolve from the api-server workspace where @napi-rs/canvas is installed.
const canvasPkgPath = require.resolve("@napi-rs/canvas", {
  paths: [resolve(dirname(fileURLToPath(import.meta.url)), "../../api-server")],
});
const { createCanvas } = require(canvasPkgPath);

const W = 1200;
const H = 630;

const canvas = createCanvas(W, H);
const ctx = canvas.getContext("2d");

// Background — slate primary
ctx.fillStyle = "#2B4B6F";
ctx.fillRect(0, 0, W, H);

// Subtle warm radial glow top-right (amber)
const grad = ctx.createRadialGradient(W * 0.85, H * 0.15, 60, W * 0.85, H * 0.15, 600);
grad.addColorStop(0, "rgba(196, 122, 46, 0.35)");
grad.addColorStop(1, "rgba(196, 122, 46, 0)");
ctx.fillStyle = grad;
ctx.fillRect(0, 0, W, H);

// Logo mark — rounded square with three lines + amber dot
const markX = 80;
const markY = 80;
const markS = 96;
ctx.fillStyle = "#F6F5F3";
const r = 22;
ctx.beginPath();
ctx.moveTo(markX + r, markY);
ctx.arcTo(markX + markS, markY, markX + markS, markY + markS, r);
ctx.arcTo(markX + markS, markY + markS, markX, markY + markS, r);
ctx.arcTo(markX, markY + markS, markX, markY, r);
ctx.arcTo(markX, markY, markX + markS, markY, r);
ctx.closePath();
ctx.fill();

ctx.strokeStyle = "#2B4B6F";
ctx.lineCap = "round";
ctx.lineWidth = 7;
const lineX = markX + 22;
ctx.beginPath();
ctx.moveTo(lineX, markY + 32);
ctx.lineTo(lineX + 52, markY + 32);
ctx.moveTo(lineX, markY + 50);
ctx.lineTo(lineX + 36, markY + 50);
ctx.moveTo(lineX, markY + 68);
ctx.lineTo(lineX + 24, markY + 68);
ctx.stroke();

// Wordmark next to mark
ctx.fillStyle = "#F6F5F3";
ctx.font = "700 52px 'DM Sans', sans-serif";
ctx.textBaseline = "middle";
ctx.fillText("CourseAI", markX + markS + 24, markY + markS / 2);

// Eyebrow pill
ctx.font = "500 22px 'Inter', sans-serif";
const eyebrow = "PRIVATE BETA · JUNE 30, 2026";
const ebPad = 20;
const ebW = ctx.measureText(eyebrow).width + ebPad * 2;
const ebH = 44;
const ebX = 80;
const ebY = 240;
ctx.fillStyle = "rgba(196, 122, 46, 0.18)";
const ebR = ebH / 2;
ctx.beginPath();
ctx.moveTo(ebX + ebR, ebY);
ctx.arcTo(ebX + ebW, ebY, ebX + ebW, ebY + ebH, ebR);
ctx.arcTo(ebX + ebW, ebY + ebH, ebX, ebY + ebH, ebR);
ctx.arcTo(ebX, ebY + ebH, ebX, ebY, ebR);
ctx.arcTo(ebX, ebY, ebX + ebW, ebY, ebR);
ctx.closePath();
ctx.fill();
ctx.fillStyle = "#E8B57F";
ctx.textBaseline = "middle";
ctx.fillText(eyebrow, ebX + ebPad, ebY + ebH / 2);

// Headline
ctx.fillStyle = "#F6F5F3";
ctx.font = "700 72px 'DM Sans', sans-serif";
ctx.textBaseline = "top";
const headline = [
  "Compliance training,",
  "built in an afternoon.",
];
headline.forEach((line, i) => {
  ctx.fillText(line, 80, 320 + i * 84);
});

// Sub
ctx.fillStyle = "#D8D5D0";
ctx.font = "400 28px 'Inter', sans-serif";
ctx.fillText(
  "Describe the policy. Export SCORM 1.2 to your LMS.",
  80,
  500,
);

// SCORM badge bottom-right
const bX = 880;
const bY = 540;
const bW = 240;
const bH = 56;
const bR = 12;
ctx.fillStyle = "#F6F5F3";
ctx.beginPath();
ctx.moveTo(bX + bR, bY);
ctx.arcTo(bX + bW, bY, bX + bW, bY + bH, bR);
ctx.arcTo(bX + bW, bY + bH, bX, bY + bH, bR);
ctx.arcTo(bX, bY + bH, bX, bY, bR);
ctx.arcTo(bX, bY, bX + bW, bY, bR);
ctx.closePath();
ctx.fill();
ctx.fillStyle = "#8FCFA1";
ctx.beginPath();
ctx.arc(bX + 22, bY + bH / 2, 7, 0, Math.PI * 2);
ctx.fill();
ctx.fillStyle = "#2B4B6F";
ctx.font = "600 20px 'DM Sans', sans-serif";
ctx.textBaseline = "middle";
ctx.fillText("SCORM 1.2 verified", bX + 40, bY + bH / 2);

const out = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../public/og-image.png",
);
writeFileSync(out, canvas.toBuffer("image/png"));
console.log(`Wrote ${out}`);

// Run from the repository root with node --import tsx docs/sprints/evidence/SPRINT-0045/baseline.cjs
// Read-only diagnostic. No cloud adapters, artwork writes or fulfillment.
const assert = require("node:assert/strict");
const path = require("node:path");
const sharp = require("sharp");
const { layoutTreatment, renderLetteringSvg } = require(path.resolve("lib/upload/treatments.ts"));
const { artworkDimensions, WEDDING_ARTWORK_PRESETS } = require(path.resolve("lib/wedding/artwork-policy.ts"));

async function measureInk(canvas, treatment, text) {
  const layout = layoutTreatment(text, treatment, canvas);
  // Pad around the trim to reveal any glyph pixels the on-card viewport would clip.
  const pad = 150;
  const svg = renderLetteringSvg(layout, canvas);
  const full = svg.replace(/<svg [^>]*>/, '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    (canvas.width + pad * 2) + '" height="' + (canvas.height + pad * 2) +
    '" viewBox="-' + pad + ' -' + pad + ' ' + (canvas.width + pad * 2) + ' ' + (canvas.height + pad * 2) + '">');
  const { data, info } = await sharp(Buffer.from(full)).ensureAlpha().extractChannel(3)
    .raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 1);
  assert.equal(info.width, canvas.width + 2 * pad);
  let left = info.width, right = -1, top = info.height, bottom = -1;
  for (let i = 0; i < data.length; i++) {
    if (!data[i]) continue;
    const x = i % info.width, y = Math.floor(i / info.width);
    left = Math.min(x, left);
    top = Math.min(y, top);
    right = Math.max(x, right);
    bottom = Math.max(y, bottom);
  }
  assert.ok(right >= left && bottom >= top, "Missing lettering");
  return [left - pad, top - pad, info.width - right - pad - 1, info.height - bottom - pad - 1];
}

async function main() {
  const landscape = artworkDimensions("landscape");
  for (const [id, file] of Object.entries(WEDDING_ARTWORK_PRESETS)) {
    const {width, height} = await sharp(path.join("public", file)).metadata();
    const scale = Math.max(landscape.width / width, landscape.height / height);
    console.log(id, width + "x" + height, "portrait source at landscape fill", Math.round(300 / scale), "ppi");
  }
  let outside = 0, clipped = 0, cases = 0;
  for (const orientation of ["portrait", "landscape"]) {
    for (const style of ["classic-serif", "gentle-arch", "playful-stack"]) {
      for (const text of ["Thank you!", "THANK\nYOU", "HAPPY\nBIRTHDAY\nAVA", "ÉTÉ\nCHEZ\nNOUS"]) {
        const edges = await measureInk(artworkDimensions(orientation), style, text);
        const min = Math.min(...edges);
        cases++;
        if (min < 75) outside++;
        if (min < 0) clipped++;
        console.log(orientation, style, JSON.stringify(text), "L/T/R/B", edges.join("/"));
      }
    }
  }
  console.log({ cases, outside, clipped });
  if (process.argv.includes("--require-safe")) assert.equal(outside, 0);
}
main().catch(error => { console.error(error); process.exitCode = 1; });

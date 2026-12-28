import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EntryCardStep } from "../components/flow/EntryCardStep";
import { WeddingEntry } from "../components/wedding/WeddingLink";
import { CARD_PRESETS } from "../lib/card-presets";

Object.assign(globalThis, { React });
process.env.NEXT_PUBLIC_WEDDING_PORTAL_ENABLED = "true";

function gallery(initialOccasion?: string) {
  return renderToStaticMarkup(
    <EntryCardStep initialOccasion={initialOccasion} selectedDesign={null}
      showCustomCoverTile onSelectDesign={() => {}} onAcceptAndContinue={() => {}} />
  );
}

const banner = renderToStaticMarkup(<WeddingEntry />);
assert.match(banner, /href="\/thank-you"/);
assert.doesNotMatch(banner, /christmas/i);

const home = gallery();
const titles = (html: string) => Array.from(html.matchAll(/data-card-preview="presentation-only"[^>]*>\s*<img [^>]*alt="([^"]*)"/g), m => m[1]);
assert.deepEqual(titles(home).slice(0, 4), ["Wildflower Meadow", "Make a Wish", "A Quiet Cup", "Velvet Blossoms"]);
assert.match(home, /Create custom artwork/);
const christmas = gallery("christmas");
assert.match(christmas, /href="\/send\/group\/christmas-thank-you"/);
assert.equal(titles(christmas).length, CARD_PRESETS.filter(p => p.occasion === "Christmas & Holidays").length);
assert.deepEqual(titles(home).slice(-titles(christmas).length), titles(christmas));
assert.doesNotMatch(gallery("Thank You"), /The Heirloom Tree/);
console.log("PASS everyday covers, custom artwork, studio chooser and holiday entry");

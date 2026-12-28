import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MailedPrices, WeddingIntroduction, WEDDING_EXAMPLE_QUANTITY } from "../components/wedding/StudioExample";
import { entryProfile } from "../lib/wedding/profiles";

Object.assign(globalThis, { React });
const sampleSize = entryProfile("wedding").sampleSize;
assert.equal(sampleSize, 100);
assert.equal(WEDDING_EXAMPLE_QUANTITY, 5);
const intro = renderToStaticMarkup(<WeddingIntroduction />);
assert.match(intro, /5 cards for \$45\.00/);
assert.match(intro, /U\.S\. mailing and tax/);
const rates = renderToStaticMarkup(<MailedPrices profile="wedding" quantity={sampleSize} />);
assert.match(rates, /\$7 for each additional card/);
assert.doesNotMatch(intro + rates, /\$710/);
assert.match(renderToStaticMarkup(<MailedPrices profile="kids" quantity={12} />), /\$94\.00/);
assert.match(renderToStaticMarkup(<MailedPrices profile="corporate" quantity={5} />), /\$45\.00/);
console.log("PASS five-card wedding introduction, independent sample size and other studios");

// Called by the local 0043 walkthrough. Mock only artwork IO, never a hosted project.
const assert = require("node:assert/strict");
const fs = require("node:fs");
module.exports = async function checkPicker(page) {
  assert.equal(new URL(page.url()).hostname, "127.0.0.1");
  const input = page.locator(".wed-file-picker input").first();
  const jpeg = fs.readFileSync("public/wedding/hero-wedding-photo.jpg");
  const assetId = "art_" + "a".repeat(64);
  const url = "/api/wedding/artwork?id=" + assetId;
  let posts = 0;
  await page.route("**/api/wedding/artwork?*", async route => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({contentType:"image/jpeg", body:jpeg});
    posts++;
    assert.ok(req.postDataBuffer().includes(jpeg));
    return route.fulfill({json:{assetId, url}});
  });

  await page.getByRole("button", {name:"Edit saved front"}).click();
  const fit = page.getByLabel("Fit", {exact:true});
  await fit.selectOption("cover");
  const zoom = page.getByRole("slider", {name:"Zoom"});
  await zoom.fill("1.25");
  const image = page.locator(".wed-live-front img").first();
  const original = await image.getAttribute("src");
  await input.setInputFiles({name:"test.HEIF", mimeType:"application/octet-stream", buffer:Buffer.from("invalid")});
  const prompt = page.getByText(/Save a JPEG copy/).first();
  await prompt.waitFor();
  assert.equal(posts, 0);
  assert.equal(await image.getAttribute("src"), original);
  assert.equal(await zoom.inputValue(), "1.25");
  await input.setInputFiles({name:"converted.HEIC", mimeType:"image/jpeg", buffer:jpeg});
  await page.locator('.wed-live-front img[src*="art_"]').first().waitFor();
  assert.equal(await fit.inputValue(), "contain");
  assert.equal(posts, 1);
  await input.setInputFiles({name:"test.heic", mimeType:"image/heic", buffer:Buffer.from("invalid")});
  await prompt.waitFor();
  assert.equal(posts, 1);
  await page.getByRole("button", {name:/Cancel (edit|change)/i}).first().click();
};

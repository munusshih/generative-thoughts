import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { createMetImageInterlude } from "../server/met-image.mjs";
import { createImageSession } from "../dist/studio/image-session.js";

const png = await sharp(Buffer.from([0, 64, 128, 255]), {
  raw: { width: 2, height: 2, channels: 1 },
}).png().toBuffer();

function artwork(id, overrides = {}) {
  return {
    objectID: id,
    title: `Garden ${id}`,
    isPublicDomain: true,
    primaryImageSmall: `https://images.metmuseum.org/garden-${id}-small.jpg`,
    primaryImage: `https://images.metmuseum.org/garden-${id}.jpg`,
    ...overrides,
  };
}

function metFixture(objects, { highlightIds = objects.map((o) => o.objectID) } = {}) {
  const downloads = [];
  const fetchFn = async (input) => {
    const url = new URL(input);
    if (url.hostname === "images.metmuseum.org") {
      downloads.push(url.href);
      return new Response(png);
    }
    if (url.pathname.endsWith("/search")) {
      return Response.json({ objectIDs: url.searchParams.has("isHighlight")
        ? highlightIds : objects.map((o) => o.objectID) });
    }
    const object = objects.find((o) => o.objectID === Number(url.pathname.split("/").pop()));
    return object ? Response.json(object) : new Response("missing", { status: 404 });
  };
  return { fetchFn, downloads };
}

test("regeneration selects a different ranked artwork instead of downloading the same image", async () => {
  const fixture = metFixture([artwork(1), artwork(2)]);
  const original = await createMetImageInterlude({ title: "Garden", text: "garden", ...fixture });
  const regenerated = await createMetImageInterlude({ title: "Garden", text: "garden", previousImage: original, ...fixture });
  assert.equal(original.objectId, 1);
  assert.equal(regenerated.objectId, 2);
  assert.deepEqual(fixture.downloads, [artwork(1).primaryImageSmall, artwork(2).primaryImageSmall]);
});

test("excluding the sole highlighted image expands the search to other artworks", async () => {
  const fixture = metFixture([artwork(1), artwork(2)], { highlightIds: [1] });
  const result = await createMetImageInterlude({ title: "Garden", previousImage: { objectId: 1 }, ...fixture });
  assert.equal(result.objectId, 2);
});

test("duplicate image URLs are excluded even under a different object ID", async () => {
  const fixture = metFixture([artwork(2, { primaryImage: artwork(1).primaryImage }), artwork(3)]);
  const result = await createMetImageInterlude({ title: "Garden", previousImage: { objectId: 1, imageUrl: artwork(1).primaryImage }, ...fixture });
  assert.equal(result.objectId, 3);
});

test("no alternative produces a clear error and never redownloads the current image", async () => {
  const fixture = metFixture([artwork(1)]);
  await assert.rejects(createMetImageInterlude({ title: "Garden", previousImage: { objectId: "1" }, ...fixture }), /No different.*current image has been kept/);
  assert.deepEqual(fixture.downloads, []);
});

test("image session sends the current image and preserves it when no replacement is found", async () => {
  const oldFetch = globalThis.fetch;
  const imageInterlude = { objectId: 1, imageUrl: artwork(1).primaryImage };
  const analysis = { synthesis: { reflection: "A reading" }, imageInterlude };
  const state = { text: "Garden", title: "Garden", revision: 1, contextVersion: 1, id: "a", updatedAt: "now", machineAnalysis: analysis };
  let progressHidden = false;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/image-interlude");
    assert.deepEqual(JSON.parse(options.body).previousImage, imageInterlude);
    return Response.json({ imageInterlude: null, warning: "No different image found." });
  };
  try {
    const session = createImageSession({ state, saveNow: async () => true, reuseStoredAnalysis: async () => analysis,
      showProgress() {}, hideProgress() { progressHidden = true; }, refreshPreview() { assert.fail("Must not replace image"); } });
    await assert.rejects(session.generate(), /No different image/);
    assert.equal(state.machineAnalysis, analysis);
    assert.equal(state.machineAnalysis.imageInterlude, imageInterlude);
    assert.equal(progressHidden, true);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("removing an image saves an explicit null, keeps the analysis, and refreshes the preview", async () => {
  const oldFetch = globalThis.fetch;
  const analysis = { synthesis: { reflection: "A reading" }, embedding: [0.1], trace: { model: "gpt-oss:20b" }, imageInterlude: { objectId: 1 } };
  const state = { text: "Garden", revision: 1, contextVersion: 1, id: "a", updatedAt: "now", machineAnalysis: analysis };
  let refreshes = 0;
  let hidden = false;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "/api/analysis/image");
    assert.deepEqual(JSON.parse(options.body), { id: "a", sourceUpdatedAt: "now", imageInterlude: null });
    return Response.json({ ...analysis, imageInterlude: null });
  };
  try {
    const session = createImageSession({ state, saveNow: async () => true, showProgress() {}, hideProgress() { hidden = true; }, refreshPreview() { refreshes++; } });
    await session.remove();
    assert.equal(state.machineAnalysis.imageInterlude, null);
    assert.deepEqual(state.machineAnalysis.synthesis, analysis.synthesis);
    assert.deepEqual(state.machineAnalysis.embedding, analysis.embedding);
    assert.deepEqual(state.machineAnalysis.trace, analysis.trace);
    assert.equal(refreshes, 1);
    assert.equal(hidden, true);
  } finally { globalThis.fetch = oldFetch; }
});

test("failed image removal preserves the saved image", async () => {
  const oldFetch = globalThis.fetch;
  const analysis = { imageInterlude: { objectId: 1 } };
  const state = { text: "Garden", revision: 1, contextVersion: 1, id: "a", machineAnalysis: analysis };
  globalThis.fetch = async () => Response.json({ message: "The writing changed." }, { status: 409 });
  try {
    const session = createImageSession({ state, saveNow: async () => true, showProgress() {}, hideProgress() {}, refreshPreview() { assert.fail("Should not refresh on failure"); } });
    await assert.rejects(session.remove(), /writing changed/);
    assert.equal(state.machineAnalysis, analysis);
  } finally { globalThis.fetch = oldFetch; }
});

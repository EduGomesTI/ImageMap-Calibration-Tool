const test = require("node:test");
const assert = require("node:assert/strict");

const measurements = require("../static/calibration_measurements.js");

function legacyBiasedMean(pixels) {
  let selected = pixels.filter((pixel) => Math.max(pixel[0], pixel[1], pixel[2]) < 254);
  if (selected.length < Math.max(8, Math.floor(pixels.length / 4))) {
    selected = pixels;
  }
  return [0, 1, 2].map((channel) => {
    const values = selected.map((pixel) => pixel[channel]).sort((left, right) => left - right);
    const trim = Math.max(1, Math.round(values.length * 0.12));
    const kept = values.length > 2 * trim ? values.slice(trim, values.length - trim) : values;
    return kept.reduce((sum, value) => sum + value, 0) / kept.length;
  });
}

function makeImage(width, height, fill) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const color = fill(x, y);
      const offset = 4 * (y * width + x);
      data[offset] = color[0];
      data[offset + 1] = color[1];
      data[offset + 2] = color[2];
      data[offset + 3] = color.length > 3 ? color[3] : 255;
    }
  }
  return data;
}

const glyphs = {
  "0": ["111", "101", "101", "101", "111"],
  "4": ["101", "101", "111", "001", "001"],
  "7": ["111", "001", "010", "010", "010"],
  "8": ["111", "101", "111", "101", "111"]
};

function makeSheetIdentityFixture(expected, observed) {
  const patches = [];
  const blocks = [];
  for (let digitIndex = 0; digitIndex < observed.length; digitIndex += 1) {
    const cells = [];
    for (let row = 0; row < 5; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        const patchIndex = patches.length;
        const dark = glyphs[observed[digitIndex]][row][column] === "1";
        patches.push({ rgb: dark ? [0.1, 0.1, 0.1] : [0.9, 0.9, 0.9] });
        cells.push({ patch_index: patchIndex, row, column });
      }
    }
    blocks.push({ letter: expected[digitIndex], cells });
  }
  return {
    patches,
    sheet: {
      sheet_uid: expected,
      sheet_uid_code: {
        uid: expected,
        encoding: "corner_letters4_swatch_grid_3x5",
        letter_polarity: "dark",
        blocks
      }
    }
  };
}

test("color-neutral trimming does not make a highlighted white patch darker than black", () => {
  const whitePixels = Array.from({ length: 70 }, () => [255, 255, 255])
    .concat(Array.from({ length: 30 }, () => [40, 40, 40]));
  const blackPixels = Array.from({ length: 100 }, () => [100, 100, 100]);

  assert.ok(legacyBiasedMean(whitePixels)[0] < legacyBiasedMean(blackPixels)[0], "legacy filter reproduces the inversion");
  assert.ok(measurements.robustTrimmedMean(whitePixels)[0] > measurements.robustTrimmedMean(blackPixels)[0]);
});

test("aligned-photo measurement ignores transparent warp pixels", () => {
  const data = makeImage(10, 10, (x, y) => x < 3 && y < 3 ? [0, 0, 0, 0] : [220, 30, 20, 255]);
  const result = measurements.measureAlignedPhoto({
    atlas: {
      calibrationType: "top_surface",
      sourceSize: { width: 10, height: 10 },
      materials: [{ slot: 1, name: "Red" }],
      metadata: { calibration_sheet: { patches: [{ id: "pure-red", x: 0, y: 0, width: 10, height: 10, stack: [1, 1] }] } }
    },
    imageData: data,
    width: 10,
    height: 10
  });

  assert.equal(result.patches[0].hex, "#dc1e14");
  assert.equal(result.patches[0].valid_pixel_count, 91);
  assert.equal(result.patches[0].discarded_transparent_pixels, 9);
});

test("atlas rectangles are scaled into aligned-photo coordinates", () => {
  const data = makeImage(200, 100, (x, y) => x >= 20 && x < 60 && y >= 20 && y < 60 ? [15, 25, 240, 255] : [255, 255, 255, 255]);
  const result = measurements.measureAlignedPhoto({
    atlas: {
      calibrationType: "top_surface",
      sourceSize: { width: 100, height: 50 },
      materials: [{ slot: 3, name: "Blue" }],
      metadata: { calibration_sheet: { patches: [{ id: "blue", x: 10, y: 10, width: 20, height: 20, stack: [3, 3] }] } }
    },
    imageData: data,
    width: 200,
    height: 100
  });

  assert.deepEqual(result.patches[0].sample_rect, { x: 20, y: 20, width: 40, height: 40 });
  assert.equal(result.patches[0].hex, "#0f19f0");
  assert.deepEqual(result.coordinate_transform, { scale_x: 2, scale_y: 2, offset_x: 0, offset_y: 0 });
});

test("semantic diagnostics detect inverted white and black pure samples", () => {
  const warnings = measurements.semanticWarnings([
    { is_pure_filament: true, expected_slot: 1, rgb: [0.2, 0.2, 0.2] },
    { is_pure_filament: true, expected_slot: 2, rgb: [0.6, 0.6, 0.6] },
    { is_pure_filament: true, expected_slot: 3, rgb: [0.1, 0.2, 0.8] }
  ], {
    materials: [
      { slot: 1, name: "White" },
      { slot: 2, name: "Black" },
      { slot: 3, name: "Blue" }
    ]
  });

  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /White luminance/);
});

test("sheet identity validation accepts the matching printed swatch code", () => {
  const fixture = makeSheetIdentityFixture("4077", "4077");
  const validation = measurements.assertSheetIdentity(fixture.patches, fixture.sheet);

  assert.equal(validation.confident, true);
  assert.equal(validation.observed, "4077");
  assert.equal(validation.match, true);
});

test("sheet identity validation blocks a confidently decoded different print", () => {
  const fixture = makeSheetIdentityFixture("4077", "0778");

  assert.throws(
    () => measurements.assertSheetIdentity(fixture.patches, fixture.sheet),
    (error) => error.code === "CALIBRATION_SHEET_UID_MISMATCH"
      && /sheet 0778/.test(error.message)
      && /atlas is sheet 4077/.test(error.message)
  );
});

test("sheet identity validation does not reject an unreadable low-contrast code", () => {
  const fixture = makeSheetIdentityFixture("4077", "4077");
  fixture.patches.forEach((patch) => { patch.rgb = [0.5, 0.5, 0.5]; });
  const validation = measurements.assertSheetIdentity(fixture.patches, fixture.sheet);

  assert.equal(validation.confident, false);
  assert.equal(validation.match, null);
});

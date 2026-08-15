const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const bundle = fs.readFileSync(path.join(root, "static", "app.bundle.js"), "utf8");
const html = fs.readFileSync(path.join(root, "static", "index.html"), "utf8");

test("calibration bundle delegates aligned-photo sampling to the tested measurement module", () => {
  assert.match(bundle, /CalibrationMeasurements.*measureAlignedPhoto/);
  assert.match(bundle, /CalibrationMeasurements\.publishPair\(e,o\)/);
  assert.match(bundle, /CalibrationMeasurements\.publishPair\(e,a\)/);
});

test("an explicit invalid Atlas selection cannot fall back to the print photo loader", () => {
  assert.match(bundle, /const u="photo"===a\?i\[0\]:a\?null:i\.find/);
  assert.doesNotMatch(bundle, /const u="photo"===a\?i\[0\]:i\.find/);
});

test("measurement module loads before the application bundle", () => {
  assert.ok(html.indexOf('src="calibration_measurements.js"') < html.indexOf('src="app.bundle.js"'));
});

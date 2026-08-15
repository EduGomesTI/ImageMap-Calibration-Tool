(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.CalibrationMeasurements = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const debugEntries = new Map();
  const overlayColors = ["#00e7ff", "#ff5cc8", "#ffd54a", "#57f287", "#ff7b54", "#b986ff"];
  const swatch3x5Glyphs = {
    "0": ["111", "101", "101", "101", "111"],
    "1": ["010", "110", "010", "010", "111"],
    "2": ["111", "001", "111", "100", "111"],
    "3": ["111", "001", "111", "001", "111"],
    "4": ["101", "101", "111", "001", "001"],
    "5": ["111", "100", "111", "001", "111"],
    "6": ["111", "100", "111", "101", "111"],
    "7": ["111", "001", "010", "010", "010"],
    "8": ["111", "101", "111", "101", "111"]
  };

  function numberOr(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function normalizeRect(rect) {
    if (!rect) {
      return null;
    }
    return {
      x: numberOr(rect.x, 0),
      y: numberOr(rect.y, 0),
      width: Math.max(1, numberOr(rect.width, 1)),
      height: Math.max(1, numberOr(rect.height, 1))
    };
  }

  function scaleRect(rect, sourceSize, targetSize) {
    const value = normalizeRect(rect);
    if (!value) {
      return null;
    }
    const sourceWidth = Math.max(1, numberOr(sourceSize && sourceSize.width, targetSize && targetSize.width));
    const sourceHeight = Math.max(1, numberOr(sourceSize && sourceSize.height, targetSize && targetSize.height));
    const targetWidth = Math.max(1, numberOr(targetSize && targetSize.width, sourceWidth));
    const targetHeight = Math.max(1, numberOr(targetSize && targetSize.height, sourceHeight));
    return {
      x: value.x * targetWidth / sourceWidth,
      y: value.y * targetHeight / sourceHeight,
      width: value.width * targetWidth / sourceWidth,
      height: value.height * targetHeight / sourceHeight
    };
  }

  function clampRect(rect, width, height) {
    const value = normalizeRect(rect);
    const x0 = Math.max(0, Math.min(width - 1, Math.floor(value.x)));
    const y0 = Math.max(0, Math.min(height - 1, Math.floor(value.y)));
    return {
      x0,
      y0,
      x1: Math.max(x0 + 1, Math.min(width, Math.ceil(value.x + value.width))),
      y1: Math.max(y0 + 1, Math.min(height, Math.ceil(value.y + value.height)))
    };
  }

  function rgbToHex(rgb) {
    return `#${(rgb || [0, 0, 0])
      .slice(0, 3)
      .map((value) => Math.max(0, Math.min(255, Math.round(Number(value) || 0))))
      .map((value) => value.toString(16).padStart(2, "0"))
      .join("")}`;
  }

  function robustTrimmedMean(pixels, fallback) {
    if (!Array.isArray(pixels) || !pixels.length) {
      return Array.isArray(fallback) ? fallback.slice(0, 3) : [128, 128, 128];
    }
    if (pixels.length < 12) {
      return [0, 1, 2].map((channel) => {
        const values = pixels.map((pixel) => pixel[channel]).sort((left, right) => left - right);
        return values[Math.floor(values.length / 2)] || 0;
      });
    }
    return [0, 1, 2].map((channel) => {
      const values = pixels.map((pixel) => pixel[channel]).sort((left, right) => left - right);
      const trim = Math.max(1, Math.round(values.length * 0.12));
      const kept = values.length > 2 * trim ? values.slice(trim, values.length - trim) : values;
      return kept.reduce((sum, value) => sum + value, 0) / Math.max(1, kept.length);
    });
  }

  function sampleOpaquePixels(data, width, height, rect) {
    const bounds = clampRect(rect, width, height);
    const pixels = [];
    let discardedTransparentPixels = 0;
    for (let y = bounds.y0; y < bounds.y1; y += 1) {
      for (let x = bounds.x0; x < bounds.x1; x += 1) {
        const offset = 4 * (y * width + x);
        if ((data[offset + 3] || 0) < 128) {
          discardedTransparentPixels += 1;
          continue;
        }
        pixels.push([data[offset], data[offset + 1], data[offset + 2]]);
      }
    }
    return { pixels, discardedTransparentPixels };
  }

  function pointInRect(x, y, rect) {
    return rect && x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
  }

  function measureBackground(data, width, height, excludedRects) {
    let pixels = [];
    const stride = Math.max(1, Math.floor(Math.max(width, height) / 900));
    for (let y = 0; y < height; y += stride) {
      for (let x = 0; x < width; x += stride) {
        if (excludedRects.some((rect) => pointInRect(x, y, rect))) {
          continue;
        }
        const offset = 4 * (y * width + x);
        if ((data[offset + 3] || 0) >= 128) {
          pixels.push([data[offset], data[offset + 1], data[offset + 2]]);
        }
      }
    }
    if (pixels.length < 64) {
      pixels = [];
      const borderX = Math.max(1, Math.floor(width / 20));
      const borderY = Math.max(1, Math.floor(height / 20));
      for (let y = 0; y < height; y += stride) {
        for (let x = 0; x < width; x += stride) {
          if (x >= borderX && x < width - borderX && y >= borderY && y < height - borderY) {
            continue;
          }
          const offset = 4 * (y * width + x);
          if ((data[offset + 3] || 0) >= 128) {
            pixels.push([data[offset], data[offset + 1], data[offset + 2]]);
          }
        }
      }
    }
    return robustTrimmedMean(pixels, [255, 255, 255]);
  }

  function rectText(rect) {
    const value = normalizeRect(rect);
    if (!value) {
      return "-";
    }
    return `${formatNumber(value.x)}, ${formatNumber(value.y)}, ${formatNumber(value.width)}, ${formatNumber(value.height)}`;
  }

  function formatNumber(value) {
    const rounded = Math.round(Number(value) * 1000) / 1000;
    return Number.isFinite(rounded) ? String(rounded) : "-";
  }

  function materialMap(materials) {
    const map = new Map();
    (Array.isArray(materials) ? materials : []).forEach((material, index) => {
      [material && material.slot, material && material.filament_id, index + 1].forEach((slot) => {
        const normalized = Math.floor(Number(slot) || 0);
        if (normalized >= 1 && !map.has(normalized)) {
          map.set(normalized, material || {});
        }
      });
    });
    return map;
  }

  function pureSlotForPatch(patch, calibrationType) {
    if (!patch) {
      return null;
    }
    if (calibrationType === "side_surface") {
      const active = (Array.isArray(patch.raw_offsets) ? patch.raw_offsets : [])
        .map((value, index) => ({ value: Math.round(Number(value) || 0), slot: index + 1 }))
        .filter((item) => item.value > 0);
      return active.length === 1 && active[0].value === 255 ? active[0].slot : null;
    }
    const stack = Array.isArray(patch.stack) ? patch.stack : [];
    if (!stack.length) {
      return null;
    }
    const slot = Math.floor(Number(stack[0]) || 0);
    return slot >= 1 && stack.every((value) => Math.floor(Number(value) || 0) === slot) ? slot : null;
  }

  function recipeText(patch, calibrationType) {
    const recipe = calibrationType === "side_surface" ? patch && patch.raw_offsets : patch && patch.stack;
    return Array.isArray(recipe) ? `[${recipe.join(", ")}]` : "-";
  }

  function luminance(rgb) {
    return 0.2126 * numberOr(rgb && rgb[0], 0)
      + 0.7152 * numberOr(rgb && rgb[1], 0)
      + 0.0722 * numberOr(rgb && rgb[2], 0);
  }

  function twoClusterThreshold(values) {
    if (!Array.isArray(values) || values.length < 2) {
      return null;
    }
    let low = Math.min(...values);
    let high = Math.max(...values);
    if (!Number.isFinite(low) || !Number.isFinite(high) || high - low < 0.04) {
      return null;
    }
    for (let iteration = 0; iteration < 12; iteration += 1) {
      const lowValues = [];
      const highValues = [];
      values.forEach((value) => {
        (Math.abs(value - low) <= Math.abs(value - high) ? lowValues : highValues).push(value);
      });
      if (!lowValues.length || !highValues.length) {
        return null;
      }
      low = lowValues.reduce((sum, value) => sum + value, 0) / lowValues.length;
      high = highValues.reduce((sum, value) => sum + value, 0) / highValues.length;
    }
    return { threshold: (low + high) / 2, contrast: high - low };
  }

  function glyphDistance(rows, glyph) {
    let distance = 0;
    for (let row = 0; row < 5; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        if ((rows[row] && rows[row][column]) !== glyph[row][column]) {
          distance += 1;
        }
      }
    }
    return distance;
  }

  function decodeSwatch3x5Block(block, measuredPatches, lightPolarity) {
    const cells = Array.isArray(block && block.cells) ? block.cells : [];
    if (cells.length !== 15) {
      return null;
    }
    const samples = cells.map((cell) => {
      const patch = measuredPatches[Math.max(0, Math.floor(numberOr(cell.patch_index, -1)))];
      return {
        row: Math.floor(numberOr(cell.row, -1)),
        column: Math.floor(numberOr(cell.column, -1)),
        value: patch && Array.isArray(patch.rgb) ? luminance(patch.rgb) : NaN
      };
    });
    if (samples.some((sample) => sample.row < 0 || sample.row >= 5 || sample.column < 0 || sample.column >= 3 || !Number.isFinite(sample.value))) {
      return null;
    }
    const clustered = twoClusterThreshold(samples.map((sample) => sample.value));
    if (!clustered || clustered.contrast < 0.12) {
      return null;
    }
    const rows = Array.from({ length: 5 }, () => Array(3).fill("0"));
    samples.forEach((sample) => {
      const dark = sample.value <= clustered.threshold;
      rows[sample.row][sample.column] = (lightPolarity ? !dark : dark) ? "1" : "0";
    });
    let digit = null;
    let distance = Infinity;
    Object.entries(swatch3x5Glyphs).forEach(([candidate, glyph]) => {
      const candidateDistance = glyphDistance(rows, glyph);
      if (candidateDistance < distance) {
        digit = candidate;
        distance = candidateDistance;
      }
    });
    return {
      digit,
      distance,
      contrast: clustered.contrast,
      rows: rows.map((row) => row.join(""))
    };
  }

  function validateSheetIdentity(measuredPatches, sheet) {
    const code = sheet && sheet.sheet_uid_code;
    const blocks = Array.isArray(code && code.blocks) ? code.blocks : [];
    const expected = String(code && (code.uid || code.code) || sheet && sheet.sheet_uid || "").trim().toLowerCase();
    const encoding = String(code && code.encoding || "").toLowerCase();
    if (!expected || blocks.length !== expected.length || !encoding.includes("swatch_grid_3x5")) {
      return { supported: false, expected, observed: "", confident: false, match: null, blocks: [] };
    }
    const decodedBlocks = blocks.map((block) => decodeSwatch3x5Block(
      block,
      measuredPatches,
      String(code.letter_polarity || "dark").toLowerCase() === "light"
    ));
    const maxGlyphDistance = Math.max(0, Math.floor(numberOr(code.max_glyph_distance, 1)));
    const confident = decodedBlocks.every((block) => block && block.distance <= maxGlyphDistance);
    const observed = confident ? decodedBlocks.map((block) => block.digit).join("") : "";
    return {
      supported: true,
      expected,
      observed,
      confident,
      match: confident ? observed === expected : null,
      blocks: decodedBlocks
    };
  }

  function assertSheetIdentity(measuredPatches, sheet) {
    const validation = validateSheetIdentity(measuredPatches, sheet);
    if (validation.confident && validation.match === false) {
      const error = new Error(`Print photo is sheet ${validation.observed}, but the loaded atlas is sheet ${validation.expected}. Load atlas ${validation.observed} or photograph the print made from atlas ${validation.expected}. Calibration stopped before saving incorrect colors.`);
      error.code = "CALIBRATION_SHEET_UID_MISMATCH";
      error.sheet_uid_validation = validation;
      throw error;
    }
    return validation;
  }

  function semanticWarnings(patches, atlas) {
    const materials = Array.isArray(atlas && atlas.materials) ? atlas.materials : [];
    const bySlot = materialMap(materials);
    const samplesBySlot = new Map();
    (patches || []).forEach((patch) => {
      if (!patch.is_pure_filament || !patch.expected_slot || !Array.isArray(patch.rgb)) {
        return;
      }
      if (!samplesBySlot.has(patch.expected_slot)) {
        samplesBySlot.set(patch.expected_slot, []);
      }
      samplesBySlot.get(patch.expected_slot).push(patch.rgb.map((value) => Number(value) * 255));
    });
    const averages = new Map();
    samplesBySlot.forEach((samples, slot) => averages.set(slot, robustTrimmedMean(samples, [128, 128, 128])));
    const roleSlot = (role) => {
      for (const [slot, material] of bySlot.entries()) {
        if (String(material.name || material.role || "").toLowerCase().includes(role)) {
          return slot;
        }
      }
      return null;
    };
    const warnings = [];
    const white = averages.get(roleSlot("white"));
    const black = averages.get(roleSlot("black"));
    const luminance = (rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    if (white && black && luminance(white) <= luminance(black)) {
      warnings.push(`Pure White luminance (${luminance(white).toFixed(1)}) is not above Pure Black (${luminance(black).toFixed(1)}). Inspect the highlighted sample regions.`);
    }
    const blue = averages.get(roleSlot("blue"));
    if (blue && blue[2] <= Math.max(blue[0], blue[1])) {
      warnings.push(`Pure Blue does not have a dominant blue channel (${rgbToHex(blue)}). Inspect its highlighted sample regions.`);
    }
    return warnings;
  }

  function measureAlignedPhoto(options) {
    const atlas = options && options.atlas;
    const data = options && options.imageData;
    const width = Math.max(1, Math.floor(numberOr(options && options.width, 0)));
    const height = Math.max(1, Math.floor(numberOr(options && options.height, 0)));
    if (!atlas || !data || data.length < width * height * 4) {
      throw new Error("Aligned photo measurement requires a complete RGBA image and atlas metadata.");
    }
    const metadata = atlas.metadata || {};
    const sheet = metadata.calibration_sheet || {};
    const patches = Array.isArray(sheet.patches) ? sheet.patches : [];
    if (!patches.length) {
      throw new Error("The atlas does not contain calibration patches to measure.");
    }
    const sourceSize = atlas.sourceSize || metadata.image || { width, height };
    const targetSize = { width, height };
    const excludedRects = patches
      .map((patch) => scaleRect(patch, sourceSize, targetSize))
      .concat((Array.isArray(sheet.registration_reserved_rects) ? sheet.registration_reserved_rects : [])
        .map((rect) => scaleRect(rect, sourceSize, targetSize)))
      .filter(Boolean);
    const backgroundRgb = measureBackground(data, width, height, excludedRects);

    const measuredPatches = patches.map((patch, index) => {
      const atlasSampleRect = normalizeRect(patch.sample || patch.sample_rect || patch);
      const sampleRect = scaleRect(atlasSampleRect, sourceSize, targetSize);
      const sampled = sampleOpaquePixels(data, width, height, sampleRect);
      const rgb255 = robustTrimmedMean(sampled.pixels, backgroundRgb);
      const pureSlot = pureSlotForPatch(patch, atlas.calibrationType);
      const material = pureSlot ? materialMap(atlas.materials).get(pureSlot) || {} : {};
      return {
        index,
        id: patch.id || patch.label || `patch_${index}`,
        label: patch.label || "",
        validation: Boolean(patch.validation),
        recipe_id: patch.recipe_id || null,
        stack: Array.isArray(patch.stack) ? patch.stack.slice() : [],
        raw_offsets: Array.isArray(patch.raw_offsets) ? patch.raw_offsets.slice() : [],
        is_pure_filament: Boolean(pureSlot),
        expected_slot: pureSlot,
        expected_filament: pureSlot ? material.name || material.role || `Filament ${pureSlot}` : null,
        rgb: rgb255.map((value) => Math.round(Math.max(0, Math.min(255, value)) / 255 * 1e6) / 1e6),
        hex: rgbToHex(rgb255),
        atlas_sample_rect: atlasSampleRect,
        sample_rect: sampleRect,
        patch_rect: scaleRect(patch, sourceSize, targetSize),
        valid_pixel_count: sampled.pixels.length,
        discarded_transparent_pixels: sampled.discardedTransparentPixels
      };
    });
    const sheetUidValidation = assertSheetIdentity(measuredPatches, sheet);
    const result = {
      format: "browser_calibration_patch_measurements",
      version: 2,
      source_image: { width, height },
      atlas_coordinate_space: {
        width: Math.max(1, numberOr(sourceSize.width, width)),
        height: Math.max(1, numberOr(sourceSize.height, height))
      },
      coordinate_transform: {
        scale_x: width / Math.max(1, numberOr(sourceSize.width, width)),
        scale_y: height / Math.max(1, numberOr(sourceSize.height, height)),
        offset_x: 0,
        offset_y: 0
      },
      raw_photo_name: options.rawPhotoName || "",
      aligned_photo_name: options.alignedPhotoName || "",
      background: {
        rgb: backgroundRgb.map((value) => Math.round(value) / 255),
        hex: rgbToHex(backgroundRgb)
      },
      sheet_uid_validation: sheetUidValidation,
      patches: measuredPatches
    };
    result.semantic_warnings = semanticWarnings(measuredPatches, atlas);
    return result;
  }

  function buildDiagnosticRows(pair) {
    const atlas = pair && pair.atlas;
    const metadata = atlas && atlas.metadata ? atlas.metadata : {};
    const sheet = metadata.calibration_sheet || {};
    const patches = Array.isArray(sheet.patches) ? sheet.patches : [];
    const measured = pair && pair.patchMeasurements && Array.isArray(pair.patchMeasurements.patches)
      ? pair.patchMeasurements.patches
      : [];
    const measuredById = new Map();
    measured.forEach((entry, index) => {
      measuredById.set(index, entry);
      if (entry && entry.id) {
        measuredById.set(String(entry.id), entry);
      }
    });
    const materials = Array.isArray(atlas && atlas.materials) ? atlas.materials : [];
    const bySlot = materialMap(materials);

    return patches.map((patch, index) => {
      const measurement = measuredById.get(index) || measuredById.get(String(patch.id || "")) || {};
      const pureSlot = pureSlotForPatch(patch, atlas && atlas.calibrationType);
      const material = pureSlot ? bySlot.get(pureSlot) || {} : {};
      return {
        index,
        id: patch.id || patch.label || `patch_${index}`,
        atlasRect: normalizeRect(patch.sample || patch.sample_rect || patch),
        sampledRect: normalizeRect(measurement.sample_rect || patch.sample || patch.sample_rect || patch),
        patchRect: normalizeRect(patch),
        recipe: recipeText(patch, atlas && atlas.calibrationType),
        recipeId: patch.recipe_id || "",
        pure: Boolean(pureSlot),
        pureSlot,
        expected: pureSlot ? material.name || material.role || `Filament ${pureSlot}` : "mixed",
        expectedColor: pureSlot ? material.color || "" : "",
        measuredHex: measurement.hex || "",
        measuredRgb: Array.isArray(measurement.rgb) ? measurement.rgb.slice(0, 3) : [],
        validPixelCount: numberOr(measurement.valid_pixel_count, null),
        discardedTransparentPixels: numberOr(measurement.discarded_transparent_pixels, null),
        validation: Boolean(patch.validation)
      };
    });
  }

  function drawOverlay(canvas, sourceCanvas, rows) {
    canvas.width = sourceCanvas.width;
    canvas.height = sourceCanvas.height;
    const context = canvas.getContext("2d");
    context.drawImage(sourceCanvas, 0, 0);
    const scale = Math.max(1, Math.min(canvas.width, canvas.height) / 700);
    context.font = `${Math.max(8, Math.round(9 * scale))}px ui-monospace, monospace`;
    context.textBaseline = "bottom";

    rows.forEach((row) => {
      const rect = row.sampledRect;
      if (!rect) {
        return;
      }
      const color = row.pure ? overlayColors[(Math.max(1, row.pureSlot) - 1) % overlayColors.length] : "rgba(255, 90, 90, 0.72)";
      context.strokeStyle = color;
      context.lineWidth = row.pure ? 3 * scale : Math.max(1, scale);
      context.strokeRect(rect.x, rect.y, rect.width, rect.height);
      context.fillStyle = row.pure ? color : "rgba(255, 255, 255, 0.86)";
      context.fillText(`${row.index}:${row.id}`, rect.x + 2, rect.y - 2);
    });
  }

  function appendCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = value == null ? "-" : String(value);
    row.appendChild(cell);
  }

  function renderEntry(entry) {
    const article = document.createElement("article");
    article.className = "calibration-measurement-debug-entry";

    const heading = document.createElement("div");
    heading.className = "calibration-measurement-debug-heading";
    const title = document.createElement("strong");
    title.textContent = entry.label;
    const meta = document.createElement("span");
    meta.textContent = `${entry.rows.length} patches; ${entry.rows.filter((row) => row.pure).length} pure`;
    heading.append(title, meta);
    article.appendChild(heading);

    if (entry.warnings.length) {
      const warning = document.createElement("div");
      warning.className = "calibration-measurement-debug-warning";
      warning.textContent = entry.warnings.join(" ");
      article.appendChild(warning);
    }

    const overlay = document.createElement("canvas");
    overlay.className = "calibration-measurement-debug-overlay";
    drawOverlay(overlay, entry.canvas, entry.rows);
    article.appendChild(overlay);

    const pureGrid = document.createElement("div");
    pureGrid.className = "calibration-pure-patch-grid";
    entry.rows.filter((row) => row.pure).forEach((row) => {
      const card = document.createElement("div");
      card.className = "calibration-pure-patch-card";
      card.style.setProperty("--pure-patch-color", overlayColors[(Math.max(1, row.pureSlot) - 1) % overlayColors.length]);
      const name = document.createElement("strong");
      name.textContent = row.expected;
      const detail = document.createElement("span");
      detail.textContent = `patch ${row.index} (${row.id}) | measured ${row.measuredHex || "-"} | rect ${rectText(row.sampledRect)}`;
      card.append(name, detail);
      pureGrid.appendChild(card);
    });
    article.appendChild(pureGrid);

    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "All patch sampling coordinates";
    details.appendChild(summary);
    const tableWrap = document.createElement("div");
    tableWrap.className = "table-wrap calibration-measurement-debug-table-wrap";
    const table = document.createElement("table");
    const head = document.createElement("thead");
    head.innerHTML = "<tr><th>Patch</th><th>Atlas x,y,w,h</th><th>Photo x,y,w,h</th><th>Recipe / stack</th><th>Pure</th><th>Expected</th><th>Measured RGB</th><th>Opaque / transparent</th></tr>";
    table.appendChild(head);
    const body = document.createElement("tbody");
    entry.rows.forEach((item) => {
      const row = document.createElement("tr");
      row.className = item.pure ? "is-pure-patch" : "";
      appendCell(row, `${item.index}: ${item.id}`);
      appendCell(row, rectText(item.atlasRect));
      appendCell(row, rectText(item.sampledRect));
      appendCell(row, item.recipeId ? `${item.recipeId} ${item.recipe}` : item.recipe);
      appendCell(row, item.pure ? "yes" : "no");
      appendCell(row, item.expected);
      appendCell(row, item.measuredHex || "-");
      appendCell(row, item.validPixelCount == null ? "not recorded" : `${item.validPixelCount} / ${item.discardedTransparentPixels || 0}`);
      body.appendChild(row);
    });
    table.appendChild(body);
    tableWrap.appendChild(table);
    details.appendChild(tableWrap);
    article.appendChild(details);
    return article;
  }

  function renderDebugPanel() {
    if (typeof document === "undefined") {
      return;
    }
    const panel = document.getElementById("calibrateMeasurementDebugPanel");
    const body = document.getElementById("calibrateMeasurementDebugBody");
    const toggle = document.getElementById("calibrateMeasurementDebugToggle");
    if (!panel || !body || !toggle) {
      return;
    }
    panel.hidden = !toggle.checked || debugEntries.size === 0;
    body.replaceChildren();
    debugEntries.forEach((entry) => body.appendChild(renderEntry(entry)));
  }

  function publishPair(pair, alignedCanvas) {
    if (!pair || !alignedCanvas || !pair.patchMeasurements) {
      return;
    }
    const rows = buildDiagnosticRows(pair);
    const copy = document.createElement("canvas");
    copy.width = alignedCanvas.width;
    copy.height = alignedCanvas.height;
    copy.getContext("2d").drawImage(alignedCanvas, 0, 0);
    const key = String(pair.id || "pair");
    const label = `${pair.atlas && pair.atlas.fileName ? pair.atlas.fileName : key} + ${pair.rawPhotoFile && pair.rawPhotoFile.name ? pair.rawPhotoFile.name : "print photo"}`;
    const warnings = Array.isArray(pair.patchMeasurements.semantic_warnings) ? pair.patchMeasurements.semantic_warnings.slice() : [];
    debugEntries.set(key, { label, rows, canvas: copy, warnings });

    if (typeof console !== "undefined") {
      console.groupCollapsed(`[calibration-measurements] ${label}`);
      console.table(rows.map((row) => ({
        patch_index: row.index,
        patch_id: row.id,
        atlas_rect: rectText(row.atlasRect),
        aligned_photo_rect: rectText(row.sampledRect),
        recipe: row.recipe,
        pure_filament: row.pure,
        expected_filament: row.expected,
        sampled_rgb: row.measuredHex
      })));
      warnings.forEach((warning) => console.warn(`[calibration-measurements] ${warning}`));
      console.groupEnd();
    }
    renderDebugPanel();
  }

  function bindDebugToggle() {
    if (typeof document === "undefined") {
      return;
    }
    const toggle = document.getElementById("calibrateMeasurementDebugToggle");
    if (toggle && !toggle.dataset.bound) {
      toggle.dataset.bound = "true";
      toggle.addEventListener("change", renderDebugPanel);
    }
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", bindDebugToggle);
    } else {
      bindDebugToggle();
    }
  }

  return {
    buildDiagnosticRows,
    assertSheetIdentity,
    decodeSwatch3x5Block,
    measureAlignedPhoto,
    normalizeRect,
    publishPair,
    pureSlotForPatch,
    robustTrimmedMean,
    scaleRect,
    semanticWarnings,
    validateSheetIdentity,
    renderDebugPanel
  };
});

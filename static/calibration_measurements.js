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
    debugEntries.set(key, { label, rows, canvas: copy });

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
    normalizeRect,
    publishPair,
    pureSlotForPatch,
    renderDebugPanel
  };
});

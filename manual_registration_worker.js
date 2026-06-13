const DETECTION_MAX_SIDE = 1400;
const REGISTRATION_BARCODE_MARKER_MODULES = 7;
const REGISTRATION_BARCODE_IDS = { tl: 70, tr: 69, br: 17, bl: 94 };
const REGISTRATION_BARCODE_PATTERNS = {
  70: ["1111111", "1000011", "1100011", "1001101", "1101101", "1101111", "1111111"],
  69: ["1111111", "1000011", "1011001", "1010101", "1111101", "1011011", "1111111"],
  17: ["1111111", "1101001", "1000101", "1101111", "1011001", "1100001", "1111111"],
  94: ["1111111", "1111011", "1001001", "1101101", "1101111", "1001001", "1111111"]
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function normalizeHexColor(value) {
  if (typeof value !== "string") {
    return null;
  }
  const raw = value.trim();
  const short = raw.match(/^#?([0-9a-fA-F]{3})$/);
  if (short) {
    const s = short[1];
    return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`.toLowerCase();
  }
  const full = raw.match(/^#?([0-9a-fA-F]{6})$/);
  if (full) {
    return `#${full[1].toLowerCase()}`;
  }
  return null;
}

function hexToRgb(hex) {
  const normalized = normalizeHexColor(hex) || "#000000";
  return [
    parseInt(normalized.slice(1, 3), 16),
    parseInt(normalized.slice(3, 5), 16),
    parseInt(normalized.slice(5, 7), 16)
  ];
}

function rgbDistanceSq(a, b) {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

function rgbArrayToHex(rgb) {
  return `#${rgb.map((value) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0")).join("")}`;
}

function sortedPercentile(values, pct) {
  if (!values.length) {
    return 0;
  }
  const idx = clamp(Math.round((values.length - 1) * pct), 0, values.length - 1);
  return values[idx];
}

function medianRgb(samples) {
  if (!samples.length) {
    return null;
  }
  const channels = [[], [], []];
  samples.forEach((sample) => {
    channels[0].push(sample[0]);
    channels[1].push(sample[1]);
    channels[2].push(sample[2]);
  });
  return channels.map((channel) => {
    channel.sort((a, b) => a - b);
    return sortedPercentile(channel, 0.5);
  });
}

function distance(a, b) {
  const dx = (a && a.x || 0) - (b && b.x || 0);
  const dy = (a && a.y || 0) - (b && b.y || 0);
  return Math.sqrt(dx * dx + dy * dy);
}

function registrationBarcodePointIdForValue(value) {
  const normalized = Math.floor(Number(value));
  const match = Object.keys(REGISTRATION_BARCODE_IDS).find((id) => REGISTRATION_BARCODE_IDS[id] === normalized);
  return match || "";
}

function rotatedBarcodeModule(row, col, rotation) {
  const max = REGISTRATION_BARCODE_MARKER_MODULES - 1;
  if (rotation === 1) {
    return { row: max - col, col: row };
  }
  if (rotation === 2) {
    return { row: max - row, col: max - col };
  }
  if (rotation === 3) {
    return { row: col, col: max - row };
  }
  return { row, col };
}

function registrationBarcodeModuleIsForeground(value, row, col, rotation) {
  const rotated = rotatedBarcodeModule(row, col, rotation || 0);
  const pattern = REGISTRATION_BARCODE_PATTERNS[String(Math.floor(Number(value) || 0))] || REGISTRATION_BARCODE_PATTERNS[String(REGISTRATION_BARCODE_IDS.tl)];
  const patternRow = pattern && pattern[rotated.row] ? pattern[rotated.row] : "";
  return patternRow.charAt(rotated.col) === "1";
}

function registrationCornerMarkerModules(barcodeValue) {
  return Number.isFinite(Number(barcodeValue)) ? REGISTRATION_BARCODE_MARKER_MODULES : 7;
}

function registrationPatternIsForeground(kind, row, col, barcodeValue) {
  if (kind === "corner" && Number.isFinite(Number(barcodeValue))) {
    return registrationBarcodeModuleIsForeground(Number(barcodeValue), row, col, 0);
  }
  if (kind === "corner") {
    return row === 0 || row === 6 || col === 0 || col === 6 || (row >= 2 && row <= 4 && col >= 2 && col <= 4);
  }
  return row === 0 || row === 4 || col === 0 || col === 4 || (row === 2 && col === 2);
}

function foregroundProbability(rgb, fg, bg) {
  const dFg = rgbDistanceSq(rgb, fg);
  const dBg = rgbDistanceSq(rgb, bg);
  return clamp((dBg - dFg) / Math.max(1, dBg + dFg), -1, 1);
}

function sampleImageRgb(data, width, height, x, y) {
  const sx = clamp(Math.round(x), 0, width - 1);
  const sy = clamp(Math.round(y), 0, height - 1);
  const i = (sy * width + sx) * 4;
  return [data[i], data[i + 1], data[i + 2]];
}

function matrixMultiply3(a, b) {
  const out = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0]
  ];
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      out[r][c] = a[r][0] * b[0][c] + a[r][1] * b[1][c] + a[r][2] * b[2][c];
    }
  }
  return out;
}

function invertMatrix3(m) {
  const a = m[0][0];
  const b = m[0][1];
  const c = m[0][2];
  const d = m[1][0];
  const e = m[1][1];
  const f = m[1][2];
  const g = m[2][0];
  const h = m[2][1];
  const i = m[2][2];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-12) {
    return null;
  }
  const invDet = 1 / det;
  return [
    [(e * i - f * h) * invDet, (c * h - b * i) * invDet, (b * f - c * e) * invDet],
    [(f * g - d * i) * invDet, (a * i - c * g) * invDet, (c * d - a * f) * invDet],
    [(d * h - e * g) * invDet, (b * g - a * h) * invDet, (a * e - b * d) * invDet]
  ];
}

function projectPoint(h, x, y) {
  const den = h[2][0] * x + h[2][1] * y + h[2][2];
  if (Math.abs(den) < 1e-12) {
    return { x: 0, y: 0 };
  }
  return {
    x: (h[0][0] * x + h[0][1] * y + h[0][2]) / den,
    y: (h[1][0] * x + h[1][1] * y + h[1][2]) / den
  };
}

function normalizePoints(points) {
  const count = points.length || 1;
  const centroid = points.reduce((acc, point) => {
    acc.x += point.x;
    acc.y += point.y;
    return acc;
  }, { x: 0, y: 0 });
  centroid.x /= count;
  centroid.y /= count;
  const avgDist = points.reduce((sum, point) => {
    const dx = point.x - centroid.x;
    const dy = point.y - centroid.y;
    return sum + Math.sqrt(dx * dx + dy * dy);
  }, 0) / count;
  const scale = avgDist > 1e-9 ? Math.SQRT2 / avgDist : 1;
  const transform = [
    [scale, 0, -scale * centroid.x],
    [0, scale, -scale * centroid.y],
    [0, 0, 1]
  ];
  const normalized = points.map((point) => ({
    x: scale * (point.x - centroid.x),
    y: scale * (point.y - centroid.y)
  }));
  return { normalized, transform };
}

function solveLinearSystem(matrix, vector) {
  const n = vector.length;
  const aug = matrix.map((row, idx) => row.slice().concat(vector[idx]));
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(aug[row][col]) > Math.abs(aug[pivot][col])) {
        pivot = row;
      }
    }
    if (Math.abs(aug[pivot][col]) < 1e-12) {
      return null;
    }
    if (pivot !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivot];
      aug[pivot] = tmp;
    }
    const pivotValue = aug[col][col];
    for (let c = col; c <= n; c += 1) {
      aug[col][c] /= pivotValue;
    }
    for (let row = 0; row < n; row += 1) {
      if (row === col) {
        continue;
      }
      const factor = aug[row][col];
      for (let c = col; c <= n; c += 1) {
        aug[row][c] -= factor * aug[col][c];
      }
    }
  }
  return aug.map((row) => row[n]);
}

function solveHomography(correspondences) {
  if (!correspondences || correspondences.length < 4) {
    return null;
  }
  const src = correspondences.map((corr) => ({ x: corr.output.x, y: corr.output.y }));
  const dst = correspondences.map((corr) => ({ x: corr.photo.x, y: corr.photo.y }));
  const srcNorm = normalizePoints(src);
  const dstNorm = normalizePoints(dst);
  const ata = Array.from({ length: 8 }, () => Array(8).fill(0));
  const atb = Array(8).fill(0);
  function addRow(row, value) {
    for (let r = 0; r < 8; r += 1) {
      atb[r] += row[r] * value;
      for (let c = 0; c < 8; c += 1) {
        ata[r][c] += row[r] * row[c];
      }
    }
  }
  for (let idx = 0; idx < correspondences.length; idx += 1) {
    const s = srcNorm.normalized[idx];
    const d = dstNorm.normalized[idx];
    addRow([s.x, s.y, 1, 0, 0, 0, -d.x * s.x, -d.x * s.y], d.x);
    addRow([0, 0, 0, s.x, s.y, 1, -d.y * s.x, -d.y * s.y], d.y);
  }
  const h = solveLinearSystem(ata, atb);
  if (!h) {
    return null;
  }
  const hNorm = [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], 1]
  ];
  const dstInv = invertMatrix3(dstNorm.transform);
  if (!dstInv) {
    return null;
  }
  return matrixMultiply3(matrixMultiply3(dstInv, hNorm), srcNorm.transform);
}

function registrationPointGroup(id) {
  const text = String(id || "");
  if (["tl", "tr", "br", "bl"].indexOf(text) >= 0) {
    return ["tl", "tr", "br", "bl"].indexOf(text);
  }
  const match = text.match(/^(top|bottom|left|right)-(\d+)$/);
  if (!match) {
    return 8;
  }
  return { top: 4, bottom: 5, left: 6, right: 7 }[match[1]];
}

function registrationPointNumber(id) {
  const match = String(id || "").match(/-(\d+)$/);
  return match ? Number(match[1]) : 0;
}

function manualRegistrationOrderedPoints(layout) {
  const layoutPoints = layout && Array.isArray(layout.points) ? layout.points : [];
  return layoutPoints
    .map((point, index) => ({ point, index }))
    .sort((a, b) => {
      const groupDelta = registrationPointGroup(a.point.id) - registrationPointGroup(b.point.id);
      if (groupDelta) {
        return groupDelta;
      }
      const numberDelta = registrationPointNumber(a.point.id) - registrationPointNumber(b.point.id);
      return numberDelta || a.index - b.index;
    })
    .map((entry) => entry.point);
}

function estimateManualModulePx(layoutPoint, homography, fallbackScale) {
  const cornerModules = registrationCornerMarkerModules(layoutPoint.barcodeValue);
  const modulePx = Math.max(1, Number(layoutPoint.modulePx) || Math.max(1, Number(layoutPoint.size) || 1) / (layoutPoint.kind === "corner" ? cornerModules : 5));
  if (homography) {
    const center = projectPoint(homography, layoutPoint.x, layoutPoint.y);
    const right = projectPoint(homography, layoutPoint.x + modulePx, layoutPoint.y);
    const down = projectPoint(homography, layoutPoint.x, layoutPoint.y + modulePx);
    const projected = (distance(center, right) + distance(center, down)) / 2;
    if (Number.isFinite(projected) && projected > 1) {
      return projected;
    }
  }
  return Math.max(3, modulePx * fallbackScale);
}

function scoreRegistrationPatternAt(data, width, height, center, modulePx, kind, fg, bg, barcodeValue) {
  const modules = kind === "corner" ? registrationCornerMarkerModules(barcodeValue) : 5;
  const half = modules / 2;
  let score = 0;
  let count = 0;
  for (let row = 0; row < modules; row += 1) {
    for (let col = 0; col < modules; col += 1) {
      const expected = registrationPatternIsForeground(kind, row, col, barcodeValue) ? 1 : -1;
      for (let sy = 0; sy < 2; sy += 1) {
        for (let sx = 0; sx < 2; sx += 1) {
          const x = center.x + (col + (sx + 1) / 3 - half) * modulePx;
          const y = center.y + (row + (sy + 1) / 3 - half) * modulePx;
          score += foregroundProbability(sampleImageRgb(data, width, height, x, y), fg, bg) * expected;
          count += 1;
        }
      }
    }
  }
  return score / Math.max(1, count);
}

function refineRegistrationPointNearImageData(imageData, layoutPoint, click, options) {
  const width = imageData.width;
  const height = imageData.height;
  const data = imageData.data;
  const outputSize = options && options.outputSize ? options.outputSize : { width, height };
  const fallbackScale = Math.min(width / Math.max(1, outputSize.width), height / Math.max(1, outputSize.height));
  const expectedModule = estimateManualModulePx(layoutPoint, options && options.homography, fallbackScale);
  const minModule = Math.max(3, Math.round(expectedModule * 0.45));
  const maxModule = Math.max(minModule, Math.round(expectedModule * 1.75));
  const searchRadius = Math.max(18, Math.round(expectedModule * 2.2));
  const fg = hexToRgb(options && options.markForeground ? options.markForeground : "#000000");
  const bg = hexToRgb(options && options.markBackground ? options.markBackground : "#ffffff");
  let best = {
    x: click.x,
    y: click.y,
    modulePx: expectedModule,
    score: -Infinity
  };
  for (let modulePx = minModule; modulePx <= maxModule; modulePx += 1) {
    const markerHalf = modulePx * (layoutPoint.kind === "corner" ? registrationCornerMarkerModules(layoutPoint.barcodeValue) / 2 : 2.5);
    for (let y = click.y - searchRadius; y <= click.y + searchRadius; y += 2) {
      if (y - markerHalf < 0 || y + markerHalf >= height) {
        continue;
      }
      for (let x = click.x - searchRadius; x <= click.x + searchRadius; x += 2) {
        if (x - markerHalf < 0 || x + markerHalf >= width) {
          continue;
        }
        const proximity = distance({ x, y }, click) / Math.max(1, searchRadius);
        const score = scoreRegistrationPatternAt(data, width, height, { x, y }, modulePx, layoutPoint.kind, fg, bg, layoutPoint.barcodeValue) - proximity * 0.06;
        if (score > best.score) {
          best = { x, y, modulePx, score };
        }
      }
    }
  }
  return {
    x: best.x,
    y: best.y,
    modulePx: best.modulePx,
    score: best.score,
    refined: best.score > 0.16
  };
}

function imageDataFromBitmap(imageBitmap, maxSide) {
  const sourceW = imageBitmap.width;
  const sourceH = imageBitmap.height;
  const scale = maxSide ? Math.min(1, maxSide / Math.max(sourceW, sourceH)) : 1;
  const width = Math.max(1, Math.round(sourceW * scale));
  const height = Math.max(1, Math.round(sourceH * scale));
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(imageBitmap, 0, 0, width, height);
  return {
    imageData: ctx.getImageData(0, 0, width, height),
    scaleInfo: {
      width,
      height,
      scaleX: width / sourceW,
      scaleY: height / sourceH,
      sourceWidth: sourceW,
      sourceHeight: sourceH
    }
  };
}

function buildForegroundMask(imageData, foreground, background, tolerance) {
  const fg = hexToRgb(foreground);
  const bg = hexToRgb(background);
  const fgVector = [
    fg[0] - bg[0],
    fg[1] - bg[1],
    fg[2] - bg[2]
  ];
  const contrastSq = Math.max(1, fgVector[0] * fgVector[0] + fgVector[1] * fgVector[1] + fgVector[2] * fgVector[2]);
  const contrast = Math.sqrt(contrastSq);
  const tolSq = tolerance * tolerance;
  const projectionThreshold = contrast < 70 ? 0.48 : 0.54;
  const relativeRatio = contrast < 70 ? 1.08 : 0.92;
  const relativeMargin = Math.max(contrastSq * 0.035, tolSq * (contrast < 70 ? 0.02 : 0.08));
  const mask = new Uint8Array(imageData.width * imageData.height);
  const data = imageData.data;
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const rgb = [data[i], data[i + 1], data[i + 2]];
    const dFg = rgbDistanceSq(rgb, fg);
    const dBg = rgbDistanceSq(rgb, bg);
    const confidentlyForeground = dFg <= tolSq && (dFg < dBg * 0.94 || dFg < tolSq * 0.48);
    const relativelyForeground = dFg < dBg * 0.58 && dBg - dFg > tolSq * 0.2;
    const projection = ((rgb[0] - bg[0]) * fgVector[0] + (rgb[1] - bg[1]) * fgVector[1] + (rgb[2] - bg[2]) * fgVector[2]) / contrastSq;
    const contrastForeground = projection >= projectionThreshold && dFg <= dBg * relativeRatio + relativeMargin;
    if (confidentlyForeground || relativelyForeground || contrastForeground) {
      mask[p] = 1;
    }
  }
  return mask;
}

function dilateMask(mask, width, height, iterations) {
  let src = mask;
  for (let iter = 0; iter < iterations; iter += 1) {
    const dst = new Uint8Array(src);
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const p = y * width + x;
        if (!src[p]) {
          continue;
        }
        for (let oy = -1; oy <= 1; oy += 1) {
          const row = p + oy * width;
          dst[row - 1] = 1;
          dst[row] = 1;
          dst[row + 1] = 1;
        }
      }
    }
    src = dst;
  }
  const margin = Math.max(1, Math.round(Math.min(width, height) * 0.003));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < margin; x += 1) {
      src[y * width + x] = 0;
      src[y * width + width - 1 - x] = 0;
    }
  }
  for (let y = 0; y < margin; y += 1) {
    const top = y * width;
    const bottom = (height - 1 - y) * width;
    for (let x = 0; x < width; x += 1) {
      src[top + x] = 0;
      src[bottom + x] = 0;
    }
  }
  return src;
}

function connectedComponents(mask, width, height) {
  const visited = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  const components = [];
  for (let idx = 0; idx < mask.length; idx += 1) {
    if (!mask[idx] || visited[idx]) {
      continue;
    }
    const seed = idx;
    let stackLen = 0;
    stack[stackLen] = idx;
    stackLen += 1;
    visited[idx] = 1;
    let area = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    while (stackLen > 0) {
      stackLen -= 1;
      const p = stack[stackLen];
      const x = p % width;
      const y = Math.floor(p / width);
      area += 1;
      sumX += x;
      sumY += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const neighbors = [
        x > 0 ? p - 1 : -1,
        x < width - 1 ? p + 1 : -1,
        y > 0 ? p - width : -1,
        y < height - 1 ? p + width : -1
      ];
      for (let n = 0; n < neighbors.length; n += 1) {
        const q = neighbors[n];
        if (q >= 0 && mask[q] && !visited[q]) {
          visited[q] = 1;
          stack[stackLen] = q;
          stackLen += 1;
        }
      }
    }
    if (area >= 6) {
      const boxW = maxX - minX + 1;
      const boxH = maxY - minY + 1;
      components.push({
        area,
        seed,
        minX,
        minY,
        maxX,
        maxY,
        boxW,
        boxH,
        side: (boxW + boxH) / 2,
        centerX: (minX + maxX) / 2,
        centerY: (minY + maxY) / 2,
        centroidX: sumX / area,
        centroidY: sumY / area,
        fill: area / Math.max(1, boxW * boxH)
      });
    }
  }
  return components;
}

function estimateObservedMarkColor(imageData, nominalColor, otherColor, preferBackground) {
  const nominal = hexToRgb(nominalColor);
  const other = hexToRgb(otherColor);
  const data = imageData.data;
  const pixelCount = imageData.width * imageData.height;
  const targetCount = clamp(Math.round(pixelCount * (preferBackground ? 0.012 : 0.004)), 80, 2400);
  const stride = Math.max(1, Math.floor(pixelCount / 120000));
  const best = [];
  let worstIndex = -1;
  let worstScore = -Infinity;
  function pushCandidate(score, rgb) {
    if (best.length < targetCount) {
      best.push({ score, rgb });
      if (score > worstScore) {
        worstScore = score;
        worstIndex = best.length - 1;
      }
      return;
    }
    if (score >= worstScore) {
      return;
    }
    best[worstIndex] = { score, rgb };
    worstScore = -Infinity;
    worstIndex = -1;
    for (let idx = 0; idx < best.length; idx += 1) {
      if (best[idx].score > worstScore) {
        worstScore = best[idx].score;
        worstIndex = idx;
      }
    }
  }
  for (let p = 0; p < pixelCount; p += stride) {
    const i = p * 4;
    const rgb = [data[i], data[i + 1], data[i + 2]];
    const dNominal = rgbDistanceSq(rgb, nominal);
    const dOther = rgbDistanceSq(rgb, other);
    const separation = preferBackground ? Math.max(0, dOther - dNominal) * 0.1 : Math.max(0, dOther - dNominal) * 0.02;
    pushCandidate(dNominal - separation, rgb);
  }
  const observed = medianRgb(best.map((entry) => entry.rgb));
  if (!observed) {
    return nominalColor;
  }
  const observedDistance = Math.sqrt(rgbDistanceSq(observed, nominal));
  if (observedDistance < 18) {
    return nominalColor;
  }
  return rgbArrayToHex(observed);
}

function adaptRegistrationMarkColors(imageData, foreground, background) {
  const observedBackground = estimateObservedMarkColor(imageData, background, foreground, true);
  const observedForeground = estimateObservedMarkColor(imageData, foreground, observedBackground, false);
  return {
    foreground: observedForeground,
    background: observedBackground,
    nominalForeground: foreground,
    nominalBackground: background
  };
}

function estimateRegistrationColorsFromManualPoints(imageData, layout, pointMap, fallbackColors) {
  const manualPoints = (layout && Array.isArray(layout.points) ? layout.points : [])
    .filter((point) => pointMap[point.id] && pointMap[point.id].photo);
  if (!manualPoints.length || !imageData) {
    return fallbackColors;
  }
  const width = imageData.width;
  const height = imageData.height;
  const data = imageData.data;
  const foregroundSamples = [];
  const backgroundSamples = [];
  manualPoints.forEach((point) => {
    const placed = pointMap[point.id];
    const cornerModules = registrationCornerMarkerModules(point.barcodeValue);
    const modulePx = Math.max(2, Number(placed.modulePx) || Number(point.modulePx) || Math.max(1, Number(point.size) || 1) / (point.kind === "corner" ? cornerModules : 5));
    const modules = point.kind === "corner" ? cornerModules : 5;
    const half = modules / 2;
    for (let row = 0; row < modules; row += 1) {
      for (let col = 0; col < modules; col += 1) {
        const target = registrationPatternIsForeground(point.kind, row, col, point.barcodeValue) ? foregroundSamples : backgroundSamples;
        const x = placed.photo.x + (col + 0.5 - half) * modulePx;
        const y = placed.photo.y + (row + 0.5 - half) * modulePx;
        target.push(sampleImageRgb(data, width, height, x, y));
      }
    }
  });
  const foregroundRgb = medianRgb(foregroundSamples);
  const backgroundRgb = medianRgb(backgroundSamples);
  if (!foregroundRgb || !backgroundRgb) {
    return fallbackColors;
  }
  const contrast = Math.sqrt(rgbDistanceSq(foregroundRgb, backgroundRgb));
  if (contrast < 20) {
    return fallbackColors;
  }
  return Object.assign({}, fallbackColors, {
    foreground: rgbArrayToHex(foregroundRgb),
    background: rgbArrayToHex(backgroundRgb),
    manualSampled: true
  });
}

function scoreRegistrationBarcodeAt(data, width, height, center, modulePx, value, fg, bg, rotation) {
  const modules = REGISTRATION_BARCODE_MARKER_MODULES;
  const half = modules / 2;
  let score = 0;
  let count = 0;
  for (let row = 0; row < modules; row += 1) {
    for (let col = 0; col < modules; col += 1) {
      const expected = registrationBarcodeModuleIsForeground(value, row, col, rotation) ? 1 : -1;
      for (let sy = 0; sy < 2; sy += 1) {
        for (let sx = 0; sx < 2; sx += 1) {
          const x = center.x + (col + (sx + 1) / 3 - half) * modulePx;
          const y = center.y + (row + (sy + 1) / 3 - half) * modulePx;
          score += foregroundProbability(sampleImageRgb(data, width, height, x, y), fg, bg) * expected;
          count += 1;
        }
      }
    }
  }
  return score / Math.max(1, count);
}

function scoreMarkerCandidateBarcodePatterns(candidate, imageData, colors) {
  const center = { x: candidate.markerCenterX, y: candidate.markerCenterY };
  const modulePx = Math.max(1, candidate.side / REGISTRATION_BARCODE_MARKER_MODULES);
  const values = Object.keys(REGISTRATION_BARCODE_IDS).map((id) => REGISTRATION_BARCODE_IDS[id]);
  const perValue = {};
  let best = { score: -Infinity, value: null, rotation: 0 };
  let secondBest = -Infinity;
  const fg = hexToRgb(colors && colors.foreground ? colors.foreground : "#000000");
  const bg = hexToRgb(colors && colors.background ? colors.background : "#ffffff");
  values.forEach((value) => {
    let valueBest = { score: -Infinity, rotation: 0 };
    for (let rotation = 0; rotation < 4; rotation += 1) {
      const score = scoreRegistrationBarcodeAt(imageData.data, imageData.width, imageData.height, center, modulePx, value, fg, bg, rotation);
      if (score > valueBest.score) {
        valueBest = { score, rotation };
      }
    }
    perValue[String(value)] = valueBest;
    if (valueBest.score > best.score) {
      secondBest = best.score;
      best = { score: valueBest.score, value, rotation: valueBest.rotation };
    } else if (valueBest.score > secondBest) {
      secondBest = valueBest.score;
    }
  });
  candidate.barcodePatternScores = perValue;
  candidate.barcodePatternScore = best.score;
  candidate.barcodeScoreMargin = best.score - secondBest;
  candidate.barcodeValue = best.value;
  candidate.barcodePointId = registrationBarcodePointIdForValue(best.value);
  candidate.barcodeRotation = best.rotation;
}

function scoreMarkerCandidatePatterns(candidate, imageData, foreground, background) {
  const fg = hexToRgb(foreground);
  const bg = hexToRgb(background);
  const center = { x: candidate.markerCenterX, y: candidate.markerCenterY };
  const cornerModule = Math.max(1, candidate.side / 7);
  const edgeModule = Math.max(1, candidate.side / 5);
  candidate.cornerPatternScore = scoreRegistrationPatternAt(imageData.data, imageData.width, imageData.height, center, cornerModule, "corner", fg, bg);
  candidate.edgePatternScore = scoreRegistrationPatternAt(imageData.data, imageData.width, imageData.height, center, edgeModule, "edge", fg, bg);
  scoreMarkerCandidateBarcodePatterns(candidate, imageData, { foreground, background });
}

function buildMarkerCandidates(components, width, height, scaleInfo, imageData, colors, options) {
  const groupingDilation = Math.max(0, Number(options && options.groupingDilation) || 0);
  const minSide = Math.max(8, Math.min(width, height) * 0.008);
  const maxSide = Math.min(width, height) * 0.44;
  const rough = components.filter((component) => {
    const aspect = component.boxW / Math.max(1, component.boxH);
    return component.side >= minSide
      && component.side <= maxSide
      && aspect >= 0.58
      && aspect <= 1.72
      && component.fill >= 0.12
      && component.fill <= 0.92;
  });
  rough.forEach((candidate) => {
    let centeredChild = null;
    for (let i = 0; i < rough.length; i += 1) {
      const child = rough[i];
      if (child === candidate || child.area >= candidate.area) {
        continue;
      }
      const childInside = child.minX >= candidate.minX
        && child.maxX <= candidate.maxX
        && child.minY >= candidate.minY
        && child.maxY <= candidate.maxY;
      if (!childInside) {
        continue;
      }
      const dx = Math.abs(child.centerX - candidate.centerX) / Math.max(1, candidate.boxW);
      const dy = Math.abs(child.centerY - candidate.centerY) / Math.max(1, candidate.boxH);
      const sideRatio = child.side / Math.max(1, candidate.side);
      if (dx <= 0.18 && dy <= 0.18 && sideRatio >= 0.08 && sideRatio <= 0.7) {
        centeredChild = child;
        break;
      }
    }
    const squareness = 1 - Math.abs(candidate.boxW - candidate.boxH) / Math.max(candidate.boxW, candidate.boxH, 1);
    const finderFill = 1 - Math.abs(candidate.fill - 0.48);
    candidate.centeredChild = centeredChild;
    candidate.score = candidate.side * 0.35
      + squareness * 90
      + finderFill * 36
      + (centeredChild ? 220 : 0);
    candidate.markerCenterX = candidate.centerX;
    candidate.markerCenterY = candidate.centerY;
    if (imageData && colors) {
      scoreMarkerCandidatePatterns(candidate, imageData, colors.foreground, colors.background);
    }
    candidate.full = {
      x: candidate.markerCenterX / scaleInfo.scaleX,
      y: candidate.markerCenterY / scaleInfo.scaleY,
      rawSide: candidate.side / ((scaleInfo.scaleX + scaleInfo.scaleY) / 2),
      side: Math.max(1, candidate.side - groupingDilation * 2) / ((scaleInfo.scaleX + scaleInfo.scaleY) / 2)
    };
  });
  return rough.sort((a, b) => b.score - a.score);
}

function findRegistrationCandidates(imageBitmap, options) {
  const markForeground = options && options.markForeground ? options.markForeground : "#000000";
  const markBackground = options && options.markBackground ? options.markBackground : "#ffffff";
  const scale = imageDataFromBitmap(imageBitmap, DETECTION_MAX_SIDE);
  const imageData = scale.imageData;
  const colors = adaptRegistrationMarkColors(imageData, markForeground, markBackground);
  const mask = buildForegroundMask(imageData, colors.foreground, colors.background, options && Number.isFinite(options.tolerance) ? options.tolerance : 84);
  const groupingDilation = Math.max(0, Math.floor(Number(options && options.groupingDilation) || 0));
  const componentMask = groupingDilation ? dilateMask(mask, scale.scaleInfo.width, scale.scaleInfo.height, groupingDilation) : mask;
  const components = connectedComponents(componentMask, scale.scaleInfo.width, scale.scaleInfo.height);
  const candidates = buildMarkerCandidates(components, scale.scaleInfo.width, scale.scaleInfo.height, scale.scaleInfo, imageData, colors, { groupingDilation });
  return { scaleInfo: scale.scaleInfo, candidates, colors, imageData, components };
}

function candidatePatternScoreForPoint(candidate, point) {
  if (point.kind === "corner") {
    if (Number.isFinite(Number(point.barcodeValue))) {
      const entry = candidate.barcodePatternScores ? candidate.barcodePatternScores[String(Number(point.barcodeValue))] : null;
      return entry && Number.isFinite(entry.score) ? entry.score : 0;
    }
    return Number.isFinite(candidate.cornerPatternScore) ? candidate.cornerPatternScore : 0;
  }
  return Number.isFinite(candidate.edgePatternScore) ? candidate.edgePatternScore : 0;
}

function currentManualHomography(layout, pointMap) {
  const correspondences = (layout.points || [])
    .filter((point) => pointMap[point.id])
    .map((point) => ({
      output: { x: point.x, y: point.y },
      photo: pointMap[point.id].photo
    }));
  return correspondences.length >= 4 ? solveHomography(correspondences) : null;
}

function predictManualRegistrationPoint(layout, pointMap, layoutPoint, sourceW, sourceH, outputSize) {
  const fallbackScale = Math.min(sourceW / Math.max(1, outputSize.width), sourceH / Math.max(1, outputSize.height));
  const homography = currentManualHomography(layout, pointMap);
  if (homography) {
    const expectedModule = estimateManualModulePx(layoutPoint, homography, fallbackScale);
    return {
      point: projectPoint(homography, layoutPoint.x, layoutPoint.y),
      modulePx: expectedModule,
      confidence: 1
    };
  }
  const known = (layout.points || [])
    .filter((point) => pointMap[point.id])
    .map((point) => ({ layout: point, placed: pointMap[point.id] }));
  if (!known.length) {
    return null;
  }
  if (known.length >= 2) {
    let bestPair = null;
    let pairDistance = 0;
    for (let a = 0; a < known.length - 1; a += 1) {
      for (let b = a + 1; b < known.length; b += 1) {
        const d = distance(known[a].layout, known[b].layout);
        if (d > pairDistance) {
          pairDistance = d;
          bestPair = [known[a], known[b]];
        }
      }
    }
    if (bestPair && pairDistance > 1) {
      const a = bestPair[0];
      const b = bestPair[1];
      const outAngle = Math.atan2(b.layout.y - a.layout.y, b.layout.x - a.layout.x);
      const photoAngle = Math.atan2(b.placed.photo.y - a.placed.photo.y, b.placed.photo.x - a.placed.photo.x);
      const scale = distance(a.placed.photo, b.placed.photo) / pairDistance;
      const angle = photoAngle - outAngle;
      const dx = layoutPoint.x - a.layout.x;
      const dy = layoutPoint.y - a.layout.y;
      return {
        point: {
          x: a.placed.photo.x + (dx * Math.cos(angle) - dy * Math.sin(angle)) * scale,
          y: a.placed.photo.y + (dx * Math.sin(angle) + dy * Math.cos(angle)) * scale
        },
        modulePx: Math.max(3, (Number(layoutPoint.modulePx) || Number(layoutPoint.size) / (layoutPoint.kind === "corner" ? registrationCornerMarkerModules(layoutPoint.barcodeValue) : 5) || 4) * scale),
        confidence: 0.45
      };
    }
  }
  const anchor = known[0];
  return {
    point: {
      x: anchor.placed.photo.x + (layoutPoint.x - anchor.layout.x) * fallbackScale,
      y: anchor.placed.photo.y + (layoutPoint.y - anchor.layout.y) * fallbackScale
    },
    modulePx: Math.max(3, (Number(layoutPoint.modulePx) || Number(layoutPoint.size) / (layoutPoint.kind === "corner" ? registrationCornerMarkerModules(layoutPoint.barcodeValue) : 5) || 4) * fallbackScale),
    confidence: 0.25
  };
}

function manualRegistrationSeedPointMap(points, layout) {
  const out = {};
  Object.keys(points || {}).forEach((id) => {
    const placed = points[id];
    if (!placed || placed.source === "detected") {
      return;
    }
    out[id] = placed;
  });
  if (layout && Array.isArray(layout.points)) {
    layout.points.forEach((point) => {
      if (out[point.id]) {
        out[point.id].output = { x: point.x, y: point.y };
        out[point.id].kind = point.kind;
      }
    });
  }
  return out;
}

function manualRegistrationStoredPointMap(points, layout) {
  const out = {};
  Object.keys(points || {}).forEach((id) => {
    if (points[id] && points[id].source !== "detected") {
      out[id] = points[id];
    }
  });
  if (layout && Array.isArray(layout.points)) {
    layout.points.forEach((point) => {
      if (out[point.id]) {
        out[point.id].output = { x: point.x, y: point.y };
        out[point.id].kind = point.kind;
      }
    });
  }
  return out;
}

function retryManualRegistrationFromKnownPoints(imageBitmap, fullImageData, layout, points, outputSize, options) {
  const seedMap = manualRegistrationSeedPointMap(points, layout);
  const seedCount = Object.keys(seedMap).length;
  if (!seedCount) {
    return { points, added: 0 };
  }
  let candidateInfo = findRegistrationCandidates(imageBitmap, options);
  candidateInfo.colors = estimateRegistrationColorsFromManualPoints(fullImageData, layout, seedMap, candidateInfo.colors || {
    foreground: options.markForeground,
    background: options.markBackground
  });
  if (candidateInfo.colors && candidateInfo.colors.manualSampled) {
    const scaleInfo = candidateInfo.scaleInfo;
    const mask = buildForegroundMask(candidateInfo.imageData, candidateInfo.colors.foreground, candidateInfo.colors.background, options && Number.isFinite(options.tolerance) ? options.tolerance : 84);
    const components = connectedComponents(mask, scaleInfo.width, scaleInfo.height);
    candidateInfo = Object.assign({}, candidateInfo, {
      components,
      candidates: buildMarkerCandidates(components, scaleInfo.width, scaleInfo.height, scaleInfo, candidateInfo.imageData, candidateInfo.colors)
    });
  }
  const candidates = candidateInfo.candidates;
  const sourceW = fullImageData.width;
  const sourceH = fullImageData.height;
  const fallbackScale = Math.min(sourceW / Math.max(1, outputSize.width), sourceH / Math.max(1, outputSize.height));
  const used = new Set();
  Object.keys(seedMap).forEach((id) => {
    const placed = seedMap[id];
    let best = null;
    let bestDistance = Infinity;
    candidates.forEach((candidate) => {
      const d = distance(placed.photo, candidate.full);
      if (d < bestDistance) {
        bestDistance = d;
        best = candidate;
      }
    });
    if (best && bestDistance <= Math.max(18, (placed.modulePx || best.full.side || 12) * 1.8)) {
      used.add(best);
    }
  });
  const pointMap = manualRegistrationStoredPointMap(points, layout);
  let homography = currentManualHomography(layout, seedMap);
  let added = 0;
  manualRegistrationOrderedPoints(layout).forEach((point) => {
    if (pointMap[point.id]) {
      return;
    }
    const predictedInfo = homography
      ? {
        point: projectPoint(homography, point.x, point.y),
        modulePx: estimateManualModulePx(point, homography, fallbackScale),
        confidence: 1
      }
      : predictManualRegistrationPoint(layout, seedMap, point, sourceW, sourceH, outputSize);
    if (!predictedInfo) {
      return;
    }
    const predicted = predictedInfo.point;
    const expectedModule = predictedInfo.modulePx;
    const expectedSide = expectedModule * (point.kind === "corner" ? registrationCornerMarkerModules(point.barcodeValue) : 5);
    const uncertainty = predictedInfo.confidence >= 1 ? 1 : (predictedInfo.confidence >= 0.4 ? 1.8 : 3.1);
    const searchRadius = Math.max(22, expectedSide * 1.2 * uncertainty);
    let best = null;
    let bestScore = -Infinity;
    candidates.forEach((candidate) => {
      if (used.has(candidate)) {
        return;
      }
      if (candidate.full.side < expectedSide * 0.22 || candidate.full.side > expectedSide * 2.4) {
        return;
      }
      const d = distance(predicted, candidate.full);
      if (d > searchRadius) {
        return;
      }
      const patternScore = candidatePatternScoreForPoint(candidate, point);
      const sideError = Math.abs(candidate.full.side - expectedSide) / Math.max(1, expectedSide);
      const score = patternScore * 220 + candidate.score * 0.06 - d - sideError * 28;
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    });
    if (!best) {
      return;
    }
    used.add(best);
    points[point.id] = {
      id: point.id,
      kind: point.kind,
      output: { x: point.x, y: point.y },
      photo: { x: best.full.x, y: best.full.y },
      source: "detected",
      score: best.score,
      modulePx: expectedModule
    };
    pointMap[point.id] = points[point.id];
    const nextHomography = currentManualHomography(layout, pointMap);
    if (nextHomography) {
      homography = nextHomography;
    }
    added += 1;
  });
  return { points, added };
}

function processManualRegistrationClick(payload) {
  const imageBitmap = payload.imageBitmap;
  const full = imageDataFromBitmap(imageBitmap, 0).imageData;
  const layout = payload.layout || { points: [] };
  const layoutPoint = payload.layoutPoint;
  const points = {};
  Object.keys(payload.manualPoints || {}).forEach((id) => {
    const placed = payload.manualPoints[id];
    if (placed && placed.source !== "detected") {
      points[id] = placed;
    }
  });
  const refined = refineRegistrationPointNearImageData(full, layoutPoint, payload.click, {
    outputSize: payload.outputSize,
    homography: payload.homography,
    markForeground: payload.markForeground,
    markBackground: payload.markBackground
  });
  const refineDistance = distance(payload.click, refined);
  const maxRefineDistance = Math.max(18, refined.modulePx * 1.5);
  const placed = refined.refined && refineDistance <= maxRefineDistance
    ? refined
    : { x: payload.click.x, y: payload.click.y, score: refined.score, modulePx: refined.modulePx, refined: false };
  points[layoutPoint.id] = {
    id: layoutPoint.id,
    kind: layoutPoint.kind,
    output: { x: layoutPoint.x, y: layoutPoint.y },
    photo: { x: placed.x, y: placed.y },
    source: placed.refined ? "manual_refined" : "manual",
    score: placed.score,
    modulePx: placed.modulePx
  };
  const retried = retryManualRegistrationFromKnownPoints(imageBitmap, full, layout, points, payload.outputSize, {
    markForeground: payload.markForeground,
    markBackground: payload.markBackground,
    tolerance: payload.tolerance
  });
  if (imageBitmap && typeof imageBitmap.close === "function") {
    imageBitmap.close();
  }
  return {
    points: retried.points,
    added: retried.added,
    placed: points[layoutPoint.id]
  };
}

self.onmessage = (event) => {
  const id = event.data && event.data.id;
  try {
    const result = processManualRegistrationClick(event.data && event.data.payload ? event.data.payload : {});
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err && err.message ? err.message : String(err) });
  }
};

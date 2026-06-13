/* global window */

// Runtime adapter for the required parts of prusa-fdm-mixer.
// Source files copied beside this file: src/color.ts, src/yule-nielsen.ts,
// src/kubelka-munk.ts, src/prusa-fdm-mixer.ts. See LICENSE in this folder.
(function () {
  const WEBAPP_KM_REFLECTANCE_MIN = 0.1;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function hexToRgb(hex) {
    const raw = String(hex || "").replace("#", "").trim();
    const h = raw.length === 3
      ? raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2]
      : raw;
    return {
      r: parseInt(h.substring(0, 2), 16),
      g: parseInt(h.substring(2, 4), 16),
      b: parseInt(h.substring(4, 6), 16)
    };
  }

  function rgbToHex(rgb) {
    function channel(value) {
      return clamp(Math.round(Number(value) || 0), 0, 255).toString(16).padStart(2, "0");
    }
    return "#" + channel(rgb.r) + channel(rgb.g) + channel(rgb.b);
  }

  function srgbToLinear(channel) {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
  }

  function linearToSrgb(channel) {
    const value = clamp(channel, 0, 1);
    const encoded = value <= 0.0031308 ? 12.92 * value : (1.055 * Math.pow(value, 1 / 2.4)) - 0.055;
    return encoded * 255;
  }

  function rgbToXyz(rgb) {
    const r = srgbToLinear(rgb.r);
    const g = srgbToLinear(rgb.g);
    const b = srgbToLinear(rgb.b);
    return {
      x: (r * 0.4124564) + (g * 0.3575761) + (b * 0.1804375),
      y: (r * 0.2126729) + (g * 0.7151522) + (b * 0.0721750),
      z: (r * 0.0193339) + (g * 0.1191920) + (b * 0.9503041)
    };
  }

  function xyzToLab(x, y, z) {
    const xn = 0.95047;
    const yn = 1.0;
    const zn = 1.08883;
    function f(t) {
      return t > 0.008856 ? Math.cbrt(t) : (7.787 * t) + (16 / 116);
    }
    const fx = f(x / xn);
    const fy = f(y / yn);
    const fz = f(z / zn);
    return {
      L: (116 * fy) - 16,
      a: 500 * (fx - fy),
      b: 200 * (fy - fz)
    };
  }

  function labToXyz(lab) {
    const xn = 0.95047;
    const yn = 1.0;
    const zn = 1.08883;
    const fy = (lab.L + 16) / 116;
    const fx = (lab.a / 500) + fy;
    const fz = fy - (lab.b / 200);
    function finv(t) {
      return Math.pow(t, 3) > 0.008856 ? Math.pow(t, 3) : (t - (16 / 116)) / 7.787;
    }
    return {
      x: xn * finv(fx),
      y: yn * finv(fy),
      z: zn * finv(fz)
    };
  }

  function xyzToRgb(x, y, z) {
    return {
      r: linearToSrgb((x * 3.2404542) + (y * -1.5371385) + (z * -0.4985314)),
      g: linearToSrgb((x * -0.9692660) + (y * 1.8760108) + (z * 0.0415560)),
      b: linearToSrgb((x * 0.0556434) + (y * -0.2040259) + (z * 1.0572252))
    };
  }

  function hexToLab(hex) {
    const xyz = rgbToXyz(hexToRgb(hex));
    return xyzToLab(xyz.x, xyz.y, xyz.z);
  }

  function labToHex(lab) {
    const xyz = labToXyz(lab);
    return rgbToHex(xyzToRgb(xyz.x, xyz.y, xyz.z));
  }

  function chroma(lab) {
    return Math.hypot(lab.a, lab.b);
  }

  function hueDegrees(lab) {
    if (chroma(lab) < 0.01) {
      return 0;
    }
    return (((Math.atan2(lab.b, lab.a) * 180) / Math.PI) + 360) % 360;
  }

  function yuleNielsenMix(parts, n) {
    let r = 0;
    let g = 0;
    let b = 0;
    const exponent = Number(n) || 3.0;
    parts.forEach((part) => {
      const rgb = hexToRgb(part.hex);
      r += Math.pow(srgbToLinear(rgb.r), 1 / exponent) * part.ratio;
      g += Math.pow(srgbToLinear(rgb.g), 1 / exponent) * part.ratio;
      b += Math.pow(srgbToLinear(rgb.b), 1 / exponent) * part.ratio;
    });
    return {
      r: linearToSrgb(Math.pow(Math.max(0, r), exponent)),
      g: linearToSrgb(Math.pow(Math.max(0, g), exponent)),
      b: linearToSrgb(Math.pow(Math.max(0, b), exponent))
    };
  }

  function mixYuleNielsen(parts) {
    const rgb = yuleNielsenMix(parts, 3.0);
    const hex = rgbToHex(rgb);
    const lab = hexToLab(hex);
    return { hex, lab, rgb };
  }

  function kOverS(reflectance) {
    const clamped = clamp(reflectance, WEBAPP_KM_REFLECTANCE_MIN, 1 - WEBAPP_KM_REFLECTANCE_MIN);
    return Math.pow(1 - clamped, 2) / (2 * clamped);
  }

  function reflectanceFromKS(ks) {
    return 1 + ks - Math.sqrt((ks * ks) + (2 * ks));
  }

  function mixKubelkaMunk(parts) {
    if (!Array.isArray(parts) || parts.length === 0) {
      throw new Error("mixKubelkaMunk: empty parts");
    }

    const total = parts.reduce((sum, part) => sum + (Number(part.ratio) || 0), 0);
    if (total <= 0) {
      throw new Error("mixKubelkaMunk: ratios must sum to a positive value");
    }

    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if ((Number(part.ratio) || 0) / total >= 0.9999) {
        const rgb = hexToRgb(part.hex);
        const hex = rgbToHex(rgb);
        return { hex, lab: hexToLab(hex), rgb };
      }
    }

    let ksR = 0;
    let ksG = 0;
    let ksB = 0;
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      const rgb = hexToRgb(part.hex);
      const weight = (Number(part.ratio) || 0) / total;
      ksR += kOverS(srgbToLinear(rgb.r)) * weight;
      ksG += kOverS(srgbToLinear(rgb.g)) * weight;
      ksB += kOverS(srgbToLinear(rgb.b)) * weight;
    }

    const rgb = {
      r: linearToSrgb(reflectanceFromKS(ksR)),
      g: linearToSrgb(reflectanceFromKS(ksG)),
      b: linearToSrgb(reflectanceFromKS(ksB))
    };
    const hex = rgbToHex(rgb);
    const lab = hexToLab(hex);
    return { hex, lab, rgb };
  }

  const DEFAULT_V7_PARAMS = {
    YN_N: 3.0,
    L_BASE_SLOPE: -0.0477,
    L_BASE_INTERCEPT: -2.112,
    L_KNEE: 15,
    L_KNEE_SLOPE: -0.06,
    C_SLOPE: 0.278,
    C_INTERCEPT: -15.58,
    HUE_CENTER: 210,
    HUE_FALLOFF: 30,
    HUE_PEAK: 10.38,
    PEAK_STRENGTH: 1.375
  };

  function normalizeParts(parts, callerName) {
    if (!Array.isArray(parts) || parts.length === 0) {
      throw new Error(callerName + ": parts must not be empty");
    }

    const total = parts.reduce((sum, part) => sum + (Number(part.ratio) || 0), 0);
    if (total <= 0) {
      throw new Error(callerName + ": ratios must sum to a positive value");
    }

    return parts.map((part) => {
      const ratio = Number(part.ratio) || 0;
      if (ratio < 0) {
        throw new Error(callerName + ": negative ratio for " + part.hex);
      }
      return { hex: part.hex, ratio: ratio / total };
    });
  }

  function mixFilamentsWithParams(parts, params) {
    const normalized = normalizeParts(parts, "mixFilaments");

    for (let i = 0; i < normalized.length; i += 1) {
      const part = normalized[i];
      if (part.ratio >= 0.9999) {
        const lab = hexToLab(part.hex);
        const rgb = hexToRgb(part.hex);
        return { hex: rgbToHex(rgb), lab, rgb };
      }
    }

    const baseRgb = yuleNielsenMix(normalized, params.YN_N);
    const baseLab = hexToLab(rgbToHex(baseRgb));
    const lightnesses = normalized.map((part) => hexToLab(part.hex).L);
    const lGap = Math.max.apply(null, lightnesses) - Math.min.apply(null, lightnesses);

    const count = normalized.length;
    const ratioProduct = normalized.reduce((product, part) => product * part.ratio, 1);
    const wRaw = Math.pow(count, count) * ratioProduct;
    const weight = clamp(wRaw, 0, 1) * params.PEAK_STRENGTH;

    let dL = (params.L_BASE_SLOPE * lGap) + params.L_BASE_INTERCEPT;
    if (lGap > params.L_KNEE) {
      dL += params.L_KNEE_SLOPE * (lGap - params.L_KNEE);
    }
    const newL = baseLab.L + (dL * weight);

    const baseC = chroma(baseLab);
    let aOut = baseLab.a;
    let bOut = baseLab.b;
    if (baseC >= 0.01) {
      const targetDC = ((params.C_SLOPE * newL) + params.C_INTERCEPT) * weight;
      const newC = Math.max(0, baseC + targetDC);
      const scale = newC / baseC;
      aOut = baseLab.a * scale;
      bOut = baseLab.b * scale;
    }

    const newC = Math.hypot(aOut, bOut);
    if (newC >= 1) {
      const predHue = (((Math.atan2(bOut, aOut) * 180) / Math.PI) + 360) % 360;
      const distFromCenter = Math.abs(predHue - params.HUE_CENTER);
      if (distFromCenter < params.HUE_FALLOFF) {
        const hCorr = params.HUE_PEAK * (1 - (distFromCenter / params.HUE_FALLOFF)) * weight;
        const newHueRad = (((predHue + hCorr) % 360) * Math.PI) / 180;
        aOut = newC * Math.cos(newHueRad);
        bOut = newC * Math.sin(newHueRad);
      }
    }

    const lab = { L: newL, a: aOut, b: bOut };
    const hex = labToHex(lab);
    const rgb = hexToRgb(hex);
    return { hex, lab, rgb };
  }

  function mixFilaments(parts) {
    return mixFilamentsWithParams(parts, DEFAULT_V7_PARAMS);
  }

  window.PrusaFdmMixer = {
    mixFilaments,
    mixFilamentsWithParams,
    mixYuleNielsen,
    mixKubelkaMunk,
    yuleNielsenMix,
    hexToRgb,
    rgbToHex,
    hexToLab,
    labToHex,
    chroma,
    hueDegrees,
    DEFAULT_V7_PARAMS
  };
}());

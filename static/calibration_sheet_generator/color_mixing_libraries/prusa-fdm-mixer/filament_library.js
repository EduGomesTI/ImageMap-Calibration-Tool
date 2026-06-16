/* global window */

(function () {
  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function rgbToHex(rgb) {
    function channel(value) {
      return clamp(Math.round(Number(value) || 0), 0, 255).toString(16).padStart(2, "0");
    }
    return "#" + channel(rgb[0]) + channel(rgb[1]) + channel(rgb[2]);
  }

  function partsFromRequest(request) {
    const colors = Array.isArray(request && request.colors) ? request.colors : [];
    const weights = Array.isArray(request && request.weights) ? request.weights : [];
    const parts = [];
    for (let i = 0; i < colors.length; i += 1) {
      const color = colors[i];
      const weight = Math.max(0, Number(weights[i]) || 0);
      if (!Array.isArray(color) || color.length < 3 || weight <= 0) {
        continue;
      }
      parts.push({ hex: rgbToHex(color), ratio: weight });
    }
    return parts;
  }

  function mixWith(mixerFn, request) {
    if (!window.PrusaFdmMixer || typeof mixerFn !== "function") {
      return null;
    }
    const parts = partsFromRequest(request);
    if (!parts.length) {
      return null;
    }
    const result = mixerFn(parts);
    return result && result.hex ? result.hex : null;
  }

  window.registerFilamentColorMixerLibrary({
    id: "prusa-fdm-mixer",
    label: "Prusa FDM Mixer",
    scripts: [
      "prusa_fdm_mixer.js"
    ],
    mixers: [
      {
        id: "calibrated-v7",
        label: "Prusa FDM Mixer",
        mix(context, request) {
          return mixWith(window.PrusaFdmMixer && window.PrusaFdmMixer.mixFilaments, request);
        }
      },
      {
        id: "yule-nielsen",
        label: "Yule-Nielsen",
        mix(context, request) {
          return mixWith(window.PrusaFdmMixer && window.PrusaFdmMixer.mixYuleNielsen, request);
        }
      },
      {
        id: "kubelka-munk",
        label: "Kubelka-Munk",
        mix(context, request) {
          return mixWith(window.PrusaFdmMixer && window.PrusaFdmMixer.mixKubelkaMunk, request);
        }
      }
    ]
  });
}());

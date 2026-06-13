/* global window, document */

(function () {
  const ROOT_FOLDER = "color_mixing_libraries";
  const ENTRY_FILE = "filament_library.js";

  const registry = {
    loadPromise: null,
    libraries: [],
    mixers: [],
    errors: [],
    pendingRegistrations: [],
    loadingFolder: ""
  };
  const scriptPromises = new Map();
  const mixerIds = new Set();

  function toUrl(path, baseUrl) {
    return new URL(String(path || ""), baseUrl || document.baseURI).href;
  }

  function loadScript(path, baseUrl) {
    const url = toUrl(path, baseUrl);
    if (scriptPromises.has(url)) {
      return scriptPromises.get(url);
    }

    const promise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = url;
      script.async = false;
      script.onload = () => resolve(url);
      script.onerror = () => reject(new Error(`Could not load color mixing script: ${url}`));
      document.head.appendChild(script);
    });

    scriptPromises.set(url, promise);
    return promise;
  }

  function currentScriptBaseUrl() {
    const script = document.currentScript;
    if (script && script.src) {
      return toUrl(".", script.src);
    }
    return document.baseURI;
  }

  function normalizeId(value, fallback) {
    const id = String(value || fallback || "").trim();
    return id || String(fallback || "mixer").trim();
  }

  function normalizeFolderList() {
    const raw = window.FILAMENT_COLOR_MIXING_LIBRARY_FOLDERS || window.FILAMENT_MIXING_LIBRARY_FOLDERS || [];
    if (!Array.isArray(raw)) {
      return [];
    }

    const seen = new Set();
    const folders = [];
    raw.forEach((entry) => {
      const folder = normalizeId(typeof entry === "string" ? entry : (entry && (entry.folder || entry.name)), "");
      if (!folder || seen.has(folder)) {
        return;
      }
      seen.add(folder);
      folders.push(folder);
    });
    return folders;
  }

  function normalizeDefaultId() {
    return normalizeId(
      window.FILAMENT_COLOR_MIXING_DEFAULT_MIXER ||
        window.FILAMENT_COLOR_MIXING_DEFAULT_MIXER_ID ||
        "",
      ""
    );
  }

  function normalizeDefaultLibraryId() {
    return normalizeId(
      window.FILAMENT_COLOR_MIXING_DEFAULT_LIBRARY ||
        window.FILAMENT_COLOR_MIXING_DEFAULT_LIBRARY_ID ||
        "",
      ""
    );
  }

  function registerNormalizedLibrary(library, baseUrl, folderName) {
    const libraryId = normalizeId(library.id || library.folder || folderName || library.name, `library-${registry.libraries.length + 1}`);
    const libraryLabel = String(library.label || library.name || libraryId).trim();
    const normalizedLibrary = {
      id: libraryId,
      folderName: folderName || "",
      label: libraryLabel,
      baseUrl,
      source: library
    };

    registry.libraries.push(normalizedLibrary);

    const mixers = Array.isArray(library.mixers) ? library.mixers : [];
    mixers.forEach((mixer, index) => {
      if (!mixer || typeof mixer !== "object") {
        return;
      }
      const localId = normalizeId(mixer.id || mixer.name, `mixer-${index + 1}`);
      const fullId = localId.indexOf(":") >= 0 ? localId : `${libraryId}:${localId}`;
      if (mixerIds.has(fullId)) {
        registry.errors.push(new Error(`Duplicate color mixer id ignored: ${fullId}`));
        return;
      }
      mixerIds.add(fullId);
      registry.mixers.push(Object.assign({}, mixer, {
        id: fullId,
        localId,
        libraryId,
        libraryFolder: normalizedLibrary.folderName,
        libraryLabel,
        library: normalizedLibrary,
        baseUrl,
        label: String(mixer.label || mixer.name || localId).trim()
      }));
    });
  }

  function registerLibrary(library) {
    const baseUrl = currentScriptBaseUrl();
    const folderName = registry.loadingFolder;
    const promise = Promise.resolve()
      .then(() => {
        const scripts = Array.isArray(library && library.scripts) ? library.scripts : [];
        return scripts.reduce((chain, scriptPath) => (
          chain.then(() => loadScript(scriptPath, baseUrl))
        ), Promise.resolve());
      })
      .then(() => registerNormalizedLibrary(library || {}, baseUrl, folderName))
      .catch((err) => {
        registry.errors.push(err);
        if (window.console && typeof window.console.warn === "function") {
          window.console.warn("Color mixing library could not be registered.", err);
        }
      });

    registry.pendingRegistrations.push(promise);
    return promise;
  }

  function loadListedLibraries() {
    if (registry.loadPromise) {
      return registry.loadPromise;
    }

    registry.loadPromise = Promise.resolve()
      .then(() => normalizeFolderList())
      .then((folders) => folders.reduce((chain, folder) => {
        const entryUrl = `${ROOT_FOLDER}/${folder}/${ENTRY_FILE}`;
        return chain.then(() => {
          registry.loadingFolder = folder;
          return loadScript(entryUrl).catch((err) => {
            registry.errors.push(err);
            if (window.console && typeof window.console.warn === "function") {
              window.console.warn(`Color mixing library "${folder}" could not be loaded.`, err);
            }
          }).then(() => {
            registry.loadingFolder = "";
          });
        });
      }, Promise.resolve()))
      .then(() => Promise.all(registry.pendingRegistrations))
      .then(() => registry.mixers.slice());

    return registry.loadPromise;
  }

  function getMixers() {
    return registry.mixers.slice();
  }

  function getMixerById(id) {
    const target = String(id || "");
    return registry.mixers.find((mixer) => mixer.id === target) || null;
  }

  function getDefaultMixerId() {
    const defaultMixerId = normalizeDefaultId();
    if (defaultMixerId && getMixerById(defaultMixerId)) {
      return defaultMixerId;
    }

    const defaultLibraryId = normalizeDefaultLibraryId();
    if (defaultLibraryId) {
      const mixer = registry.mixers.find((entry) => (
        entry.libraryId === defaultLibraryId || entry.libraryFolder === defaultLibraryId
      ));
      if (mixer) {
        return mixer.id;
      }
    }

    return registry.mixers.length ? registry.mixers[0].id : "";
  }

  function getErrors() {
    return registry.errors.slice();
  }

  window.FilamentColorMixing = {
    registerLibrary,
    loadListedLibraries,
    getMixers,
    getMixerById,
    getDefaultMixerId,
    getErrors,
    loadScript
  };
  window.registerFilamentColorMixerLibrary = registerLibrary;
}());

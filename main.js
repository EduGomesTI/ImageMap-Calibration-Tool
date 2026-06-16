const { app, BrowserWindow, protocol, shell } = require("electron");
const electronDl = require("electron-dl");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const staticRoot = path.join(__dirname, "static");
const appScheme = "imagemap-calibration";
const appHost = "app";
const appOrigin = `${appScheme}://${appHost}`;
let mainWindow;

protocol.registerSchemesAsPrivileged([
  {
    scheme: appScheme,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

electronDl({
  saveAs: false,
  overwrite: false,
  openFolderWhenDone: false
});

const contentTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".gif", "image/gif"],
  [".html", "text/html; charset=utf-8"],
  [".ico", "image/x-icon"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".map", "application/json; charset=utf-8"],
  [".otf", "font/otf"],
  [".png", "image/png"],
  [".svg", "image/svg+xml; charset=utf-8"],
  [".wasm", "application/wasm"],
  [".webp", "image/webp"]
]);

function statusResponse(status, message) {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function fileResponse(body, filePath) {
  const contentType = contentTypes.get(path.extname(filePath).toLowerCase()) || "application/octet-stream";
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cross-Origin-Embedder-Policy": "unsafe-none",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function headResponse(filePath, byteLength) {
  const contentType = contentTypes.get(path.extname(filePath).toLowerCase()) || "application/octet-stream";
  return new Response(null, {
    status: 200,
    headers: {
      "Content-Length": String(byteLength),
      "Content-Type": contentType,
      "Cross-Origin-Embedder-Policy": "unsafe-none",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function resolveStaticPath(requestUrl) {
  const url = new URL(requestUrl);
  if (!isAppUrl(url)) {
    return null;
  }

  const decodedPath = decodeURIComponent(url.pathname);
  const relativePath = decodedPath === "/" ? "/index.html" : decodedPath;
  const resolvedPath = path.resolve(staticRoot, `.${relativePath}`);
  const rootWithSeparator = `${staticRoot}${path.sep}`;

  if (resolvedPath !== staticRoot && !resolvedPath.startsWith(rootWithSeparator)) {
    return null;
  }

  return resolvedPath;
}

function isAppUrl(value) {
  let url;
  try {
    url = value instanceof URL ? value : new URL(value);
  } catch (error) {
    return false;
  }
  return url.protocol === `${appScheme}:` && url.hostname === appHost;
}

async function serveStaticFile(filePath, method) {
  let stat;
  try {
    stat = await fs.promises.stat(filePath);
  } catch (error) {
    return statusResponse(error.code === "ENOENT" ? 404 : 500, error.code === "ENOENT" ? "Not found" : "Server error");
  }

  if (stat.isDirectory()) {
    return serveStaticFile(path.join(filePath, "index.html"), method);
  }

  if (!stat.isFile()) {
    return statusResponse(404, "Not found");
  }

  if (method === "HEAD") {
    return headResponse(filePath, stat.size);
  }

  return fileResponse(await fs.promises.readFile(filePath), filePath);
}

async function handleAppProtocol(request) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return statusResponse(405, "Method not allowed");
  }

  let filePath;
  try {
    filePath = resolveStaticPath(request.url);
  } catch (error) {
    return statusResponse(400, "Bad request");
  }

  if (!filePath) {
    return statusResponse(403, "Forbidden");
  }

  return serveStaticFile(filePath, request.method);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 980,
    minWidth: 1100,
    minHeight: 760,
    title: "ImageMap Calibration Tool",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.loadURL(`${appOrigin}/`);
}

app.whenReady().then(async () => {
  protocol.handle(appScheme, handleAppProtocol);
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

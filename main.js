/*!
 * OrbMiner v1.8.12 - Discord Quest and Orbs companion
 * Copyright (c) 2026 OrbMiner - supertrio17
 * Licensed under MIT.
 */

const { app, BrowserWindow, ipcMain, clipboard, shell, Tray, Menu, nativeImage, Notification, nativeTheme, screen } = require("electron");

const { execFileSync, spawn } = require("child_process");
const { Readable, Transform } = require("stream");
const { pipeline } = require("stream/promises");
const fs = require("fs");
const path = require("path");
const os = require("os");
const net = require("net");
const crypto = require("crypto");
const WebSocket = require("ws");

// All installed OrbMiner releases share one user-data directory and therefore
// one Electron single-instance lock. This avoids parallel versions competing
// for the Discord session or registering multiple startup entries.
const STABLE_USER_DATA = path.join(app.getPath("appData"), "OrbMiner");
app.setPath("userData", STABLE_USER_DATA);
// Keep Chromium caches/session files beside settings and updater diagnostics rather than
// creating a second OrbMiner runtime tree under LocalAppData.
app.setPath("sessionData", STABLE_USER_DATA);
if (process.platform === "win32") app.setAppUserModelId("com.supertrio17.orbminer");

const VERSION = "1.8.12";
const UPDATE_REPOSITORY = "supertrio17/OrbMiner";
const UPDATE_API_URL = `https://api.github.com/repos/${UPDATE_REPOSITORY}/releases/latest`;
const UPDATE_RELEASES_URL = `https://github.com/${UPDATE_REPOSITORY}/releases/latest`;
const MAX_UPDATE_INSTALLER_BYTES = 350 * 1024 * 1024;
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const UPDATE_DIAGNOSTICS_FILE = "update-process.log";
const WINDOW_STATE_FILE = "window-state.json";

// 9222 is the conventional CDP port, which is exactly why it is so often taken
// by some other Electron app. We try it first and fall back to a free one.
const DEFAULT_PORT = 9222;
const PORT_RANGE_END = 9260;

const EVENT_TAG = "__ORBMINER__";
const ALIVE_TIMEOUT_MS = 90 * 1000;   // no engine event for this long -> re-inject
const RECONNECT_TRIES = 20;           // Discord restarts (updates) are survivable

let win = null;
const state = {
  running: false,
  stopping: false,      // user pressed Stop: do not auto-reconnect
  ws: null,
  msgId: 0,
  port: 0,
  session: "",
  target: null,
  readyPoll: null,
  watchdog: null,
  lastEventAt: 0,
  injecting: false,
  injected: false,
  pending: new Map()    // CDP message id -> handler
};

const DEFAULT_SETTINGS = Object.freeze({
  launchAtLogin: false,
  autoStartFarming: false,
  minimizeToTray: false,
  theme: "system",
  themePreferenceVersion: 1,
  prioritizeOrbs: true,
  orbOnly: false,
  excludedQuestIds: [],
  questOrder: []
});
let appSettings = { ...DEFAULT_SETTINGS };
let tray = null;
let isQuitting = false;

function migrateLegacyUserData() {
  const target = app.getPath("userData");
  const roots = [app.getPath("appData"), process.env.LOCALAPPDATA].filter(Boolean);
  const normalizedTarget = path.resolve(target).toLowerCase();
  const legacyDirs = roots.flatMap((root) =>
    ["OrbSniper", "orbsniper", "orbminer"].map(name => path.join(root, name))
  );
  const files = ["settings.json", "port.json"];
  try { fs.mkdirSync(target, { recursive: true }); } catch (_) {}
  for (const legacy of new Set(legacyDirs)) {
    if (path.resolve(legacy).toLowerCase() === normalizedTarget || !fs.existsSync(legacy)) continue;
    for (const name of files) {
      const from = path.join(legacy, name);
      const to = path.join(target, name);
      if (!fs.existsSync(to) && fs.existsSync(from)) {
        try { fs.copyFileSync(from, to); } catch (_) {}
      }
    }
  }
}
function cleanupLegacyRuntimeFolders() {
  const roots = [app.getPath("appData"), process.env.LOCALAPPDATA].filter(Boolean);
  const profileNames = ["OrbMiner", "orbminer", "OrbSniper", "orbsniper"];
  const stable = path.resolve(STABLE_USER_DATA).toLowerCase();
  const isPackagedRuntime = (directory) =>
    fs.existsSync(path.join(directory, "OrbMiner.exe")) &&
    fs.existsSync(path.join(directory, "resources", "app.asar"));

  for (const base of roots) {
    for (const name of profileNames) {
      const directory = path.join(base, name);
      if (!fs.existsSync(directory)) continue;
      const isStableProfile = path.resolve(directory).toLowerCase() === stable;
      if (!isStableProfile && isPackagedRuntime(directory)) {
        try { fs.rmSync(directory, { recursive: true, force: true }); } catch (_) {}
        continue;
      }
      // Old Squirrel/portable runtimes used versioned app-* subdirectories.
      try {
        for (const child of fs.readdirSync(directory)) {
          if (!/^app-\d+(?:\.\d+)+$/i.test(child)) continue;
          const runtime = path.join(directory, child);
          if (isPackagedRuntime(runtime)) {
            try { fs.rmSync(runtime, { recursive: true, force: true }); } catch (_) {}
          }
        }
      } catch (_) {}
    }
  }
}
function cleanIdList(value) {
  return Array.isArray(value)
    ? [...new Set(value.map(v => String(v)).filter(v => v && v.length <= 64))].slice(0, 300)
    : [];
}
function normalizeSettings(value) {
  const v = value && typeof value === "object" ? value : {};
  // The previous default was Dark. Treat that legacy implicit value as System
  // once, while preserving an explicit preference after this migration.
  const theme = v.themePreferenceVersion === 1
    ? (["system", "light", "dark"].includes(v.theme) ? v.theme : "system")
    : (v.theme === "light" ? "light" : "system");
  return {
    autoStartFarming: v.autoStartFarming === true,
    launchAtLogin: v.launchAtLogin === true || v.autoStartFarming === true,
    minimizeToTray: v.minimizeToTray === true,
    theme,
    themePreferenceVersion: 1,
    prioritizeOrbs: v.prioritizeOrbs !== false,
    orbOnly: v.orbOnly === true,
    excludedQuestIds: cleanIdList(v.excludedQuestIds),
    questOrder: cleanIdList(v.questOrder)
  };
}
function settingsPath() {
  try { return path.join(app.getPath("userData"), "settings.json"); }
  catch (_) { return null; }
}
function readSettings() {
  try {
    const file = settingsPath();
    if (file && fs.existsSync(file)) return normalizeSettings(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch (_) {}
  return { ...DEFAULT_SETTINGS };
}
function writeSettings() {
  try {
    const file = settingsPath();
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(appSettings, null, 2), "utf8");
  } catch (e) {
    uiLog("[!] Could not save settings: " + ((e && e.message) || e));
  }
}
function questPreferences() {
  return {
    prioritizeOrbs: appSettings.prioritizeOrbs,
    orbOnly: appSettings.orbOnly,
    excludedQuestIds: appSettings.excludedQuestIds.slice(),
    questOrder: appSettings.questOrder.slice()
  };
}
function syncEnginePreferences() {
  if (!state.running || !state.ws || state.ws.readyState !== WebSocket.OPEN) return;
  const value = JSON.stringify(questPreferences());
  evalInPage(`window.__ORB_PREFERENCES__ = ${value}; if (window.__ORB__) window.__ORB__.preferences = window.__ORB_PREFERENCES__;`);
}
function cleanupLegacyStartupEntries() {
  if (process.platform !== "win32") return;
  const runKey = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  try {
    const output = execFileSync("reg.exe", ["query", runKey], {
      encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"]
    });
    for (const line of output.split(/\r?\n/)) {
      const match = line.match(/^\s*(.+?)\s+REG_(?:SZ|EXPAND_SZ)\s+(.+)$/i);
      if (!match) continue;
      const valueName = match[1].trim();
      const command = match[2].trim();
      const isOrbMinerEntry = /^(?:OrbMiner|OrbSniper)(?:[ _-].*)?$/i.test(valueName) ||
        /(?:OrbMiner|OrbSniper)(?:\.exe)?(?:["\s]|$)/i.test(command);
      if (!isOrbMinerEntry) continue;
      try {
        execFileSync("reg.exe", ["delete", runKey, "/v", valueName, "/f"], {
          windowsHide: true, stdio: "ignore"
        });
      } catch (_) {}
    }
  } catch (_) {}

  const startupDirectory = path.join(
    app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "Startup"
  );
  try {
    for (const name of fs.readdirSync(startupDirectory)) {
      if (!/orb(?:miner|sniper)/i.test(name) || !/\.lnk$/i.test(name)) continue;
      try { fs.rmSync(path.join(startupDirectory, name), { force: true }); } catch (_) {}
    }
  } catch (_) {}
}
function applyStartupSetting() {
  if (process.platform !== "win32") return;
  try {
    cleanupLegacyStartupEntries();
    const args = app.isPackaged ? [] : [app.getAppPath()];
    if (appSettings.autoStartFarming) args.push("--autostart");
    if (appSettings.minimizeToTray) args.push("--hidden");

    // Recreate exactly one stable entry, always pointing to this installation.
    app.setLoginItemSettings({ openAtLogin: false, name: "OrbSniper", path: process.execPath, args: [] });
    app.setLoginItemSettings({ openAtLogin: false, name: "OrbMiner", path: process.execPath, args: [] });
    if (appSettings.launchAtLogin) {
      app.setLoginItemSettings({ openAtLogin: true, name: "OrbMiner", path: process.execPath, args });
    }
  } catch (e) {
    uiLog("[!] Could not update Windows startup setting: " + ((e && e.message) || e));
  }
}
function ensureTray() {
  if (tray) return true;
  if (process.platform !== "win32") return false;
  try {
    const image = nativeImage.createFromPath(path.join(__dirname, "icon.ico"));
    if (!image || image.isEmpty()) return false;
    tray = new Tray(image.resize({ width: 16, height: 16 }));
    tray.setToolTip("OrbMiner");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Open OrbMiner", click: showMainWindow },
      { type: "separator" },
      { label: state.running ? "Quest worker: running" : "Quest worker: stopped", enabled: false },
      { type: "separator" },
      { label: "Quit", click: quitApplication }
    ]));
    tray.on("click", showMainWindow);
    tray.on("double-click", showMainWindow);
    return true;
  } catch (_) {
    tray = null;
    return false;
  }
}
function syncTray() {
  if (appSettings.minimizeToTray) ensureTray();
  else if (tray) { try { tray.destroy(); } catch (_) {} tray = null; }
}
function updateTrayStatus() {
  if (!tray) return;
  try {
    tray.setToolTip(state.running ? "OrbMiner — running" : "OrbMiner — stopped");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Open OrbMiner", click: showMainWindow },
      { type: "separator" },
      { label: state.running ? "Quest worker: running" : "Quest worker: stopped", enabled: false },
      { type: "separator" },
      { label: "Quit", click: quitApplication }
    ]));
  } catch (_) {}
}
function showMainWindow() {
  if (!win || win.isDestroyed()) return;
  win.show();
  if (win.isMinimized()) win.restore();
  win.focus();
}
function hideMainWindow() {
  if (!win || win.isDestroyed()) return false;
  if (appSettings.minimizeToTray && ensureTray()) { win.hide(); return true; }
  win.minimize();
  return false;
}
function quitApplication() {
  if (isQuitting) return;
  isQuitting = true;
  const wasRunning = state.running;
  if (wasRunning) stopFlow();
  if (tray) { try { tray.destroy(); } catch (_) {} tray = null; }
  // Let the stop flag reach Discord before Electron tears down its CDP socket.
  if (wasRunning) setTimeout(() => app.quit(), 350);
  else app.quit();
}
function saveSettings(patch) {
  appSettings = normalizeSettings({ ...appSettings, ...(patch && typeof patch === "object" ? patch : {}) });
  writeSettings();
  applyStartupSetting();
  syncTray();
  syncEnginePreferences();
  return { ...appSettings };
}


/* ---------- GitHub release updates ---------- */
let pendingUpdate = null;
let notifiedUpdateVersion = null;
let updateInitialTimeout = null;
let updateInterval = null;
let updateInstallInProgress = false;

function releaseVersion(release) {
  const text = `${release && release.tag_name || ""} ${release && release.name || ""}`;
  const match = text.match(/(?:^|[^0-9])v?(\d+)\.(\d+)\.(\d+)(?:[^0-9]|$)/i);
  return match ? match.slice(1).map(Number).join(".") : null;
}
function compareReleaseVersions(a, b) {
  const left = String(a).split(".").map((n) => Number(n) || 0);
  const right = String(b).split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff) return diff;
  }
  return 0;
}
function releaseAssetUrlIsTrusted(value) {
  try {
    const u = new URL(String(value || ""));
    return u.protocol === "https:" && u.hostname === "github.com" &&
      /^\/supertrio17\/OrbMiner\/releases\/download\//.test(u.pathname);
  } catch (_) {
    return false;
  }
}
function updateDiagnostic(message, details) {
  try {
    const directory = path.join(app.getPath("userData"), "updates");
    fs.mkdirSync(directory, { recursive: true });
    const logPath = path.join(directory, UPDATE_DIAGNOSTICS_FILE);
    const extra = details === undefined ? "" : " " + JSON.stringify(details);
    fs.appendFileSync(logPath,
      "[" + new Date().toISOString() + "] " + String(message) + extra + "\r\n", "utf8");
    return logPath;
  } catch (_) {
    return null;
  }
}
function updateDiagnosticPath() {
  return path.join(app.getPath("userData"), "updates", UPDATE_DIAGNOSTICS_FILE);
}
function releaseAssetSha256(asset) {
  const match = String(asset && asset.digest || "").match(/^sha256:([a-f0-9]{64})$/i);
  return match ? match[1].toLowerCase() : null;
}
function checksumTextSha256(value) {
  const match = String(value || "").match(/\b([a-f0-9]{64})\b/i);
  return match ? match[1].toLowerCase() : null;
}
function safeUrlOrigin(value) {
  try { return new URL(String(value || "")).origin; } catch (_) { return "unavailable"; }
}
function publishUpdate(release) {
  const version = releaseVersion(release);
  if (!version || compareReleaseVersions(version, VERSION) <= 0 || version === notifiedUpdateVersion) return;

  const installerName = "OrbMiner-Setup-" + version + ".exe";
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const installer = assets.find((a) => a && a.name === installerName && a.state === "uploaded");
  const checksum = assets.find((a) => a && a.name === installerName + ".sha256" && a.state === "uploaded");
  const installerDigest = releaseAssetSha256(installer);
  const checksumUrl = checksum && releaseAssetUrlIsTrusted(checksum.browser_download_url)
    ? checksum.browser_download_url : null;

  // Prefer GitHub's SHA-256 digest in the release API response. The sidecar is
  // retained as a fallback for older releases or API responses without digest.
  if (!installer || !installer.size || installer.size > MAX_UPDATE_INSTALLER_BYTES ||
      !releaseAssetUrlIsTrusted(installer.browser_download_url) ||
      (!installerDigest && !checksumUrl)) return;

  notifiedUpdateVersion = version;
  pendingUpdate = {
    version,
    installerName,
    installerSize: installer.size,
    installerUrl: installer.browser_download_url,
    installerDigest,
    checksumUrl
  };
  updateDiagnostic("Update available", {
    appVersion: VERSION,
    targetVersion: version,
    installerSize: installer.size,
    releaseDigestAvailable: Boolean(installerDigest),
    checksumFallbackAvailable: Boolean(checksumUrl)
  });
  send("app:update-available", { version });
  try {
    if (Notification.isSupported()) {
      const notice = new Notification({
        title: "OrbMiner update available",
        body: "Version " + version + " is ready. Open OrbMiner to download and install it."
      });
      notice.on("click", showMainWindow);
      notice.show();
    }
  } catch (_) {}
}
async function downloadUpdateInstaller() {
  if (!pendingUpdate) throw new Error("No verified OrbMiner update is available.");
  const update = { ...pendingUpdate };
  const updateDir = path.join(app.getPath("userData"), "updates");
  fs.mkdirSync(updateDir, { recursive: true });
  const destination = path.join(updateDir, update.installerName);
  const partial = destination + ".part";
  const logPath = updateDiagnosticPath();

  updateDiagnostic("Download attempt started", {
    appVersion: VERSION,
    targetVersion: update.version,
    installerName: update.installerName,
    expectedSize: update.installerSize,
    expectedDigestAvailable: Boolean(update.installerDigest),
    checksumFallbackAvailable: Boolean(update.checksumUrl)
  });

  try { fs.rmSync(partial, { force: true }); } catch (_) {}
  try { fs.rmSync(destination, { force: true }); } catch (_) {}

  send("app:update-status", { stage: "downloading", downloadedBytes: 0, totalBytes: update.installerSize || 0, percent: 0 });
  const controller = new AbortController();
  const downloadTimeout = setTimeout(() => controller.abort(), 5 * 60 * 1000);
  try {
    updateDiagnostic("Requesting installer asset", { urlOrigin: safeUrlOrigin(update.installerUrl) });
    const response = await fetch(update.installerUrl, {
      headers: { "User-Agent": "OrbMiner/" + VERSION, Accept: "application/octet-stream" },
      signal: controller.signal,
      redirect: "follow"
    });
    updateDiagnostic("Installer response received", {
      status: response.status,
      ok: response.ok,
      redirected: response.redirected,
      finalOrigin: safeUrlOrigin(response.url),
      contentLength: response.headers.get("content-length") || null,
      contentType: response.headers.get("content-type") || null
    });
    if (!response.ok || !response.body) {
      throw new Error("Installer download failed (HTTP " + response.status + ").");
    }
    const contentLength = Number(response.headers.get("content-length") || 0);
    if ((contentLength && contentLength > MAX_UPDATE_INSTALLER_BYTES) ||
        (update.installerSize && update.installerSize > MAX_UPDATE_INSTALLER_BYTES)) {
      throw new Error("The installer is larger than the allowed download size.");
    }

    const totalBytes = update.installerSize || contentLength || 0;
    let downloadedBytes = 0;
    let lastProgressPercent = 0;
    let lastProgressAt = Date.now();
    send("app:update-status", { stage: "downloading", downloadedBytes, totalBytes, percent: totalBytes ? 0 : null });
    const progressStream = new Transform({
      transform(chunk, encoding, callback) {
        downloadedBytes += chunk.length;
        const percent = totalBytes > 0
          ? Math.min(100, Math.floor((downloadedBytes / totalBytes) * 100))
          : null;
        const now = Date.now();
        if (percent !== lastProgressPercent || now - lastProgressAt >= 200) {
          lastProgressPercent = percent;
          lastProgressAt = now;
          send("app:update-status", { stage: "downloading", downloadedBytes, totalBytes, percent });
        }
        callback(null, chunk);
      }
    });
    await pipeline(
      Readable.fromWeb(response.body),
      progressStream,
      fs.createWriteStream(partial, { flags: "w" })
    );
    const downloaded = fs.statSync(partial).size;
    updateDiagnostic("Installer download completed", {
      downloadedBytes: downloaded,
      expectedBytes: update.installerSize || null
    });
    if (!Number.isSafeInteger(downloaded) || downloaded <= 0) {
      throw new Error("The downloaded installer is empty or has an invalid size.");
    }
    if (downloaded > MAX_UPDATE_INSTALLER_BYTES) {
      throw new Error("The downloaded installer is larger than the allowed download size.");
    }
    if (update.installerSize && downloaded !== update.installerSize) {
      throw new Error("Installer size mismatch: expected " + update.installerSize +
        " bytes but received " + downloaded + " bytes.");
    }
  } catch (error) {
    updateDiagnostic("Installer download failed", {
      name: String(error && error.name || "Error"),
      message: String(error && error.message || error),
      code: error && error.code ? String(error.code) : null
    });
    try { fs.rmSync(partial, { force: true }); } catch (_) {}
    throw new Error("Installer download failed: " + String(error && error.message || error) +
      " Diagnostics: " + logPath);
  } finally {
    clearTimeout(downloadTimeout);
  }

  send("app:update-status", { stage: "verifying" });
  try {
    let expected = update.installerDigest;
    if (expected) {
      updateDiagnostic("Using SHA-256 digest from GitHub release metadata.");
    } else {
      if (!update.checksumUrl) throw new Error("GitHub did not provide an installer digest or checksum URL.");
      updateDiagnostic("Fetching checksum sidecar", { urlOrigin: safeUrlOrigin(update.checksumUrl) });
      const checksumResponse = await fetch(update.checksumUrl, {
        headers: { "User-Agent": "OrbMiner/" + VERSION, Accept: "text/plain" },
        signal: AbortSignal.timeout(30000),
        redirect: "follow"
      });
      updateDiagnostic("Checksum response received", {
        status: checksumResponse.status,
        ok: checksumResponse.ok,
        redirected: checksumResponse.redirected,
        finalOrigin: safeUrlOrigin(checksumResponse.url),
        contentType: checksumResponse.headers.get("content-type") || null
      });
      if (!checksumResponse.ok) {
        throw new Error("Could not download the installer checksum (HTTP " + checksumResponse.status + ").");
      }
      const checksumText = await checksumResponse.text();
      expected = checksumTextSha256(checksumText);
      updateDiagnostic("Checksum sidecar parsed", {
        digestFound: Boolean(expected),
        responseCharacters: checksumText.length
      });
      if (!expected) throw new Error("The release checksum file does not contain a valid SHA-256 digest.");
    }

    updateDiagnostic("Computing downloaded installer SHA-256", {
      downloadedBytes: fs.statSync(partial).size
    });
    const hash = crypto.createHash("sha256");
    for await (const chunk of fs.createReadStream(partial)) hash.update(chunk);
    const actual = hash.digest("hex");
    const actualBytes = Buffer.from(actual, "hex");
    const expectedBytes = Buffer.from(expected, "hex");
    updateDiagnostic("Installer SHA-256 computed", {
      expected: expected,
      actual: actual,
      matches: crypto.timingSafeEqual(actualBytes, expectedBytes)
    });
    if (!crypto.timingSafeEqual(actualBytes, expectedBytes)) {
      throw new Error("Installer checksum mismatch. The downloaded file was rejected.");
    }

    fs.renameSync(partial, destination);
    updateDiagnostic("Installer verified and moved into place", {
      destinationName: update.installerName,
      bytes: fs.statSync(destination).size
    });
  } catch (error) {
    updateDiagnostic("Installer verification failed", {
      name: String(error && error.name || "Error"),
      message: String(error && error.message || error),
      code: error && error.code ? String(error.code) : null
    });
    try { fs.rmSync(partial, { force: true }); } catch (_) {}
    try { fs.rmSync(destination, { force: true }); } catch (_) {}
    throw new Error("Installer verification failed: " + String(error && error.message || error) +
      " Diagnostics: " + logPath);
  }
  return destination;
}
function startInstallerAfterExit(installerPath) {
  saveWindowState();
  if (process.platform !== "win32" || !app.isPackaged) {
    throw new Error("The in-place installer updater is available only in the installed Windows build.");
  }

  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) throw new Error("Windows did not provide the Local AppData directory.");
  const targetExe = path.join(localAppData, "Programs", "OrbMiner", "OrbMiner.exe");
  const fallbackExe = process.execPath;
  const windowsDir = process.env.WINDIR || process.env.SystemRoot || "C:\\Windows";
  const scriptHost = path.join(windowsDir, "System32", "wscript.exe");
  if (!fs.existsSync(scriptHost)) throw new Error("Windows Script Host (wscript.exe) was not found.");

  const helper = path.join(path.dirname(installerPath), "install-update.vbs");
  const log = path.join(path.dirname(installerPath), "install-update.log");
  const launchLog = path.join(path.dirname(installerPath), "install-update-launch.log");
  const writeLaunchLog = (message) => {
    fs.appendFileSync(launchLog, "[" + new Date().toISOString() + "] " + message + "\r\n", "utf8");
  };
  const vbString = (value) => '"' + String(value).replace(/"/g, '""') + '"';
  const script = [
    "Option Explicit",
    "Dim fso, shell, wmi, processes, waitCount, installerPath, targetExe, fallbackExe, logPath, exitCode",
    "On Error Resume Next",
    "installerPath = " + vbString(installerPath),
    "targetExe = " + vbString(targetExe),
    "fallbackExe = " + vbString(fallbackExe),
    "logPath = " + vbString(log),
    "Set fso = CreateObject(\"Scripting.FileSystemObject\")",
    "Set shell = CreateObject(\"WScript.Shell\")",
    "WriteLog \"Updater helper started.\"",
    "Err.Clear",
    "Set wmi = GetObject(\"winmgmts:\\\\.\\root\\cimv2\")",
    "If Err.Number <> 0 Then",
    "  WriteLog \"ERROR: Windows could not query the OrbMiner process.\"",
    "  LaunchFallback",
    "  WScript.Quit 2",
    "End If",
    "waitCount = 0",
    "Do",
    "  Err.Clear",
    "  Set processes = wmi.ExecQuery(\"SELECT ProcessId FROM Win32_Process WHERE ProcessId = " + process.pid + "\")",
    "  If Err.Number <> 0 Then",
    "    WriteLog \"ERROR: Could not check whether OrbMiner has exited.\"",
    "    LaunchFallback",
    "    WScript.Quit 3",
    "  End If",
    "  If processes.Count = 0 Then Exit Do",
    "  waitCount = waitCount + 1",
    "  If waitCount >= 240 Then",
    "    WriteLog \"ERROR: Timed out waiting for OrbMiner to exit.\"",
    "    LaunchFallback",
    "    WScript.Quit 4",
    "  End If",
    "  WScript.Sleep 500",
    "Loop",
    "WriteLog \"OrbMiner process exited. Running the installer silently.\"",
    "Err.Clear",
    "exitCode = shell.Run(Quote(installerPath) & \" /S\", 0, True)",
    "If Err.Number <> 0 Then",
    "  WriteLog \"ERROR: Could not start the installer: \" & CStr(Err.Number)",
    "  LaunchFallback",
    "  WScript.Quit 5",
    "End If",
    "WriteLog \"Installer exit code: \" & CStr(exitCode)",
    "If exitCode <> 0 Then",
    "  WriteLog \"ERROR: Installer failed.\"",
    "  LaunchFallback",
    "  WScript.Quit exitCode",
    "End If",
    "If Not fso.FileExists(targetExe) Then",
    "  WriteLog \"ERROR: Updated OrbMiner.exe was not found in the per-user install directory.\"",
    "  LaunchFallback",
    "  WScript.Quit 6",
    "End If",
    "WriteLog \"Installer completed. Reopening OrbMiner.\"",
    "shell.Run Quote(targetExe) & \" --post-update\", 0, False",
    "WriteLog \"Relaunch requested.\"",
    "Sub WriteLog(message)",
    "  On Error Resume Next",
    "  Dim stream",
    "  Set stream = fso.OpenTextFile(logPath, 8, True, 0)",
    "  If Err.Number = 0 Then",
    "    stream.WriteLine CStr(Now) & \" \" & CStr(message)",
    "    stream.Close",
    "  End If",
    "  Err.Clear",
    "End Sub",
    "Function Quote(value)",
    "  Quote = Chr(34) & Replace(CStr(value), Chr(34), Chr(34) & Chr(34)) & Chr(34)",
    "End Function",
    "Sub LaunchFallback()",
    "  On Error Resume Next",
    "  If fso.FileExists(fallbackExe) Then",
    "    shell.Run Quote(fallbackExe) & \" --post-update\", 0, False",
    "  ElseIf fso.FileExists(targetExe) Then",
    "    shell.Run Quote(targetExe) & \" --post-update\", 0, False",
    "  End If",
    "End Sub"
  ].join("\r\n");

  // UTF-16LE preserves non-ASCII profile names in Windows Script Host.
  fs.writeFileSync(helper, "\uFEFF" + script, "utf16le");
  updateDiagnostic("Hidden updater handoff prepared", {
    helper: path.basename(helper),
    installer: path.basename(installerPath),
    target: path.basename(targetExe),
    pid: process.pid
  });
  fs.rmSync(log, { force: true });
  fs.writeFileSync(launchLog,
    "[" + new Date().toISOString() + "] Preparing hidden Windows Script Host helper.\r\n", "utf8");

  // wscript.exe runs the helper without creating a visible console window.
  // The per-user NSIS installer writes under LocalAppData and does not need UAC.
  const child = spawn(scriptHost, ["//B", "//NoLogo", helper], {
    detached: true, windowsHide: true, stdio: "ignore"
  });

  let helperConfirmed = false;
  let failed = false;
  let startupPoll = null;
  const failStartup = (error) => {
    if (failed || helperConfirmed) return;
    failed = true;
    if (startupPoll) clearInterval(startupPoll);
    updateInstallInProgress = false;
    try { writeLaunchLog("ERROR: " + error.message); } catch (_) {}
    updateDiagnostic("Hidden updater helper startup failed", { message: String(error && error.message || error) });
    send("app:update-status", {
      stage: "error",
      message: "The hidden update helper did not start correctly: " + error.message +
        ". See install-update-launch.log and install-update.log in the updates folder."
    });
    try { child.kill(); } catch (_) {}
  };

  child.once("error", failStartup);
  child.once("spawn", () => {
    try { writeLaunchLog("Windows Script Host started; waiting for the helper startup marker."); } catch (_) {}
    const startedAt = Date.now();
    startupPoll = setInterval(() => {
      let helperLog = "";
      try { helperLog = fs.readFileSync(log, "utf8"); } catch (_) {}
      if (helperLog.includes("Updater helper started.")) {
        helperConfirmed = true;
        clearInterval(startupPoll);
        try { writeLaunchLog("Hidden helper confirmed startup; closing OrbMiner for installation."); } catch (_) {}
        updateDiagnostic("Hidden helper confirmed startup; closing OrbMiner.");
        send("app:update-status", { stage: "installing" });
        updateInstallInProgress = true;
        isQuitting = true;
        stopUpdateChecks();
        if (state.running) stopFlow();
        if (tray) { try { tray.destroy(); } catch (_) { tray = null; } }
        app.quit();
      } else if (Date.now() - startedAt > 15000) {
        failStartup(new Error("Windows Script Host started but no helper startup marker appeared within 15 seconds."));
      }
    }, 100);
  });
  child.once("exit", (code, signal) => {
    if (!helperConfirmed && !failed) {
      failStartup(new Error("The hidden helper exited before confirmation (code " + code +
        ", signal " + (signal || "none") + ")."));
    }
  });
  child.unref();
}
async function installPendingUpdate() {
  if (updateInstallInProgress) return { started: true };
  if (!pendingUpdate) throw new Error("No update is ready to install.");
  updateDiagnostic("User started update installation", { targetVersion: pendingUpdate.version });
  updateInstallInProgress = true;
  try {
    const installer = await downloadUpdateInstaller();
    updateDiagnostic("Starting post-exit installer handoff", { installer: path.basename(installer) });
    startInstallerAfterExit(installer);
    return { started: true };
  } catch (error) {
    updateInstallInProgress = false;
    updateDiagnostic("Update attempt failed", { name: String(error && error.name || "Error"), message: String(error && error.message || error), stack: error && error.stack ? String(error.stack).slice(0, 3000) : null });
    send("app:update-status", { stage: "error", message: error.message });
    throw error;
  }
}
async function checkForGitHubUpdate() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(UPDATE_API_URL, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": `OrbMiner/${VERSION}`
      },
      signal: controller.signal
    });
    if (!response.ok) return;
    publishUpdate(await response.json());
  } catch (_) {
    // Offline, rate-limited, or no fully uploaded installer: retry next cycle.
  } finally {
    clearTimeout(timeout);
  }
}
function startUpdateChecks() {
  if (!app.isPackaged || process.platform !== "win32") return;
  if (updateInitialTimeout || updateInterval) return;
  updateInitialTimeout = setTimeout(() => { checkForGitHubUpdate(); }, 8000);
  updateInterval = setInterval(() => { checkForGitHubUpdate(); }, UPDATE_CHECK_INTERVAL_MS);
  if (updateInitialTimeout.unref) updateInitialTimeout.unref();
  if (updateInterval.unref) updateInterval.unref();
}
function stopUpdateChecks() {
  if (updateInitialTimeout) clearTimeout(updateInitialTimeout);
  if (updateInterval) clearInterval(updateInterval);
  updateInitialTimeout = null;
  updateInterval = null;
}

// ---------- UI helpers ----------
function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}
function uiLog(msg) { send("sniper:log", msg); }
function say(key, level, ...args) { send("sniper:say", { key, level, args }); }
function phase(p) { send("sniper:phase", p); }
function setRunning(v) { state.running = v; send("sniper:running", v); updateTrayStatus(); }

// Every failure path must go through here. Leaving state.running true was what
// wedged the UI: the Start button stayed disabled and runFlow() returned early
// on its own guard forever after.
function fail(key, level, ...args) {
  if (key) say(key, level || "err", ...args);
  phase("error");
  stopEngine(false);
  setRunning(false);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Windows helpers ----------
// Full paths, because a broken PATH is a real thing on other people's machines
// and "tasklist" alone then resolves to nothing.
const SYS32 = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
const sysExe = (name) => {
  const full = path.join(SYS32, name);
  return fs.existsSync(full) ? full : name;
};

function runTool(name, args) {
  try {
    return execFileSync(sysExe(name), args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      timeout: 15000
    });
  } catch (_) { return ""; }
}

// Are we elevated? High Mandatory Level means "as administrator".
function isElevated() {
  return runTool("whoami.exe", ["/groups"]).includes("S-1-16-12288");
}

function discordPids() {
  const out = runTool("tasklist.exe", ["/FI", "IMAGENAME eq Discord.exe", "/FO", "CSV", "/NH"]);
  return out.split("\n")
    .map((l) => l.split('","')[1])
    .filter((x) => x && /^\d+$/.test(x.trim()))
    .map((x) => parseInt(x, 10));
}

function processName(pid) {
  const out = runTool("tasklist.exe", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]);
  const m = out.match(/^"([^"]+)"/);
  return m ? m[1] : "";
}

function pidOnPort(port) {
  const out = runTool("netstat.exe", ["-ano", "-p", "TCP"]);
  for (const line of out.split("\n")) {
    if (!line.includes("LISTENING")) continue;
    if (!new RegExp(`[:.]${port}\\s`).test(line)) continue;
    const parts = line.trim().split(/\s+/);
    const pid = parseInt(parts[parts.length - 1], 10);
    if (Number.isFinite(pid)) return pid;
  }
  return 0;
}

// ---------- finding Discord ----------
// Discord keeps every installed build in its own app-<version> folder and does
// not always delete the old ones. The previous version matched /app-(\d+)/,
// which captures "1" out of "app-1.0.9253" for every folder alike, so the
// comparator always returned 0 and the FIRST one alphabetically won - usually
// the oldest build, which then just hands off to the updater and never opens
// the debug port. This compares real version tuples.
function versionTuple(name) {
  const m = String(name).match(/app-([\d.]+)/);
  if (!m) return [0];
  return m[1].split(".").map((n) => parseInt(n, 10) || 0);
}
function compareVersions(a, b) {
  const va = versionTuple(a);
  const vb = versionTuple(b);
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const d = (vb[i] || 0) - (va[i] || 0);
    if (d) return d;
  }
  return 0;
}

// Path of an already-running Discord: the most reliable answer there is, and it
// covers installs in places we would never guess.
function runningDiscordExe() {
  const ps = path.join(SYS32, "WindowsPowerShell", "v1.0", "powershell.exe");
  if (!fs.existsSync(ps)) return null;
  try {
    const out = execFileSync(ps, [
      "-NoProfile", "-NonInteractive", "-Command",
      "(Get-Process -Name Discord -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path)"
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true, timeout: 15000 }).trim();
    return out && fs.existsSync(out) ? out : null;
  } catch (_) { return null; }
}

// Every Discord branch, not just stable, and via the environment rather than
// homedir()+"AppData": a redirected or OneDrive-backed profile breaks the
// hardcoded path and the app then claims Discord is not installed.
function findDiscordExe() {
  const running = runningDiscordExe();
  if (running) return running;

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const branches = ["Discord", "DiscordPTB", "DiscordCanary", "DiscordDevelopment"];
  const candidates = [];

  for (const branch of branches) {
    const base = path.join(localAppData, branch);
    let entries = [];
    try { entries = fs.readdirSync(base); } catch (_) { continue; }
    const apps = entries.filter((e) => e.startsWith("app-")).sort(compareVersions);
    for (const entry of apps) {
      for (const exe of ["Discord.exe", "DiscordPTB.exe", "DiscordCanary.exe", "DiscordDevelopment.exe"]) {
        candidates.push(path.join(base, entry, exe));
      }
    }
  }

  for (const root of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], "C:\\Program Files"]) {
    if (!root) continue;
    for (const branch of branches) candidates.push(path.join(root, branch, `${branch}.exe`));
  }

  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch (_) {}
  }
  return null;
}

function manualCommand(exe, port) {
  return `"${exe}" --remote-debugging-port=${port}`;
}

// ---------- Discord settings ----------
function discordSettingsPath() {
  const roaming = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return path.join(roaming, "discord", "settings.json");
}

// Writes one flag into Discord's settings. If the file cannot be parsed we now
// leave it alone instead of replacing the user's whole configuration with a
// single key, and we keep a backup either way.
function enableDevTools() {
  try {
    const settingsPath = discordSettingsPath();
    let settings = {};
    if (fs.existsSync(settingsPath)) {
      const raw = fs.readFileSync(settingsPath, "utf8");
      try {
        settings = JSON.parse(raw);
      } catch (_) {
        say("l_settings_odd", "warn");
        return;
      }
      if (!settings || typeof settings !== "object" || Array.isArray(settings)) return;
      try { fs.writeFileSync(settingsPath + ".orbsniper.bak", raw); } catch (_) {}
    }
    if (settings.DANGEROUS_ENABLE_DEVTOOLS_ONLY_ENABLE_IF_YOU_KNOW_WHAT_YOURE_DOING === true) return;
    settings.DANGEROUS_ENABLE_DEVTOOLS_ONLY_ENABLE_IF_YOU_KNOW_WHAT_YOURE_DOING = true;
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
  } catch (_) {}
}

function settingsWritable() {
  try {
    const dir = path.dirname(discordSettingsPath());
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, ".orbsniper-probe");
    fs.writeFileSync(probe, "1");
    fs.unlinkSync(probe);
    return true;
  } catch (_) { return false; }
}

// ---------- ports ----------
function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "127.0.0.1");
  });
}

// Remembering the port means a Discord we started earlier is still reachable
// after the launcher is restarted.
function portFile() {
  try { return path.join(app.getPath("userData"), "port.json"); } catch (_) { return null; }
}
function rememberPort(port) {
  try { const f = portFile(); if (f) fs.writeFileSync(f, JSON.stringify({ port })); } catch (_) {}
}
function rememberedPort() {
  try {
    const f = portFile();
    if (!f || !fs.existsSync(f)) return 0;
    const p = JSON.parse(fs.readFileSync(f, "utf8")).port;
    return Number.isInteger(p) ? p : 0;
  } catch (_) { return 0; }
}

// A port held by something that is not Discord is no longer fatal: we simply
// use a different one. That alone fixes a whole class of "works for you, not
// for me" reports, because 9222 is the default for every other Electron app.
async function choosePort() {
  if (await portFree(DEFAULT_PORT)) return DEFAULT_PORT;
  const pid = pidOnPort(DEFAULT_PORT);
  if (pid && /discord/i.test(processName(pid))) return DEFAULT_PORT; // ours, reuse
  for (let p = DEFAULT_PORT + 1; p <= PORT_RANGE_END; p++) {
    if (await portFree(p)) return p;
  }
  return 0;
}

// ---------- CDP discovery ----------
async function fetchTargets(port, timeoutMs = 2500) {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const res = await fetch(`http://127.0.0.1:${port}/json`, { signal: ctl.signal });
    clearTimeout(timer);
    return await res.json();
  } catch (_) { return null; }
}

const mainPageOf = (targets) =>
  (targets || []).find((t) => t.type === "page" && t.webSocketDebuggerUrl && /discord\.com\/(app|channels)/.test(t.url)) || null;

// Is a usable Discord already sitting on one of the ports we might have used?
async function probeExisting() {
  const ports = [];
  const saved = rememberedPort();
  if (saved) ports.push(saved);
  if (!ports.includes(DEFAULT_PORT)) ports.push(DEFAULT_PORT);
  for (const port of ports) {
    const page = mainPageOf(await fetchTargets(port));
    if (page) return { port, page };
  }
  return null;
}

async function waitForMainPage(port, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  let sawPort = false;
  let lastNotice = 0;

  while (Date.now() < deadline) {
    if (state.stopping) return null;
    const targets = await fetchTargets(port, 2000);
    const waited = Math.round((Date.now() - (deadline - timeoutMs)) / 1000);

    if (targets) {
      if (!sawPort) {
        sawPort = true;
        say("l_portup", "ok", String(targets.filter((t) => t.type === "page").length));
      }
      const main = mainPageOf(targets);
      if (main) return main;
      const loggedIn = targets.some((t) => t.type === "page" && /discord\.com/.test(t.url));
      if (loggedIn && waited - lastNotice >= 15) { lastNotice = waited; say("l_waitlogin", "warn"); }
    } else if (waited - lastNotice >= 10) {
      lastNotice = waited;
      say("l_waiting", "info", String(waited));
    }
    await sleep(1500);
  }
  return null;
}

// ---------- killing / launching ----------
function killDiscord() {
  try {
    execFileSync(sysExe("taskkill.exe"), ["/F", "/IM", "Discord.exe", "/T"], {
      stdio: "pipe", windowsHide: true, timeout: 15000
    });
    return true;
  } catch (_) { return false; }
}

// Returns { ok, denied }.
//
// "denied" used to be decided by matching the words "Access is denied" in
// taskkill's output. On a non-English Windows that output arrives in the OEM
// codepage while it is read as UTF-8, so the match never fired and the hint
// about administrator rights was never shown. Survival of the process after
// several attempts is both language-independent and more honest.
async function killDiscordAndWait(timeoutMs = 15000) {
  const started = Date.now();
  let attempt = 0;

  while (Date.now() - started < timeoutMs) {
    const pids = discordPids();
    if (pids.length === 0) return { ok: true, denied: false };

    attempt++;
    killDiscord();
    if (attempt > 2) {
      for (const pid of pids) {
        try {
          execFileSync(sysExe("taskkill.exe"), ["/F", "/PID", String(pid), "/T"], {
            stdio: "pipe", windowsHide: true, timeout: 10000
          });
        } catch (_) {}
      }
    }
    await sleep(700);
  }
  const alive = discordPids().length > 0;
  return { ok: !alive, denied: alive && !isElevated() };
}

function launchDiscord(exe, port) {
  try {
    const child = spawn(exe, [`--remote-debugging-port=${port}`], {
      detached: true, stdio: "ignore", windowsHide: false
    });
    child.unref();
    return true;
  } catch (e) {
    uiLog("[!] Failed to launch Discord: " + (e && e.message ? e.message : e));
    return false;
  }
}

// ---------- CDP session ----------
function cdp(method, params, onResult) {
  const ws = state.ws;
  if (!ws || ws.readyState !== WebSocket.OPEN) return 0;
  const id = ++state.msgId;
  if (onResult) state.pending.set(id, onResult);
  try { ws.send(JSON.stringify({ id, method, params: params || {} })); }
  catch (_) { state.pending.delete(id); return 0; }
  return id;
}
function evalInPage(expression, onResult) {
  return cdp("Runtime.evaluate", { expression, returnByValue: true }, onResult);
}

function injectEngine() {
  if (state.injecting) return;
  state.injecting = true;

  const session = crypto.randomUUID();
  state.session = session;

  let code;
  try {
    const preferences = JSON.stringify(questPreferences());
    code = `window.__ORB_PREFERENCES__ = ${preferences};\n` +
      fs.readFileSync(path.join(__dirname, "quest.js"), "utf8").replace("__ORB_SESSION__", session);
  } catch (e) {
    state.injecting = false;
    fail("l_injectfail", "err", String((e && e.message) || e));
    return;
  }

  say("l_injecting", "info");
  evalInPage(code, (result) => {
    const ex = result && result.exceptionDetails;
    if (ex) {
      state.injecting = false;
      const why = (ex.exception && ex.exception.description) || ex.text || "unknown";
      fail("l_injectfail", "err", String(why).split("\n")[0]);
      return;
    }
    // Sending the script is not the same as it running. The engine reports its
    // own session id back; anything else means we are not actually farming.
    setTimeout(() => {
      evalInPage(
        `(window.__ORB__ && window.__ORB__.session === ${JSON.stringify(session)} && window.__ORB__.alive === true)`,
        (r) => {
          state.injecting = false;
          if (r && r.result && r.result.value === true) {
            state.injected = true;
            state.lastEventAt = Date.now();
            phase("farming");
            say("l_injected_ok", "ok");
          } else {
            fail("l_injectdead", "err");
          }
        }
      );
    }, 3000);
  });
}

function handleEngineEvent(e) {
  state.lastEventAt = Date.now();
  // Ignore leftovers from an evicted watcher.
  if (e.s && state.session && e.s !== state.session) return;

  switch (e.ev) {
    case "started":
      state.injected = true;
      phase("farming");
      break;
    case "tally":
      send("sniper:tally", { total: e.total, done: e.done, left: e.left, manual: e.manual });
      return;
    case "progress":
      send("sniper:progress", { quest: e.quest, task: e.task, game: e.game, done: e.done, need: e.need, elapsed: e.elapsed });
      return;
    case "quests":
      send("sniper:quests", e.quests || []);
      return;
    case "account":
      send("sniper:account", e.account || null);
      return;
    case "balance":
      send("sniper:balance", { value: e.value == null ? null : e.value });
      return;
    case "all_done":
      send("sniper:done", { done: e.done, manual: e.manual });
      break;
    // Both of these mean the engine has stopped for good. Without the second
    // one the launcher kept believing a run was alive and re-injected on the
    // proof-of-life timeout, forever.
    case "modules_failed":
    case "api_unusable":
      send("sniper:event", e);
      fail(null);
      return;
    case "crashed":
      send("sniper:event", e);
      fail(null);
      return;
    case "alive":
      return;
    default:
      break;
  }
  send("sniper:event", e);
}

function connect(port, target) {
  state.port = port;
  state.target = target;
  rememberPort(port);

  const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
  state.ws = ws;
  state.msgId = 0;
  state.pending.clear();
  state.injected = false;
  state.injecting = false;

  ws.on("open", () => {
    cdp("Runtime.enable");
    cdp("Page.enable");

    let attempts = 0;
    clearInterval(state.readyPoll);
    state.readyPoll = setInterval(() => {
      if (state.injected || state.injecting || ws.readyState !== WebSocket.OPEN) return;
      if (++attempts > 60) {
        clearInterval(state.readyPoll);
        state.readyPoll = null;
        fail("l_notready", "err");
        return;
      }
      evalInPage("typeof webpackChunkdiscord_app !== 'undefined'", (r) => {
        if (r && r.result && r.result.value === true) {
          clearInterval(state.readyPoll);
          state.readyPoll = null;
          injectEngine();
        }
      });
    }, 2000);
  });

  ws.on("message", (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch (_) { return; }

    if (msg.id && state.pending.has(msg.id)) {
      const cb = state.pending.get(msg.id);
      state.pending.delete(msg.id);
      try { cb(msg.result); } catch (_) {}
      return;
    }

    if (msg.method === "Runtime.consoleAPICalled") {
      const args = (msg.params.args || []).map((a) => (a.value !== undefined ? a.value : a.description) ?? "").join(" ");
      if (typeof args === "string" && args.startsWith(EVENT_TAG)) {
        let payload;
        try { payload = JSON.parse(args.slice(EVENT_TAG.length)); } catch (_) { return; }
        handleEngineEvent(payload);
      }
      return;
    }

    // The page reloaded (Discord updated itself, or the user hit Ctrl+R): the
    // engine went with it, so put it back instead of pretending to farm.
    if (msg.method === "Runtime.executionContextsCleared" || msg.method === "Page.loadEventFired") {
      if (state.injected && !state.stopping) {
        state.injected = false;
        say("l_reinject", "warn");
        setTimeout(() => { if (!state.stopping && state.ws === ws) injectEngine(); }, 4000);
      }
      return;
    }
  });

  ws.on("close", () => {
    clearInterval(state.readyPoll);
    state.readyPoll = null;
    if (state.ws !== ws) return;
    state.ws = null;
    state.injected = false;
    if (state.stopping || !state.running) return;
    say("l_disconnected", "warn");
    reconnect();
  });

  ws.on("error", (e) => uiLog("[!] WebSocket error: " + e.message));
}

// Discord updates itself regularly, and an update restarts the client. That
// used to end the session silently with the UI still showing "farming".
async function reconnect() {
  phase("waiting");
  for (let i = 0; i < RECONNECT_TRIES; i++) {
    if (state.stopping) return;
    await sleep(3000);
    const found = await probeExisting();
    if (found) {
      say("l_reconnected", "ok");
      phase("connecting");
      connect(found.port, found.page);
      return;
    }
  }
  fail("l_lost", "err");
}

// Catches the case where the socket stays open but the engine is gone.
function startWatchdog() {
  clearInterval(state.watchdog);
  state.watchdog = setInterval(() => {
    if (!state.running || state.stopping || !state.injected) return;
    if (Date.now() - state.lastEventAt < ALIVE_TIMEOUT_MS) return;
    say("l_reinject", "warn");
    state.injected = false;
    state.lastEventAt = Date.now();
    if (state.ws && state.ws.readyState === WebSocket.OPEN) injectEngine();
  }, 15000);
}

// ---------- preflight ----------
function canReachDiscord() {
  return new Promise((resolve) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 7000);
    fetch("https://discord.com/api/v9/gateway", { signal: ctl.signal })
      .then((r) => { clearTimeout(timer); resolve(r.ok || r.status === 401); })
      .catch(() => { clearTimeout(timer); resolve(false); });
  });
}

async function preflight() {
  say("chk_start", "info");
  let fatal = false;

  const exe = findDiscordExe();
  if (exe) say("chk_discord_ok", "ok", exe);
  else { say("chk_discord_missing", "err"); fatal = true; }

  if (isElevated()) say("chk_elevated", "ok");
  if (settingsWritable()) say("chk_settings_ok", "ok");
  else { say("chk_settings_fail", "err"); fatal = true; }

  const port = await choosePort();
  if (!port) { say("chk_port_none", "err"); fatal = true; }
  else if (port === DEFAULT_PORT) say("chk_port_free", "ok", String(port));
  else say("chk_port_alt", "ok", String(port));   // taken by someone else: not our problem any more

  if (await canReachDiscord()) say("chk_net_ok", "ok");
  else { say("chk_net_fail", "err"); fatal = true; }

  if (fatal) { say("chk_stop", "err"); return null; }
  say("chk_pass", "ok");
  return { exe, port };
}

// ---------- main flow ----------
async function runFlow({ startup = false } = {}) {
  if (state.running) return;
  state.stopping = false;
  setRunning(true);
  startWatchdog();

  try {
    // Fast path first: a Discord already listening on a port we know needs no
    // restart at all, which skips every failure mode below.
    const existing = await probeExisting();
    if (existing) {
      say("l_already", "ok");
      phase("connecting");
      connect(existing.port, existing.page);
      return;
    }

    const pre = await preflight();
    if (!pre) { fail(null); return; }
    const { exe, port } = pre;

    // Only restart Discord when it is actually running without the port. If it
    // is closed we just start it, and nothing has to be killed.
    if (discordPids().length > 0) {
      if (startup) {
        // On Windows login, never kill/relaunch a normal Discord instance:
        // doing so causes the visible close/reopen cycle users asked to avoid.
        // Disable Discord's own startup entry so OrbMiner can launch it with
        // the debugging port after this app has initialized.
        say("l_autostart_discord_running", "warn");
        fail(null);
        return;
      }
      phase("closing");
      say("l_closing", "info");
      const closed = await killDiscordAndWait();
      if (!closed.ok) {
        say(closed.denied ? "l_killdenied" : "l_killfail", "err");
        say("l_manualcmd", "warn", manualCommand(exe, port));
        fail(null);
        return;
      }
      say("l_closed", "ok");
    }

    enableDevTools();

    phase("launching");
    say("l_launching", "info");
    if (!launchDiscord(exe, port)) { fail(null); return; }

    phase("waiting");
    const target = await waitForMainPage(port);
    if (!target) {
      if (state.stopping) return;
      say("l_nowindow_help", "err");
      say("l_manualcmd", "warn", manualCommand(exe, port));
      fail(null);
      return;
    }

    phase("connecting");
    connect(port, target);
  } catch (e) {
    uiLog("[!] Fatal: " + ((e && e.message) || e));
    fail(null);
  }
}

// ---------- stop / repair ----------
function stopEngine(tellEngine) {
  if (tellEngine) {
    try { evalInPage("window.__ORB__ && (window.__ORB__.stop = true)"); } catch (_) {}
  }
  clearInterval(state.readyPoll);
  state.readyPoll = null;
  const ws = state.ws;
  state.ws = null;
  if (ws) {
    try { ws.removeAllListeners(); } catch (_) {}
    // Give the stop flag a moment to reach the page before dropping the socket.
    setTimeout(() => { try { ws.close(); } catch (_) {} }, tellEngine ? 300 : 0);
  }
  state.pending.clear();
  state.injected = false;
  state.injecting = false;
  state.session = "";
}

function stopFlow() {
  state.stopping = true;
  clearInterval(state.watchdog);
  state.watchdog = null;
  stopEngine(true);
  setRunning(false);
}

ipcMain.handle("sniper:start", () => { runFlow(); return true; });

ipcMain.handle("sniper:repair", async () => {
  say("l_repair_start", "info");
  stopFlow();

  const closed = await killDiscordAndWait(20000);
  if (!closed.ok) {
    say(closed.denied ? "l_killdenied" : "l_killfail", "err");
    const exe = findDiscordExe();
    if (exe) say("l_manualcmd", "warn", manualCommand(exe, rememberedPort() || DEFAULT_PORT));
    phase("error");
    return false;
  }

  say("l_repair_done", "ok");
  await sleep(800);
  state.stopping = false;
  runFlow();
  return true;
});

ipcMain.handle("sniper:stop", () => { stopFlow(); return true; });
ipcMain.handle("sniper:skip", () => { evalInPage("window.__ORB__ && (window.__ORB__.skip = true)"); return true; });
ipcMain.handle("app:getSettings", () => ({ ...appSettings }));
ipcMain.handle("app:saveSettings", (_e, patch) => saveSettings(patch));
ipcMain.handle("app:copy", (_e, text) => { clipboard.writeText(String(text || "")); return true; });
ipcMain.handle("app:version", () => VERSION);
ipcMain.handle("app:installUpdate", () => installPendingUpdate());
ipcMain.handle("app:open", (_e, url) => {
  const u = String(url || "");
  if (!/^https:\/\//i.test(u)) return false;   // https only
  shell.openExternal(u);
  return true;
});
ipcMain.handle("win:minimize", () => hideMainWindow());
ipcMain.handle("win:close", () => {
  if (appSettings.minimizeToTray && ensureTray()) { if (win) win.hide(); return true; }
  quitApplication();
  return true;
});

// ---------- window placement ----------
function readWindowState() {
  try {
    const file = path.join(app.getPath("userData"), WINDOW_STATE_FILE);
    if (!fs.existsSync(file)) return null;
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    const rawWidth = Number(saved && saved.width);
    const rawHeight = Number(saved && saved.height);
    if (!Number.isFinite(rawWidth) || !Number.isFinite(rawHeight)) return null;

    const restored = {
      width: Math.max(600, Math.min(3000, Math.round(rawWidth))),
      height: Math.max(600, Math.min(3000, Math.round(rawHeight))),
      maximized: saved.maximized === true
    };
    const x = Number(saved.x);
    const y = Number(saved.y);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      const visibleOnDisplay = screen.getAllDisplays().some((display) => {
        const area = display.workArea;
        return x < area.x + area.width - 80 &&
          x + restored.width > area.x + 80 &&
          y < area.y + area.height - 80 &&
          y + restored.height > area.y + 80;
      });
      if (visibleOnDisplay) {
        restored.x = Math.round(x);
        restored.y = Math.round(y);
      }
    }
    return restored;
  } catch (_) {
    return null;
  }
}
function saveWindowState() {
  if (!win || win.isDestroyed()) return false;
  try {
    const bounds = win.getNormalBounds();
    const saved = {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height),
      maximized: win.isMaximized()
    };
    if (saved.width < 600 || saved.height < 600) return false;
    const file = path.join(app.getPath("userData"), WINDOW_STATE_FILE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(saved, null, 2), "utf8");
    return true;
  } catch (_) {
    return false;
  }
}
let windowStateSaveTimer = null;
function scheduleWindowStateSave() {
  if (windowStateSaveTimer) clearTimeout(windowStateSaveTimer);
  windowStateSaveTimer = setTimeout(() => {
    windowStateSaveTimer = null;
    saveWindowState();
  }, 300);
  if (windowStateSaveTimer.unref) windowStateSaveTimer.unref();
}

// ---------- window ----------
function createWindow() {
  const useDarkBackground = appSettings.theme === "dark" ||
    (appSettings.theme === "system" && nativeTheme.shouldUseDarkColors);
  const savedWindowState = readWindowState() || {};
  const postUpdateLaunch = process.argv.includes("--post-update");
  const hasSavedPosition = Number.isFinite(savedWindowState.x) && Number.isFinite(savedWindowState.y);
  win = new BrowserWindow({
    width: savedWindowState.width || 780,
    height: savedWindowState.height || 740,
    ...(hasSavedPosition ? { x: savedWindowState.x, y: savedWindowState.y } : {}),
    minWidth: 600,
    minHeight: 600,
    frame: false,
    resizable: true,
    // Shown straight away instead of on ready-to-show: the window is up a
    // good part of a second sooner, and painting it in the page's own
    // background colour means there is no white flash before the UI arrives.
    backgroundColor: useDarkBackground ? "#06070a" : "#f3f5f8",
    icon: path.join(__dirname, "icon.ico"),
    show: postUpdateLaunch || !(process.argv.includes("--hidden") && appSettings.minimizeToTray),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  win.setMenuBarVisibility(false);
  if (savedWindowState.maximized) win.maximize();
  for (const eventName of ["move", "resize", "maximize", "unmaximize"]) {
    win.on(eventName, scheduleWindowStateSave);
  }
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
  win.webContents.once("did-finish-load", () => {
    if (pendingUpdate) send("app:update-available", { version: pendingUpdate.version });
    if (postUpdateLaunch) {
      showMainWindow();
      try { app.focus({ steal: true }); } catch (_) {}
    }
  });
  if (process.argv.includes("--autostart") && appSettings.autoStartFarming) {
    win.webContents.once("did-finish-load", () => {
      if (isQuitting || !appSettings.autoStartFarming) return;
      say("l_autostart_begin", "info");
      runFlow({ startup: true });
    });
  }
  win.on("close", (event) => {
    saveWindowState();
    if (!isQuitting && appSettings.minimizeToTray && ensureTray()) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on("closed", () => { win = null; });
  if (!win.isVisible() && appSettings.minimizeToTray) ensureTray();
}

function startNormalApplication() {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }

  app.on("second-instance", () => showMainWindow());
  app.whenReady().then(() => {
    migrateLegacyUserData();
    cleanupLegacyRuntimeFolders();
    appSettings = readSettings();
    applyStartupSetting();
    syncTray();
    createWindow();
    startUpdateChecks();
  });
  app.on("activate", () => showMainWindow());
  app.on("before-quit", () => {
    saveWindowState();
    isQuitting = true;
    stopUpdateChecks();
    if (state.running) stopFlow();
  });
  app.on("window-all-closed", () => {
    if (!appSettings.minimizeToTray) app.quit();
  });
}

startNormalApplication();

const path = require("path");
const url = require("url");
const crypto = require("crypto");
const axios = require("axios");
const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const Store = require("electron-store");
const {
  createElectronCompanion,
  createPersistedCompanionSession,
} = require("casdoor-nodejs-sdk");

const casdoorServiceDomain =
  process.env.CASDOOR_SERVICE_DOMAIN || "https://door.casdoor.com";
const casdoorClientId =
  process.env.CASDOOR_CLIENT_ID || "014ae4bd048734ca2dea";
const authCodeUrl = casdoorServiceDomain + "/api/login/oauth/access_token";
const getUserInfoUrl = casdoorServiceDomain + "/api/userinfo";

if (process.env.CASDOOR_ELECTRON_USER_DATA_DIR) {
  app.setPath(
    "userData",
    path.resolve(process.env.CASDOOR_ELECTRON_USER_DATA_DIR)
  );
}

const store = new Store();
Store.initRenderer();
let mainWindow;
let pendingCode;
const protocol = "casdoor";
const companionDeviceIdKey = "casdoor_companion_device_id";
const companionRuntimeDir = process.env.CASDOOR_COMPANION_RUNTIME_DIR
  ? path.resolve(process.env.CASDOOR_COMPANION_RUNTIME_DIR)
  : path.resolve(__dirname, ".runtime", "casdoor");

function getCompanionDeviceId() {
  let deviceId = store.get(companionDeviceIdKey);
  if (!deviceId) {
    deviceId = `casdoor-electron-example-${crypto.randomUUID()}`;
    store.set(companionDeviceIdKey, deviceId);
  }
  return deviceId;
}

const companion = createElectronCompanion({
  baseDir: companionRuntimeDir,
  serverUrl: casdoorServiceDomain,
  clientId: casdoorClientId,
  deviceId: getCompanionDeviceId(),
  deviceName: "Casdoor Electron Example",
  approveQuickLogin: async ({ applicationName, displayName, userName }) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    }
    app.focus({ steal: true });

    const result = await dialog.showMessageBox({
      type: "question",
      buttons: ["Approve", "Deny"],
      defaultId: 0,
      cancelId: 1,
      title: "Approve quick login",
      message: `Approve quick login to ${applicationName || "Casdoor"}?`,
      detail: `Signed in as ${displayName || userName}.`,
      noLink: true,
    });
    return result.response === 0;
  },
});
const companionSession = createPersistedCompanionSession({
  companion,
  store,
});

async function logout() {
  await companionSession.clear();
}

if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(protocol, process.execPath, [
      path.resolve(process.argv[1]),
    ]);
  }
} else {
  app.setAsDefaultProtocolClient(protocol);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
      nodeIntegration: true,
      enableRemoteModule: true,
      webSecurity: false,
      webviewTag: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });
  const isDev = !app.isPackaged;
  isDev
    ? win.loadURL("http://localhost:3000")
    : win.loadFile(path.join(__dirname, "../build/index.html"));

  mainWindow = win;
  if (pendingCode) {
    sendCodeToWindow(pendingCode);
    pendingCode = undefined;
  }

  companionSession.restore().catch((error) => {
    console.error("Failed to restore Casdoor companion:", error);
  });
}

function sendCodeToWindow(code) {
  store.set("casdoor_code", code);
  if (!mainWindow) {
    pendingCode = code;
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.focus();
  mainWindow.webContents.send("receiveCode", code);
}

function getLoginCodeFromUrl(openUrl) {
  const params = url.parse(openUrl, true).query;
  if (
    params?.code &&
    (ProtocolRegExp.test(openUrl) ||
      openUrl.startsWith("http://localhost:3000/callback"))
  ) {
    return params.code;
  }
  return undefined;
}

function handleProtocolUrl(openUrl) {
  const code = getLoginCodeFromUrl(openUrl);
  if (!code) {
    return undefined;
  }

  sendCodeToWindow(code);
  return code;
}

const gotTheLock = app.requestSingleInstanceLock();
const ProtocolRegExp = new RegExp(`^${protocol}://`);

if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", (event, commandLine, workingDirectory) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      commandLine.forEach((str) => {
        handleProtocolUrl(str);
      });
    }
  });
  app.whenReady().then(createWindow);

  app.on("open-url", (event, openUrl) => {
    event.preventDefault();
    handleProtocolUrl(openUrl);
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

ipcMain.handle("focusWin", (event, ...args) => {
  app.focus();
});

async function getUserInfo(clientId, clientSecret, code) {
  const { data } = await axios({
    method: "post",
    url: authCodeUrl,
    headers: {
      "content-type": "application/json",
    },
    data: JSON.stringify({
      grant_type: "authorization_code",
      client_id: clientId,
      client_secret: clientSecret,
      code: code,
    }),
  });
  const resp = await axios({
    method: "get",
    url: `${getUserInfoUrl}?accessToken=${data.access_token}`,
  });
  return {
    ...resp.data,
    accessToken: data.access_token,
  };
}

ipcMain.handle(
  "completeAuthWithCode",
  async (event, code, clientId, clientSecret) => {
    const userInfo = await getUserInfo(clientId, clientSecret, code);
    await companionSession.setUserInfo(userInfo);
    return userInfo;
  }
);

ipcMain.handle("getUserInfo", async (event, clientId, clientSecret) => {
  const code = store.get("casdoor_code");
  const userInfo = await getUserInfo(clientId, clientSecret, code);
  companionSession.setUserInfo(userInfo).catch((error) => {
    console.error("Failed to enable Casdoor companion:", error);
  });
  return userInfo;
});

ipcMain.handle("setStore", (event, key, data) => {
  store.set(key, data);
});

ipcMain.handle("getStore", (event, key) => {
  return store.get(key);
});

ipcMain.handle("deleteStore", (event, key) => {
  store.delete(key);
});

ipcMain.handle("logout", async () => {
  await logout();
});

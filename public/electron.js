const path = require("path");
const url = require("url");
const axios = require("axios");
const { app, BrowserWindow, ipcMain } = require("electron");
const Store = require("electron-store");
const {
  createElectronCompanion,
  createPersistedCompanionSession,
} = require("casdoor-nodejs-sdk");

const casdoorServiceDomain = "https://door.casdoor.com";
const authCodeUrl = casdoorServiceDomain + "/api/login/oauth/access_token";
const getUserInfoUrl = casdoorServiceDomain + "/api/userinfo";

const store = new Store();
Store.initRenderer();
let mainWindow;
let pendingCode;
const protocol = "casdoor";
const companionRuntimeDir = path.resolve(__dirname, ".runtime", "casdoor");
const companion = createElectronCompanion({
  baseDir: companionRuntimeDir,
  serverUrl: casdoorServiceDomain,
  clientId: "014ae4bd048734ca2dea",
  deviceId: "casdoor-electron-example",
  deviceName: "Casdoor Electron Example",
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

function handleProtocolUrl(openUrl) {
  if (!ProtocolRegExp.test(openUrl)) {
    return;
  }

  const params = url.parse(openUrl, true).query;
  if (params?.code) {
    sendCodeToWindow(params.code);
  }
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

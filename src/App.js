import { useEffect, useState } from "react";
import "./App.css";

const electron = window?.electron || {};
const { shell, ipcRenderer, receiveCode } = electron;

const serverUrl = "https://door.casdoor.com";
const appName = "app-casnode";
const redirectPath = "/callback";
const clientId = "014ae4bd048734ca2dea";
const clientSecret = "f26a4115725867b7bb7b668c81e1f8f7fae1544d";

const redirectUrl = "casdoor://localhost:3000" + redirectPath;

const signinUrl = `${serverUrl}/login/oauth/authorize?client_id=${clientId}&response_type=code&redirect_uri=${encodeURIComponent(redirectUrl)}&scope=profile&state=${appName}&noRedirect=true`;

function App() {
  const [user, setUser] = useState();

  useEffect(() => {
    if (!ipcRenderer?.invoke) {
      return;
    }

    const getUserInfo = async () => {
      const userInfo = await ipcRenderer.invoke("getStore", "userInfo");
      setUser(userInfo);
    }
    getUserInfo();
  }, []);

  async function startAuth() {
    if (!shell?.openExternal || !receiveCode || !ipcRenderer?.invoke) {
      return;
    }

    await receiveCode(async (code) => {
      const userInfo = await ipcRenderer.invoke(
        "getUserInfo",
        clientId,
        clientSecret
      );

      await ipcRenderer.invoke("focusWin");

      setUser(userInfo);
    });

    await shell.openExternal(signinUrl);
  }

  async function logout() {
    if (!ipcRenderer?.invoke) {
      setUser(undefined);
      return;
    }

    await ipcRenderer.invoke("logout");
    setUser(undefined);
  }

  return (
    <div className="App">
      {!user ? (
        <button onClick={startAuth}>Login with Casdoor</button>
      ) : (
        <div className="index">
          <div>{`Username: ${user?.name}`}</div>
          <button onClick={logout}>Logout</button>
        </div>
      )}
    </div>
  );
}

export default App;

import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";

const electron = window?.electron || {};
const { ipcRenderer, receiveCode } = electron;

const serverUrl =
  process.env.REACT_APP_CASDOOR_SERVER_URL || "https://door.casdoor.com";
const appName = process.env.REACT_APP_CASDOOR_APP_NAME || "app-casnode";
const redirectPath = "/callback";
const clientId =
  process.env.REACT_APP_CASDOOR_CLIENT_ID || "014ae4bd048734ca2dea";
const clientSecret =
  process.env.REACT_APP_CASDOOR_CLIENT_SECRET ||
  "f26a4115725867b7bb7b668c81e1f8f7fae1544d";

const redirectUrl =
  process.env.REACT_APP_CASDOOR_REDIRECT_URL ||
  "casdoor://localhost:3000" + redirectPath;

const signinUrl = `${serverUrl}/login/oauth/authorize?client_id=${clientId}&response_type=code&redirect_uri=${encodeURIComponent(redirectUrl)}&scope=profile&state=${appName}`;

function App() {
  const [user, setUser] = useState();
  const [showLoginFrame, setShowLoginFrame] = useState(false);
  const [loginError, setLoginError] = useState("");
  const loginWebviewRef = useRef(null);
  const completingAuthRef = useRef(false);

  const completeAuthWithCode = useCallback(async (code) => {
    if (completingAuthRef.current || !ipcRenderer?.invoke) {
      return;
    }

    completingAuthRef.current = true;
    setLoginError("");
    try {
      const userInfo = await ipcRenderer.invoke(
        "completeAuthWithCode",
        code,
        clientId,
        clientSecret
      );
      setUser(userInfo);
      setShowLoginFrame(false);
    } catch (error) {
      console.error("Failed to sign in with Casdoor:", error);
      setLoginError(error.message || "Failed to sign in with Casdoor");
    } finally {
      completingAuthRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!ipcRenderer?.invoke) {
      return;
    }

    const getUserInfo = async () => {
      const userInfo = await ipcRenderer.invoke("getStore", "userInfo");
      setUser(userInfo);
    };
    getUserInfo();
  }, []);

  useEffect(() => {
    if (!receiveCode) {
      return;
    }

    receiveCode(completeAuthWithCode);
  }, [completeAuthWithCode]);

  useEffect(() => {
    const webview = loginWebviewRef.current;
    if (!showLoginFrame || !webview || !ipcRenderer?.invoke) {
      return;
    }

    const completeLogin = async (nextUrl) => {
      let parsedUrl;
      try {
        parsedUrl = new URL(nextUrl);
      } catch (error) {
        return;
      }

      const code = parsedUrl.searchParams.get("code");
      if (!code) {
        return;
      }

      completeAuthWithCode(code);
    };

    const handleNavigation = (event) => completeLogin(event.url);
    const handleNewWindow = (event) => {
      event.preventDefault();
      completeLogin(event.url);
    };

    webview.addEventListener("will-navigate", handleNavigation);
    webview.addEventListener("did-navigate", handleNavigation);
    webview.addEventListener("did-navigate-in-page", handleNavigation);
    webview.addEventListener("did-redirect-navigation", handleNavigation);
    webview.addEventListener("new-window", handleNewWindow);

    return () => {
      webview.removeEventListener("will-navigate", handleNavigation);
      webview.removeEventListener("did-navigate", handleNavigation);
      webview.removeEventListener("did-navigate-in-page", handleNavigation);
      webview.removeEventListener("did-redirect-navigation", handleNavigation);
      webview.removeEventListener("new-window", handleNewWindow);
    };
  }, [completeAuthWithCode, showLoginFrame]);

  function startAuth() {
    if (!ipcRenderer?.invoke) {
      return;
    }

    setLoginError("");
    setShowLoginFrame(true);
  }

  async function logout() {
    if (!ipcRenderer?.invoke) {
      setUser(undefined);
      return;
    }

    await ipcRenderer.invoke("logout");
    setUser(undefined);
    setShowLoginFrame(false);
  }

  return (
    <div className="App">
      {!user ? (
        <div className="login">
          {!showLoginFrame ? (
            <button onClick={startAuth}>Login with Casdoor</button>
          ) : (
            <div className="login-frame">
              <div className="login-frame-toolbar">
                <span>Login with Casdoor</span>
                <button onClick={() => setShowLoginFrame(false)}>Cancel</button>
              </div>
              <webview
                ref={loginWebviewRef}
                className="login-webview"
                src={signinUrl}
              />
            </div>
          )}
          {loginError ? <div className="login-error">{loginError}</div> : null}
        </div>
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

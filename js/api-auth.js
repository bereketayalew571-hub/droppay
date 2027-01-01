(function () {
  const DROPPAY_TOKEN_STORAGE = {
    admin: "droppay_admin_token",
    merchant: "droppay_merchant_token",
    rider: "droppay_rider_token"
  };

  const DROPPAY_ROLE_STORAGE = {
    admin: "droppay_admin_api_key",
    merchant: "droppay_merchant_api_key",
    rider: "droppay_rider_api_key"
  };

  function safeStorageGet(storage, key) {
    try {
      return storage ? storage.getItem(key) : null;
    } catch (_) {
      return null;
    }
  }

  function safeStorageSet(storage, key, value) {
    try {
      if (storage) storage.setItem(key, value);
    } catch (_) {}
  }

  function safeStorageRemove(storage, key) {
    try {
      if (storage) storage.removeItem(key);
    } catch (_) {}
  }

  function getDropPaySessionToken(role) {
    const key = DROPPAY_TOKEN_STORAGE[role];
    if (!key) return "";
    const fromLocal = safeStorageGet(window.localStorage, key);
    const fromSession = safeStorageGet(window.sessionStorage, key);
    return String(fromLocal || fromSession || "").trim();
  }

  function setDropPaySessionToken(role, token, persist = true) {
    const key = DROPPAY_TOKEN_STORAGE[role];
    if (!key) return;
    safeStorageRemove(window.localStorage, key);
    safeStorageRemove(window.sessionStorage, key);
    if (token) {
      const target = persist ? window.localStorage : window.sessionStorage;
      safeStorageSet(target, key, String(token).trim());
    }
  }

  function clearDropPayAuth(role) {
    if (!role) return;
    const tokenKey = DROPPAY_TOKEN_STORAGE[role];
    const apiKeyStorage = DROPPAY_ROLE_STORAGE[role];
    if (tokenKey) {
      safeStorageRemove(window.localStorage, tokenKey);
      safeStorageRemove(window.sessionStorage, tokenKey);
    }
    if (apiKeyStorage) {
      safeStorageRemove(window.localStorage, apiKeyStorage);
      safeStorageRemove(window.sessionStorage, apiKeyStorage);
    }
  }

  function getDropPayApiKey(role) {
    const storageKey = DROPPAY_ROLE_STORAGE[role];
    if (!storageKey) return "";
    const globalKeys =
      (typeof window !== "undefined" && window.__DROPPAY_API_KEYS__) || {};
    return String(
      safeStorageGet(window.localStorage, storageKey) ||
        safeStorageGet(window.sessionStorage, storageKey) ||
        globalKeys[role] ||
        ""
    ).trim();
  }

  function notifyUnauthorized(role, status) {
    if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") {
      return;
    }
    window.dispatchEvent(
      new CustomEvent("droppay:unauthorized", { detail: { role, status } })
    );
  }

  function serializeBody(body, headers) {
    if (body === undefined || body === null) return undefined;
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      delete headers["Content-Type"];
      return body;
    }
    if (typeof body === "string") {
      if (!headers["Content-Type"]) {
        headers["Content-Type"] = "application/json";
      }
      return body;
    }
    if (!headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    return JSON.stringify(body);
  }

  async function apiFetch(url, { role, method = "GET", body, headers = {} } = {}) {
    const reqHeaders = { ...headers };
    const payload = serializeBody(body, reqHeaders);

    if (role) {
      const token = getDropPaySessionToken(role);
      if (token && !reqHeaders["Authorization"]) {
        reqHeaders["Authorization"] = `Bearer ${token}`;
      } else {
        const apiKey = getDropPayApiKey(role);
        if (apiKey && !reqHeaders["x-api-key"]) {
          reqHeaders["x-api-key"] = apiKey;
        }
      }
    }

    const res = await fetch(url, {
      method,
      headers: reqHeaders,
      body: payload
    });

    if (role && (res.status === 401 || res.status === 403)) {
      clearDropPayAuth(role);
      notifyUnauthorized(role, res.status);
    }

    return res;
  }

  window.DROPPAY_TOKEN_STORAGE = DROPPAY_TOKEN_STORAGE;
  window.DROPPAY_ROLE_STORAGE = DROPPAY_ROLE_STORAGE;
  window.getDropPaySessionToken = getDropPaySessionToken;
  window.setDropPaySessionToken = setDropPaySessionToken;
  window.clearDropPayAuth = clearDropPayAuth;
  window.getDropPayApiKey = getDropPayApiKey;
  window.apiFetch = apiFetch;
})();
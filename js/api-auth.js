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

function getDropPaySessionToken(role) {
  const key = DROPPAY_TOKEN_STORAGE[role];
  if (!key) return "";
  return (localStorage.getItem(key) || sessionStorage.getItem(key) || "").trim();
}

function setDropPaySessionToken(role, token, persist = true) {
  const key = DROPPAY_TOKEN_STORAGE[role];
  if (!key) return;
  localStorage.removeItem(key);
  sessionStorage.removeItem(key);
  if (token) {
    (persist ? localStorage : sessionStorage).setItem(key, String(token).trim());
  }
}

function clearDropPayAuth(role) {
  if (!role) return;
  const tokenKey = DROPPAY_TOKEN_STORAGE[role];
  const apiKeyStorage = DROPPAY_ROLE_STORAGE[role];
  if (tokenKey) {
    localStorage.removeItem(tokenKey);
    sessionStorage.removeItem(tokenKey);
  }
  if (apiKeyStorage) {
    localStorage.removeItem(apiKeyStorage);
  }
}

function getDropPayApiKey(role) {
  const storageKey = DROPPAY_ROLE_STORAGE[role];
  if (!storageKey) return "";
  const globalKeys = (typeof window !== "undefined" && window.__DROPPAY_API_KEYS__) || {};
  return String(localStorage.getItem(storageKey) || globalKeys[role] || "").trim();
}

function notifyUnauthorized(role, status) {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  window.dispatchEvent(
    new CustomEvent("droppay:unauthorized", { detail: { role, status } })
  );
}

async function apiFetch(url, { role, method = "GET", body, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (body !== undefined && !reqHeaders["Content-Type"]) {
    reqHeaders["Content-Type"] = "application/json";
  }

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
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  if (role && (res.status === 401 || res.status === 403)) {
    clearDropPayAuth(role);
    notifyUnauthorized(role, res.status);
  }

  return res;
}
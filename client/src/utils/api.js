import { apiBase, useMock } from "./config.js";

// Every call resolves to { success, message, data }, never throws.
export async function api(path, { method = "GET", body, query } = {}) {
  let url = path;
  if (query) {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") params.append(k, v);
    });
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }

  if (useMock) {
    const { mockRequest } = await import("../mock/server.js");
    return mockRequest(method, url, body);
  }

  try {
    const response = await fetch(`${apiBase}${url}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      credentials: "include",
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      window.dispatchEvent(new Event("wbt:unauthorized"));
    }
    return {
      success: Boolean(data.success),
      message: data.message || (response.ok ? "" : "Request failed"),
      data: data.data,
      status: response.status,
    };
  } catch {
    return {
      success: false,
      message: "Can't reach the server. Check your connection.",
      data: null,
      status: 0,
    };
  }
}

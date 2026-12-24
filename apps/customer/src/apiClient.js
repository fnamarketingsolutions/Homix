import axios from "axios";
import { API_PREFIX } from "@homix/shared";

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL || `http://localhost:4000${API_PREFIX}`,
  withCredentials: true,
  headers: { "Content-Type": "application/json" },
});

let csrfToken;
let csrfFetchedAt = 0;
let csrfRequest;
let refreshRequest;

async function ensureCsrfToken() {
  if (csrfToken && Date.now() - csrfFetchedAt < 30 * 60 * 1000) {
    return csrfToken;
  }
  csrfRequest ??= apiClient
    .get("/auth/csrf")
    .then(({ data }) => {
      csrfToken = data.data.csrfToken;
      csrfFetchedAt = Date.now();
      return csrfToken;
    })
    .finally(() => {
      csrfRequest = undefined;
    });
  return csrfRequest;
}

apiClient.interceptors.request.use(async (request) => {
  if (["post", "put", "patch", "delete"].includes(request.method?.toLowerCase())) {
    request.headers["X-CSRF-Token"] = await ensureCsrfToken();
  }
  if (typeof FormData !== "undefined" && request.data instanceof FormData) {
    request.headers.delete?.("Content-Type");
    delete request.headers["Content-Type"];
    delete request.headers["content-type"];
  }
  return request;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const request = error.config;
    const excludedAuthPath =
      /\/auth\/(?:login|admin\/login|register\/|refresh|logout|csrf|forgot-password|reset-password|verify-email|resend-verification)/.test(
        request?.url ?? "",
      );
    if (error.response?.status !== 401 || !request || request._retry || excludedAuthPath) {
      return Promise.reject(error);
    }

    request._retry = true;
    refreshRequest ??= apiClient
      .post("/auth/refresh")
      .finally(() => {
        refreshRequest = undefined;
      });
    try {
      await refreshRequest;
      return apiClient(request);
    } catch (refreshError) {
      return Promise.reject(refreshError);
    }
  },
);

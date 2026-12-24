import { config } from "../config/env.js";

const applications = [
  { origin: new URL(config.CLIENT_URL).origin, key: "customer" },
  { origin: new URL(config.PROVIDER_URL).origin, key: "provider" },
  { origin: new URL(config.ADMIN_URL).origin, key: "admin" },
];

export function getApplicationKey(origin) {
  return applications.find((application) => application.origin === origin)?.key ?? "customer";
}

export function getAuthCookieNames(origin) {
  const key = getApplicationKey(origin);
  return {
    access: `homix_${key}_access`,
    refresh: `homix_${key}_refresh`,
  };
}

function baseCookieOptions() {
  return {
    secure: config.NODE_ENV === "production",
    sameSite: config.NODE_ENV === "production" ? "none" : "lax",
  };
}

export function setAuthCookies(response, { accessToken, refreshToken }, origin) {
  const names = getAuthCookieNames(origin);
  response.cookie(names.access, accessToken, {
    ...baseCookieOptions(),
    httpOnly: true,
    path: "/",
    maxAge: config.ACCESS_TOKEN_TTL_SECONDS * 1000,
  });
  response.cookie(names.refresh, refreshToken, {
    ...baseCookieOptions(),
    httpOnly: true,
    path: "/api/v1/auth",
    maxAge: config.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(response, origin) {
  const names = getAuthCookieNames(origin);
  response.clearCookie(names.access, {
    ...baseCookieOptions(),
    httpOnly: true,
    path: "/",
  });
  response.clearCookie(names.refresh, {
    ...baseCookieOptions(),
    httpOnly: true,
    path: "/api/v1/auth",
  });
}

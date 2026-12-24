import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "../config/env.js";
import { HttpError } from "../utils/http-error.js";
import { getApplicationKey } from "../auth/cookies.js";

const developmentSecret = randomBytes(32);
const csrfSecret = config.JWT_ACCESS_SECRET ?? developmentSecret;

function csrfCookieName(origin) {
  return `homix_${getApplicationKey(origin)}_csrf`;
}

function signNonce(nonce) {
  return createHmac("sha256", csrfSecret).update(nonce).digest("base64url");
}

function secureStringEqual(left, right) {
  if (!left || !right) return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

export function createCsrfToken() {
  const nonce = randomBytes(32).toString("base64url");
  return `${nonce}.${signNonce(nonce)}`;
}

export function setCsrfCookie(response, token, origin) {
  response.cookie(csrfCookieName(origin), token, {
    httpOnly: false,
    secure: config.NODE_ENV === "production",
    sameSite: config.NODE_ENV === "production" ? "none" : "lax",
    path: "/",
    maxAge: 2 * 60 * 60 * 1000,
  });
}

export function requireCsrf(request, response, next) {
  const cookieToken = request.cookies?.[csrfCookieName(request.get("origin"))];
  const headerToken = request.get("x-csrf-token");

  if (!secureStringEqual(cookieToken, headerToken)) {
    next(new HttpError(403, "CSRF token is missing or invalid"));
    return;
  }

  const [nonce, signature, extra] = cookieToken.split(".");
  if (!nonce || !signature || extra || !secureStringEqual(signNonce(nonce), signature)) {
    next(new HttpError(403, "CSRF token is missing or invalid"));
    return;
  }

  next();
}

import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { successResponse } from "@homix/shared";
import { config } from "../config/env.js";
import { validate } from "../middleware/validate.js";
import { authenticate, requireRoles } from "./auth.middleware.js";
import {
  customerRegistrationSchema,
  emailSchemaBody,
  loginSchema,
  phoneCodeSchema,
  providerRegistrationSchema,
  resetPasswordSchema,
  tokenSchema,
} from "./auth.validators.js";
import {
  login,
  logout,
  refreshSession,
  registerCustomer,
  registerProvider,
  requestPasswordReset,
  resendEmailVerification,
  resendProviderPhoneCode,
  resetPassword,
  serializeUser,
  verifyEmail,
  verifyProviderPhone,
} from "./auth.service.js";
import { clearAuthCookies, getAuthCookieNames, setAuthCookies } from "./cookies.js";
import { createCsrfToken, requireCsrf, setCsrfCookie } from "../middleware/csrf.js";

const authRouter = Router();
const sensitiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.NODE_ENV === "test" ? 1000 : 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});
const phoneCodeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.NODE_ENV === "test" ? 1000 : 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

function asyncRoute(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

authRouter.get("/csrf", (request, response) => {
  const csrfToken = createCsrfToken();
  setCsrfCookie(response, csrfToken, request.get("origin"));
  response.json(successResponse({ csrfToken }));
});

authRouter.post(
  "/register/customer",
  sensitiveLimiter,
  requireCsrf,
  validate(customerRegistrationSchema),
  asyncRoute(async (request, response) => {
    const result = await registerCustomer(request.validated.body);
    response.status(201).json(successResponse(null, result.message));
  }),
);

authRouter.post(
  "/register/provider",
  sensitiveLimiter,
  requireCsrf,
  validate(providerRegistrationSchema),
  asyncRoute(async (request, response) => {
    const result = await registerProvider(request.validated.body);
    response.status(201).json(successResponse(null, result.message));
  }),
);

authRouter.post(
  "/login",
  sensitiveLimiter,
  requireCsrf,
  validate(loginSchema),
  asyncRoute(async (request, response) => {
    const result = await login(
      request.validated.body,
      request,
      ["customer", "provider"],
    );
    setAuthCookies(response, result.tokens, request.get("origin"));
    response.json(successResponse({ user: result.user }, "Signed in"));
  }),
);

authRouter.post(
  "/admin/login",
  sensitiveLimiter,
  requireCsrf,
  validate(loginSchema),
  asyncRoute(async (request, response) => {
    const result = await login(
      request.validated.body,
      request,
      ["admin", "super_admin"],
    );
    setAuthCookies(response, result.tokens, request.get("origin"));
    response.json(successResponse({ user: result.user }, "Signed in"));
  }),
);

authRouter.post(
  "/logout",
  requireCsrf,
  asyncRoute(async (request, response) => {
    await logout(request);
    clearAuthCookies(response, request.get("origin"));
    response.json(successResponse(null, "Signed out"));
  }),
);

authRouter.post(
  "/refresh",
  requireCsrf,
  asyncRoute(async (request, response) => {
    const result = await refreshSession(
      request.cookies?.[getAuthCookieNames(request.get("origin")).refresh],
      request,
    );
    setAuthCookies(response, result.tokens, request.get("origin"));
    response.json(successResponse({ user: result.user }, "Session refreshed"));
  }),
);

authRouter.post(
  "/verify-email",
  sensitiveLimiter,
  requireCsrf,
  validate(tokenSchema),
  asyncRoute(async (request, response) => {
    const user = await verifyEmail(request.validated.body.token);
    response.json(successResponse({ user }, "Email verified"));
  }),
);

authRouter.post(
  "/resend-verification",
  sensitiveLimiter,
  requireCsrf,
  validate(emailSchemaBody),
  asyncRoute(async (request, response) => {
    const result = await resendEmailVerification(request.validated.body.email);
    response.json(successResponse(null, result.message));
  }),
);

authRouter.post(
  "/verify-phone",
  phoneCodeLimiter,
  requireCsrf,
  authenticate,
  requireRoles("provider"),
  validate(phoneCodeSchema),
  asyncRoute(async (request, response) => {
    const user = await verifyProviderPhone(
      request.user,
      request.validated.body.code,
    );
    response.json(successResponse({ user }, "Phone number verified"));
  }),
);

authRouter.post(
  "/resend-phone-verification",
  phoneCodeLimiter,
  requireCsrf,
  authenticate,
  requireRoles("provider"),
  asyncRoute(async (request, response) => {
    const result = await resendProviderPhoneCode(request.user);
    response.json(successResponse(null, result.message));
  }),
);

authRouter.post(
  "/forgot-password",
  sensitiveLimiter,
  requireCsrf,
  validate(emailSchemaBody),
  asyncRoute(async (request, response) => {
    const result = await requestPasswordReset(request.validated.body.email);
    response.json(successResponse(null, result.message));
  }),
);

authRouter.post(
  "/reset-password",
  sensitiveLimiter,
  requireCsrf,
  validate(resetPasswordSchema),
  asyncRoute(async (request, response) => {
    const result = await resetPassword(
      request.validated.body.token,
      request.validated.body.password,
    );
    response.json(successResponse(null, result.message));
  }),
);

authRouter.get(
  "/me",
  authenticate,
  asyncRoute(async (request, response) => {
    response.json(successResponse({ user: serializeUser(request.user) }));
  }),
);

export default authRouter;

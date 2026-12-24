import jwt from "jsonwebtoken";
import { Session } from "../models/session.model.js";
import { User } from "../models/user.model.js";
import { HttpError } from "../utils/http-error.js";
import { getAuthCookieNames } from "./cookies.js";
import { getJwtSecret } from "./jwt-secret.js";
import { requireAdminPermission } from "../admin/admin-permissions.js";

export async function authenticate(request, response, next) {
  try {
    const cookieNames = getAuthCookieNames(request.get("origin"));
    const token = request.cookies?.[cookieNames.access];
    if (!token) throw new HttpError(401, "Authentication required");

    let payload;
    try {
      payload = jwt.verify(token, getJwtSecret(), {
        issuer: "homix-api",
        audience: "homix-app",
      });
    } catch {
      throw new HttpError(401, "Authentication required");
    }

    const [user, session] = await Promise.all([
      User.findById(payload.sub),
      Session.findOne({
        _id: payload.sid,
        user: payload.sub,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      }),
    ]);

    if (!user || !session) throw new HttpError(401, "Authentication required");
    if (user.status === "suspended" || user.status === "rejected") {
      throw new HttpError(403, "This account cannot access the platform");
    }

    request.user = user;
    request.sessionId = session._id;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRoles(...roles) {
  return (request, response, next) => {
    if (!request.user || !roles.includes(request.user.role)) {
      next(new HttpError(403, "You do not have permission to perform this action"));
      return;
    }

    if (
      request.user.status !== "active" &&
      !(request.user.role === "provider" && request.user.status === "pending")
    ) {
      next(new HttpError(403, "This account cannot access the platform"));
      return;
    }
    next();
  };
}

export { requireAdminPermission };

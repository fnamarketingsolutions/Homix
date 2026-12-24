import { HttpError } from "../utils/http-error.js";

export const ADMIN_ROLES = ["operations", "finance", "support"];

const permissionsByRole = {
  operations: [
    "dashboard:read",
    "users:read",
    "users:manage",
    "providers:read",
    "providers:manage",
    "catalog:manage",
    "bookings:read",
    "bookings:manage",
    "analytics:read",
    "finance:read",
    "disputes:read",
    "disputes:manage",
    "support:read",
    "support:manage",
    "cms:manage",
    "audit:read",
    "reviews:read",
    "reviews:manage",
  ],
  finance: [
    "dashboard:read",
    "bookings:read",
    "analytics:read",
    "finance:read",
    "finance:manage",
    "disputes:read",
    "disputes:manage",
    "audit:read",
    "reviews:read",
  ],
  support: [
    "dashboard:read",
    "users:read",
    "providers:read",
    "bookings:read",
    "disputes:read",
    "disputes:manage",
    "support:read",
    "support:manage",
    "audit:read",
    "reviews:read",
  ],
};

export function getAdminPermissions(user) {
  if (user?.role === "super_admin") return ["*"];
  return permissionsByRole[user?.adminRole] ?? [];
}

export function hasAdminPermission(user, permission) {
  return user?.role === "super_admin" || getAdminPermissions(user).includes(permission);
}

export function requireAdminPermission(permission) {
  return (request, _response, next) => {
    if (!hasAdminPermission(request.user, permission)) {
      next(new HttpError(403, "Your administrator role cannot perform this action"));
      return;
    }
    next();
  };
}

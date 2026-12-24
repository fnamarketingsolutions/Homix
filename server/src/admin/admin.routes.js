import { Router } from "express";
import { successResponse } from "@homix/shared";
import { authenticate, requireAdminPermission, requireRoles } from "../auth/auth.middleware.js";
import {
  documentReviewSchema,
  providerReviewSchema,
} from "../providers/provider.validators.js";
import {
  getProviderReviewDocumentUrl,
  getAdminProviderOverview,
  getAdminUserDetail,
  listProviderApplications,
  reviewProviderApplication,
  reviewProviderDocument,
} from "./admin.service.js";
import {
  adminInviteSchema,
  auditListQuerySchema,
  statusUpdateSchema,
  userListQuerySchema,
} from "../auth/auth.validators.js";
import { requireCsrf } from "../middleware/csrf.js";
import { validate } from "../middleware/validate.js";
import { HttpError } from "../utils/http-error.js";
import { getAdminAnalytics, getAdminFinance } from "./admin.analytics.js";
import {
  adminUserIdSchema,
  analyticsQuerySchema,
} from "./admin.validators.js";
import { providerApplicationsQuerySchema } from "../providers/provider.validators.js";
import {
  inviteAdmin,
  listAuditLogs,
  listUsers,
  updateUserStatus,
} from "./admin.service.js";

const adminRouter = Router();

function asyncRoute(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

adminRouter.use(authenticate, requireRoles("admin", "super_admin"));

adminRouter.get(
  "/users",
  requireAdminPermission("users:read"),
  validate(userListQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await listUsers(request.validated.query)));
  }),
);

adminRouter.get(
  "/users/:userId",
  requireAdminPermission("users:read"),
  validate(adminUserIdSchema, "params"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getAdminUserDetail(request.validated.params.userId)));
  }),
);

adminRouter.get(
  "/providers/:providerId/overview",
  requireAdminPermission("providers:read"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getAdminProviderOverview(request.params.providerId)));
  }),
);

adminRouter.get(
  "/analytics",
  requireAdminPermission("analytics:read"),
  validate(analyticsQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getAdminAnalytics(request.validated.query)));
  }),
);

adminRouter.get(
  "/finance",
  requireAdminPermission("finance:read"),
  validate(analyticsQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getAdminFinance(request.validated.query)));
  }),
);

adminRouter.get(
  "/providers",
  requireAdminPermission("providers:read"),
  validate(providerApplicationsQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await listProviderApplications(request.validated.query)));
  }),
);

adminRouter.patch(
  "/providers/:providerId/review",
  requireAdminPermission("providers:manage"),
  requireCsrf,
  validate(providerReviewSchema),
  asyncRoute(async (request, response) => {
    const result = await reviewProviderApplication(
      request.params.providerId,
      request.validated.body,
      request.user,
      request,
    );
    response.json(successResponse(result, "Provider application reviewed"));
  }),
);

adminRouter.patch(
  "/providers/:providerId/documents/:documentId/review",
  requireAdminPermission("providers:manage"),
  requireCsrf,
  validate(documentReviewSchema),
  asyncRoute(async (request, response) => {
    const document = await reviewProviderDocument(
      request.params.providerId,
      request.params.documentId,
      request.validated.body.decision,
      request.validated.body.note,
      request.user,
      request,
    );
    if (document.provider.toString() !== request.params.providerId) {
      throw new HttpError(404, "Provider document not found");
    }
    response.json(successResponse({ document }, "Provider document reviewed"));
  }),
);

adminRouter.get(
  "/providers/:providerId/documents/:documentId/download",
  requireAdminPermission("providers:read"),
  asyncRoute(async (request, response) => {
    const url = await getProviderReviewDocumentUrl(request.params.providerId, request.params.documentId);
    response.json(successResponse({ url, expiresInSeconds: 300 }));
  }),
);

adminRouter.post(
  "/users/admins",
  requireCsrf,
  requireRoles("super_admin"),
  validate(adminInviteSchema),
  asyncRoute(async (request, response) => {
    const user = await inviteAdmin(
      request.validated.body,
      request.user,
      request,
    );
    response.status(201).json(successResponse({ user }, "Admin invitation sent"));
  }),
);

adminRouter.patch(
  "/users/:userId/status",
  requireAdminPermission("users:manage"),
  requireCsrf,
  validate(statusUpdateSchema),
  asyncRoute(async (request, response) => {
    const { user, auditId } = await updateUserStatus(
      request.params.userId,
      request.validated.body.status,
      request.user,
      request,
    );
    response.json(
      successResponse(
        {
          user: {
            id: user._id.toString(),
            email: user.email,
            role: user.role,
            status: user.status,
          },
          auditId,
        },
        "User status updated",
      ),
    );
  }),
);

adminRouter.get(
  "/audit-logs",
  requireAdminPermission("audit:read"),
  validate(auditListQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    const { page, limit } = request.validated.query;
    response.json(successResponse(await listAuditLogs(page, limit)));
  }),
);

export default adminRouter;

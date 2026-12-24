import { Router } from "express";
import { successResponse } from "@homix/shared";
import { authenticate, requireAdminPermission, requireRoles } from "../auth/auth.middleware.js";
import { requireCsrf } from "../middleware/csrf.js";
import { validate } from "../middleware/validate.js";
import { AdminAuditLog } from "../models/admin-audit-log.model.js";
import { HttpError } from "../utils/http-error.js";
import {
  contentCreateSchema,
  contentIdSchema,
  contentQuerySchema,
  contentUpdateSchema,
} from "../admin/admin.validators.js";
import { ContentItem } from "./content-item.model.js";

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
}

function auditContext(request) {
  return {
    ipAddress: request.ip?.slice(0, 64),
    userAgent: request.get("user-agent")?.slice(0, 500),
  };
}

const publicRouter = Router();
publicRouter.get("/", validate(contentQuerySchema, "query"), asyncRoute(async (request, response) => {
  const filter = { isPublished: true };
  if (request.validated.query.kind) filter.kind = request.validated.query.kind;
  const content = await ContentItem.find(filter).sort({ kind: 1, sortOrder: 1, updatedAt: -1 }).lean();
  response.json(successResponse({ content }));
}));
publicRouter.get("/:kind/:slug", asyncRoute(async (request, response) => {
  const content = await ContentItem.findOne({
    kind: request.params.kind,
    slug: request.params.slug,
    isPublished: true,
  }).lean();
  if (!content) throw new HttpError(404, "Content not found");
  response.json(successResponse({ content }));
}));

const adminRouter = Router();
adminRouter.use(authenticate, requireRoles("admin", "super_admin"));
adminRouter.get("/", requireAdminPermission("cms:manage"), validate(contentQuerySchema, "query"), asyncRoute(async (request, response) => {
  const filter = request.validated.query.kind ? { kind: request.validated.query.kind } : {};
  const content = await ContentItem.find(filter).sort({ kind: 1, sortOrder: 1, updatedAt: -1 }).lean();
  response.json(successResponse({ content }));
}));
adminRouter.post("/", requireAdminPermission("cms:manage"), requireCsrf, validate(contentCreateSchema), asyncRoute(async (request, response) => {
  const item = await ContentItem.create({
    ...request.validated.body,
    createdBy: request.user._id,
    updatedBy: request.user._id,
  });
  await AdminAuditLog.create({
    actor: request.user._id,
    action: "cms.content_created",
    metadata: { contentId: item._id.toString(), kind: item.kind, slug: item.slug, isPublished: item.isPublished },
    ...auditContext(request),
  });
  response.status(201).json(successResponse({ item }, "Content created"));
}));
adminRouter.patch("/:contentId", requireAdminPermission("cms:manage"), requireCsrf, validate(contentIdSchema, "params"), validate(contentUpdateSchema), asyncRoute(async (request, response) => {
  const item = await ContentItem.findById(request.validated.params.contentId);
  if (!item) throw new HttpError(404, "Content not found");
  Object.assign(item, request.validated.body, { updatedBy: request.user._id });
  await item.save();
  await AdminAuditLog.create({
    actor: request.user._id,
    action: "cms.content_updated",
    metadata: { contentId: item._id.toString(), kind: item.kind, slug: item.slug, isPublished: item.isPublished },
    ...auditContext(request),
  });
  response.json(successResponse({ item }, "Content updated"));
}));
adminRouter.delete("/:contentId", requireAdminPermission("cms:manage"), requireCsrf, validate(contentIdSchema, "params"), asyncRoute(async (request, response) => {
  const item = await ContentItem.findByIdAndDelete(request.validated.params.contentId);
  if (!item) throw new HttpError(404, "Content not found");
  await AdminAuditLog.create({
    actor: request.user._id,
    action: "cms.content_deleted",
    metadata: { contentId: item._id.toString(), kind: item.kind, slug: item.slug },
    ...auditContext(request),
  });
  response.json(successResponse({ id: item._id }, "Content deleted"));
}));

export { adminRouter as adminContentRouter, publicRouter as contentRouter };

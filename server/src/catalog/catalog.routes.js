import mongoose from "mongoose";
import { Router } from "express";
import { successResponse } from "@homix/shared";
import { authenticate, requireAdminPermission, requireRoles } from "../auth/auth.middleware.js";
import { requireCsrf } from "../middleware/csrf.js";
import { validate } from "../middleware/validate.js";
import { HttpError } from "../utils/http-error.js";
import { AdminAuditLog } from "../models/admin-audit-log.model.js";
import { Service } from "./models/service.model.js";
import { ServiceCategory } from "./models/service-category.model.js";
import { ServiceQuestion } from "./models/service-question.model.js";
import { ServiceAddon } from "./models/service-addon.model.js";
import { PricingRule } from "./models/pricing-rule.model.js";
import { ServiceArea } from "./models/service-area.model.js";
import {
  addonSchema,
  addonUpdateSchema,
  catalogListQuerySchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  estimateSchema,
  pricingRuleSchema,
  presignSchema,
  questionSchema,
  questionUpdateSchema,
  serviceAreaListSchema,
  serviceAreaSchema,
  serviceCreateSchema,
  serviceUpdateSchema,
} from "./catalog.validators.js";
import {
  checkServiceAvailability,
  createCategory,
  createCustomerEstimate,
  createPricingRule,
  createService,
  createServiceAddon,
  createServiceQuestion,
  deleteServiceAddon,
  deleteServiceQuestion,
  getPricingRule,
  getPublicServiceDetail,
  getServiceByKey,
  listAdminCategories,
  listAdminServices,
  listPublicCategories,
  listPublicServices,
  listServiceAddons,
  listServiceAreas,
  listServiceQuestions,
  replaceServiceAreas,
  updateCategory,
  updateService,
  updateServiceAddon,
  updateServiceQuestion,
} from "./catalog.service.js";
import { receiveImage, uploadCatalogImage } from "./image-upload.js";

const publicRouter = Router();
const adminRouter = Router();
const privateUploadRouter = Router();

function asyncRoute(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

function serviceKey(request) {
  return request.params.serviceKey ?? request.params.serviceId;
}

function catalogSnapshot(document) {
  if (!document) return null;
  const source = document.toObject ? document.toObject() : document;
  const fields = [
    "name", "slug", "description", "isActive", "sortOrder", "version",
    "pricingModel", "postcode", "key", "label", "type", "options",
    "required", "pricingType", "unitAmount", "maxQuantity", "baseAmount",
    "hourlyRate", "minimumCharge", "quantityQuestionKey",
    "propertySizeQuestionKey", "commissionBps", "estimatedDurationMinutes",
  ];
  const snapshot = { id: source._id?.toString() };
  for (const field of fields) {
    if (source[field] !== undefined) snapshot[field] = source[field];
  }
  for (const field of ["category", "service"]) {
    if (source[field] !== undefined) snapshot[field] = source[field]?.toString?.() ?? source[field];
  }
  return snapshot;
}

async function recordCatalogMutation(request, action, resourceType, resourceId, before, after) {
  const beforeSnapshot = Array.isArray(before) ? before.map(catalogSnapshot) : catalogSnapshot(before);
  const afterSnapshot = Array.isArray(after) ? after.map(catalogSnapshot) : catalogSnapshot(after);
  await AdminAuditLog.create({
    actor: request.user._id,
    action: `catalog.${action}`,
    metadata: {
      resourceType,
      resourceId: resourceId?.toString() ?? null,
      changedFields: Object.keys(request.validated?.body ?? {}),
      before: beforeSnapshot,
      after: afterSnapshot,
    },
    ipAddress: request.ip?.slice(0, 64),
    userAgent: request.get("user-agent")?.slice(0, 500),
  });
}

async function findBefore(Model, filter) {
  const ids = ["_id", "service"].filter((key) => filter[key] !== undefined).map((key) => filter[key]);
  if (ids.some((id) => !mongoose.isValidObjectId(id))) return null;
  return Model.findOne(filter).lean();
}

publicRouter.get(
  "/categories",
  asyncRoute(async (request, response) => {
    response.json(successResponse({ categories: await listPublicCategories() }));
  }),
);

publicRouter.get(
  "/categories/:categorySlug/services",
  validate(catalogListQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    const { page, limit } = request.validated.query;
    response.json(
      successResponse(
        await listPublicServices({
          categorySlug: request.params.categorySlug,
          page,
          limit,
        }),
      ),
    );
  }),
);

publicRouter.get(
  "/services/:serviceKey",
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getPublicServiceDetail(serviceKey(request))));
  }),
);

publicRouter.get(
  "/services/:serviceKey/questions",
  asyncRoute(async (request, response) => {
    response.json(
      successResponse(await listServiceQuestions(serviceKey(request), { activeOnly: true })),
    );
  }),
);

publicRouter.get(
  "/services/:serviceKey/addons",
  asyncRoute(async (request, response) => {
    response.json(
      successResponse(await listServiceAddons(serviceKey(request), { activeOnly: true })),
    );
  }),
);

publicRouter.get(
  "/services/:serviceKey/availability",
  asyncRoute(async (request, response) => {
    if (typeof request.query.postcode !== "string") {
      throw new HttpError(400, "A postcode query parameter is required");
    }
    const parsed = serviceAreaSchema.safeParse({ postcode: request.query.postcode });
    if (!parsed.success) throw parsed.error;
    response.json(
      successResponse(
        await checkServiceAvailability(serviceKey(request), parsed.data.postcode),
      ),
    );
  }),
);

publicRouter.post(
  "/services/:serviceKey/estimate",
  authenticate,
  requireRoles("customer"),
  requireCsrf,
  validate(estimateSchema),
  asyncRoute(async (request, response) => {
    const estimate = await createCustomerEstimate(
      serviceKey(request),
      request.validated.body,
      request.user._id,
    );
    response.status(201).json(successResponse({ estimate }, "Estimate calculated"));
  }),
);

privateUploadRouter.post(
  "/service-photo",
  authenticate,
  requireRoles("customer", "provider", "admin", "super_admin"),
  requireCsrf,
  receiveImage,
  asyncRoute(async (request, response) => {
    const uploaded = await uploadCatalogImage(
      request.file,
      request.user._id.toString(),
      "service-photo",
    );
    response.status(201).json(successResponse({ file: uploaded }, "Photo uploaded"));
  }),
);

adminRouter.use(authenticate, requireRoles("admin", "super_admin"), requireAdminPermission("catalog:manage"));

adminRouter.get(
  "/categories",
  validate(catalogListQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await listAdminCategories(request.validated.query)));
  }),
);

adminRouter.post(
  "/categories",
  requireCsrf,
  validate(categoryCreateSchema),
  asyncRoute(async (request, response) => {
    const category = await createCategory(request.validated.body);
    await recordCatalogMutation(request, "category_created", "category", category._id, null, category);
    response.status(201).json(successResponse({ category }, "Category created"));
  }),
);

adminRouter.patch(
  "/categories/:categoryId",
  requireCsrf,
  validate(categoryUpdateSchema),
  asyncRoute(async (request, response) => {
    const before = await findBefore(ServiceCategory, { _id: request.params.categoryId });
    const category = await updateCategory(
      request.params.categoryId,
      request.validated.body,
    );
    await recordCatalogMutation(request, "category_updated", "category", category._id, before, category);
    response.json(successResponse({ category }, "Category updated"));
  }),
);

adminRouter.get(
  "/services",
  validate(catalogListQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await listAdminServices(request.validated.query)));
  }),
);

adminRouter.post(
  "/services",
  requireCsrf,
  validate(serviceCreateSchema),
  asyncRoute(async (request, response) => {
    const service = await createService(request.validated.body);
    await recordCatalogMutation(request, "service_created", "service", service._id, null, service);
    response.status(201).json(successResponse({ service }, "Service created"));
  }),
);

adminRouter.patch(
  "/services/:serviceId",
  requireCsrf,
  validate(serviceUpdateSchema),
  asyncRoute(async (request, response) => {
    const before = await findBefore(Service, { _id: request.params.serviceId });
    const service = await updateService(
      request.params.serviceId,
      request.validated.body,
    );
    await recordCatalogMutation(request, "service_updated", "service", service._id, before, service);
    response.json(successResponse({ service }, "Service updated"));
  }),
);

adminRouter.get(
  "/services/:serviceId/questions",
  asyncRoute(async (request, response) => {
    response.json(successResponse(await listServiceQuestions(request.params.serviceId)));
  }),
);

adminRouter.post(
  "/services/:serviceId/questions",
  requireCsrf,
  validate(questionSchema),
  asyncRoute(async (request, response) => {
    const question = await createServiceQuestion(
      request.params.serviceId,
      request.validated.body,
    );
    await recordCatalogMutation(request, "question_created", "service_question", question._id, null, question);
    response.status(201).json(successResponse({ question }, "Question created"));
  }),
);

adminRouter.patch(
  "/services/:serviceId/questions/:questionId",
  requireCsrf,
  validate(questionUpdateSchema),
  asyncRoute(async (request, response) => {
    const before = await findBefore(ServiceQuestion, { _id: request.params.questionId, service: request.params.serviceId });
    const question = await updateServiceQuestion(
      request.params.serviceId,
      request.params.questionId,
      request.validated.body,
    );
    await recordCatalogMutation(request, "question_updated", "service_question", question._id, before, question);
    response.json(successResponse({ question }, "Question updated"));
  }),
);

adminRouter.delete(
  "/services/:serviceId/questions/:questionId",
  requireCsrf,
  asyncRoute(async (request, response) => {
    const before = await findBefore(ServiceQuestion, { _id: request.params.questionId, service: request.params.serviceId });
    await deleteServiceQuestion(request.params.serviceId, request.params.questionId);
    await recordCatalogMutation(request, "question_deleted", "service_question", request.params.questionId, before, null);
    response.json(successResponse(null, "Question deleted"));
  }),
);

adminRouter.get(
  "/services/:serviceId/addons",
  asyncRoute(async (request, response) => {
    response.json(successResponse(await listServiceAddons(request.params.serviceId)));
  }),
);

adminRouter.post(
  "/services/:serviceId/addons",
  requireCsrf,
  validate(addonSchema),
  asyncRoute(async (request, response) => {
    const addon = await createServiceAddon(
      request.params.serviceId,
      request.validated.body,
    );
    await recordCatalogMutation(request, "addon_created", "service_addon", addon._id, null, addon);
    response.status(201).json(successResponse({ addon }, "Add-on created"));
  }),
);

adminRouter.patch(
  "/services/:serviceId/addons/:addonId",
  requireCsrf,
  validate(addonUpdateSchema),
  asyncRoute(async (request, response) => {
    const before = await findBefore(ServiceAddon, { _id: request.params.addonId, service: request.params.serviceId });
    const addon = await updateServiceAddon(
      request.params.serviceId,
      request.params.addonId,
      request.validated.body,
    );
    await recordCatalogMutation(request, "addon_updated", "service_addon", addon._id, before, addon);
    response.json(successResponse({ addon }, "Add-on updated"));
  }),
);

adminRouter.delete(
  "/services/:serviceId/addons/:addonId",
  requireCsrf,
  asyncRoute(async (request, response) => {
    const before = await findBefore(ServiceAddon, { _id: request.params.addonId, service: request.params.serviceId });
    await deleteServiceAddon(request.params.serviceId, request.params.addonId);
    await recordCatalogMutation(request, "addon_deleted", "service_addon", request.params.addonId, before, null);
    response.json(successResponse(null, "Add-on deleted"));
  }),
);

adminRouter.get(
  "/services/:serviceId/pricing",
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getPricingRule(request.params.serviceId)));
  }),
);

adminRouter.put(
  "/services/:serviceId/pricing",
  requireCsrf,
  validate(pricingRuleSchema),
  asyncRoute(async (request, response) => {
    const before = await findBefore(PricingRule, { service: request.params.serviceId, isActive: true });
    const rule = await createPricingRule(
      request.params.serviceId,
      request.validated.body,
    );
    await recordCatalogMutation(request, "pricing_rule_created", "pricing_rule", rule._id, before, rule);
    response.status(201).json(successResponse({ rule }, "Pricing rule version created"));
  }),
);

adminRouter.get(
  "/services/:serviceId/areas",
  asyncRoute(async (request, response) => {
    response.json(
      successResponse({ areas: await listServiceAreas(request.params.serviceId) }),
    );
  }),
);

adminRouter.put(
  "/services/:serviceId/areas",
  requireCsrf,
  validate(serviceAreaListSchema),
  asyncRoute(async (request, response) => {
    const { areas } = request.validated.body;
    const postcodes = areas.map((area) => area.postcode);
    if (new Set(postcodes).size !== postcodes.length) {
      throw new HttpError(400, "Postcodes must be unique");
    }
    const before = mongoose.isValidObjectId(request.params.serviceId)
      ? await ServiceArea.find({ service: request.params.serviceId }).lean()
      : null;
    const updatedAreas = await replaceServiceAreas(
      request.params.serviceId,
      areas,
    );
    await recordCatalogMutation(request, "service_areas_replaced", "service_area", request.params.serviceId, before, updatedAreas);
    response.json(successResponse({ areas: updatedAreas }, "Service areas updated"));
  }),
);

adminRouter.post(
  "/uploads/service-image",
  requireCsrf,
  receiveImage,
  asyncRoute(async (request, response) => {
    const uploaded = await uploadCatalogImage(
      request.file,
      request.user._id.toString(),
      "service-image",
    );
    response.status(201).json(successResponse({ file: uploaded }, "Image uploaded"));
  }),
);

const catalogRouter = Router();
catalogRouter.use(publicRouter);

export { adminRouter, catalogRouter, privateUploadRouter };

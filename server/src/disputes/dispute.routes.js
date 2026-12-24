import { Router } from "express";
import { successResponse } from "@homix/shared";
import { authenticate, requireAdminPermission, requireRoles } from "../auth/auth.middleware.js";
import { requireCsrf } from "../middleware/csrf.js";
import { validate } from "../middleware/validate.js";
import {
  disputeCreateSchema,
  disputeDecisionSchema,
  disputeListQuerySchema,
  disputeResponseSchema,
} from "../admin/admin.validators.js";
import {
  createBookingDispute,
  decideDispute,
  getAdminDispute,
  getParticipantDispute,
  listAdminDisputes,
  respondToBookingDispute,
} from "./dispute.service.js";

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
}

const participantRouter = Router();
participantRouter.use(authenticate, requireRoles("customer", "provider"));
participantRouter.post("/bookings/:bookingId", requireCsrf, validate(disputeCreateSchema), asyncRoute(async (request, response) => {
  const dispute = await createBookingDispute(request.user, request.params.bookingId, request.validated.body);
  response.status(201).json(successResponse({ dispute }, "Booking dispute submitted"));
}));
participantRouter.post("/bookings/:bookingId/response", requireRoles("customer", "provider"), requireCsrf, validate(disputeResponseSchema), asyncRoute(async (request, response) => {
  const dispute = await respondToBookingDispute(request.user, request.params.bookingId, request.validated.body);
  response.json(successResponse({ dispute }, "Dispute response submitted"));
}));
participantRouter.get("/bookings/:bookingId", asyncRoute(async (request, response) => {
  response.json(successResponse({ dispute: await getParticipantDispute(request.user, request.params.bookingId) }));
}));

const adminRouter = Router();
adminRouter.use(authenticate, requireRoles("admin", "super_admin"));
adminRouter.get("/", requireAdminPermission("disputes:read"), validate(disputeListQuerySchema, "query"), asyncRoute(async (request, response) => {
  response.json(successResponse({ disputes: await listAdminDisputes(request.validated.query.status) }));
}));
adminRouter.get("/:disputeId", requireAdminPermission("disputes:read"), asyncRoute(async (request, response) => {
  response.json(successResponse({ dispute: await getAdminDispute(request.params.disputeId) }));
}));
adminRouter.patch("/:disputeId/decision", requireAdminPermission("disputes:manage"), requireCsrf, validate(disputeDecisionSchema), asyncRoute(async (request, response) => {
  const dispute = await decideDispute(request.params.disputeId, request.validated.body, request.user, request);
  response.json(successResponse({ dispute }, "Dispute decision recorded"));
}));

export { adminRouter as adminDisputeRouter, participantRouter as disputeRouter };

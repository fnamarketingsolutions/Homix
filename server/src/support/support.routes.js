import { Router } from "express";
import { successResponse } from "@homix/shared";
import { authenticate, requireAdminPermission, requireRoles } from "../auth/auth.middleware.js";
import { requireCsrf } from "../middleware/csrf.js";
import { validate } from "../middleware/validate.js";
import {
  supportMessageSchema,
  supportTicketCreateSchema,
  supportTicketQuerySchema,
  supportTicketUpdateSchema,
} from "../admin/admin.validators.js";
import {
  createSupportTicket,
  getAdminSupportTicket,
  getRequesterTicket,
  listAdminSupportTickets,
  listRequesterTickets,
  respondToSupportTicket,
  updateAdminSupportTicket,
} from "./support.service.js";

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
}

const requesterRouter = Router();
requesterRouter.use(authenticate, requireRoles("customer", "provider"));
requesterRouter.get("/tickets", asyncRoute(async (request, response) => {
  response.json(successResponse({ tickets: await listRequesterTickets(request.user) }));
}));
requesterRouter.post("/tickets", requireCsrf, validate(supportTicketCreateSchema), asyncRoute(async (request, response) => {
  const ticket = await createSupportTicket(request.user, request.validated.body);
  response.status(201).json(successResponse({ ticket }, "Support ticket created"));
}));
requesterRouter.get("/tickets/:ticketId", asyncRoute(async (request, response) => {
  response.json(successResponse({ ticket: await getRequesterTicket(request.user, request.params.ticketId) }));
}));
requesterRouter.post("/tickets/:ticketId/messages", requireCsrf, validate(supportMessageSchema), asyncRoute(async (request, response) => {
  const ticket = await respondToSupportTicket(request.user, request.params.ticketId, request.validated.body.message);
  response.json(successResponse({ ticket }, "Support response added"));
}));

const adminRouter = Router();
adminRouter.use(authenticate, requireRoles("admin", "super_admin"));
adminRouter.get("/tickets", requireAdminPermission("support:read"), validate(supportTicketQuerySchema, "query"), asyncRoute(async (request, response) => {
  response.json(successResponse({ tickets: await listAdminSupportTickets(request.validated.query) }));
}));
adminRouter.get("/tickets/:ticketId", requireAdminPermission("support:read"), asyncRoute(async (request, response) => {
  response.json(successResponse({ ticket: await getAdminSupportTicket(request.params.ticketId) }));
}));
adminRouter.patch("/tickets/:ticketId", requireAdminPermission("support:manage"), requireCsrf, validate(supportTicketUpdateSchema), asyncRoute(async (request, response) => {
  const ticket = await updateAdminSupportTicket(request.params.ticketId, request.validated.body, request.user, request);
  response.json(successResponse({ ticket }, "Support ticket updated"));
}));

export { adminRouter as adminSupportRouter, requesterRouter as supportRouter };

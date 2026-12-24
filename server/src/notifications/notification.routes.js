import { Router } from "express";
import { successResponse } from "@homix/shared";
import { authenticate } from "../auth/auth.middleware.js";
import { requireCsrf } from "../middleware/csrf.js";
import { validate } from "../middleware/validate.js";
import { notificationPreferencesSchema } from "../payments/payment.validators.js";
import {
  getNotificationPreferences,
  markNotificationRead,
  listNotifications,
  updateNotificationPreferences,
} from "./notification.service.js";

const notificationRouter = Router();

function asyncRoute(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

notificationRouter.use(authenticate);
notificationRouter.get(
  "/",
  asyncRoute(async (request, response) => {
    response.json(successResponse(await listNotifications(request.user._id)));
  }),
);
notificationRouter.get(
  "/preferences",
  asyncRoute(async (request, response) => {
    response.json(successResponse({
      preferences: await getNotificationPreferences(request.user._id),
    }));
  }),
);
notificationRouter.patch(
  "/preferences",
  requireCsrf,
  validate(notificationPreferencesSchema),
  asyncRoute(async (request, response) => {
    response.json(successResponse({
      preferences: await updateNotificationPreferences(request.user._id, request.validated.body),
    }, "Notification preferences updated"));
  }),
);
notificationRouter.patch(
  "/:notificationId/read",
  requireCsrf,
  asyncRoute(async (request, response) => {
    const notification = await markNotificationRead(request.user._id, request.params.notificationId);
    response.json(successResponse({ notification }));
  }),
);

export default notificationRouter;

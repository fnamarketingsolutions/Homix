import { Router } from "express";
import { successResponse } from "@homix/shared";
import { authenticate, requireRoles } from "../auth/auth.middleware.js";
import {
  addressSchema,
  addressUpdateSchema,
  customerProfileSchema,
} from "../auth/auth.validators.js";
import { requireCsrf } from "../middleware/csrf.js";
import { validate } from "../middleware/validate.js";
import {
  createCustomerAddress,
  addFavoriteProvider,
  addFavoriteService,
  deleteCustomerAddress,
  getCustomerFavorites,
  getCustomerProfile,
  setDefaultCustomerAddress,
  updateCustomerAddress,
  updateCustomerProfile,
  removeFavoriteProvider,
  removeFavoriteService,
} from "./customer.service.js";

const customerRouter = Router();

function asyncRoute(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

customerRouter.use(authenticate, requireRoles("customer"));

customerRouter.get(
  "/me/favorites",
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getCustomerFavorites(request.user._id)));
  }),
);

customerRouter.put(
  "/me/favorites/services/:serviceId",
  requireCsrf,
  asyncRoute(async (request, response) => {
    response.json(successResponse(await addFavoriteService(request.user._id, request.params.serviceId), "Service saved"));
  }),
);

customerRouter.delete(
  "/me/favorites/services/:serviceId",
  requireCsrf,
  asyncRoute(async (request, response) => {
    response.json(successResponse(await removeFavoriteService(request.user._id, request.params.serviceId), "Service removed"));
  }),
);

customerRouter.put(
  "/me/favorites/providers/:providerId",
  requireCsrf,
  asyncRoute(async (request, response) => {
    response.json(successResponse(await addFavoriteProvider(request.user._id, request.params.providerId), "Provider saved"));
  }),
);

customerRouter.delete(
  "/me/favorites/providers/:providerId",
  requireCsrf,
  asyncRoute(async (request, response) => {
    response.json(successResponse(await removeFavoriteProvider(request.user._id, request.params.providerId), "Provider removed"));
  }),
);

customerRouter.get(
  "/me",
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getCustomerProfile(request.user)));
  }),
);

customerRouter.patch(
  "/me",
  requireCsrf,
  validate(customerProfileSchema),
  asyncRoute(async (request, response) => {
    response.json(
      successResponse(
        await updateCustomerProfile(request.user, request.validated.body),
        "Profile updated",
      ),
    );
  }),
);

customerRouter.post(
  "/me/addresses",
  requireCsrf,
  validate(addressSchema),
  asyncRoute(async (request, response) => {
    const address = await createCustomerAddress(
      request.user._id,
      request.validated.body,
    );
    response.status(201).json(successResponse({ address }, "Address saved"));
  }),
);

customerRouter.patch(
  "/me/addresses/:addressId",
  requireCsrf,
  validate(addressUpdateSchema),
  asyncRoute(async (request, response) => {
    const address = await updateCustomerAddress(
      request.user._id,
      request.params.addressId,
      request.validated.body,
    );
    response.json(successResponse({ address }, "Address updated"));
  }),
);

customerRouter.patch(
  "/me/addresses/:addressId/default",
  requireCsrf,
  asyncRoute(async (request, response) => {
    const address = await setDefaultCustomerAddress(
      request.user._id,
      request.params.addressId,
    );
    response.json(successResponse({ address }, "Default address updated"));
  }),
);

customerRouter.delete(
  "/me/addresses/:addressId",
  requireCsrf,
  asyncRoute(async (request, response) => {
    await deleteCustomerAddress(request.user._id, request.params.addressId);
    response.json(successResponse(null, "Address deleted"));
  }),
);

export default customerRouter;

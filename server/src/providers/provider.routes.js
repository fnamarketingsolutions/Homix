import { Router } from "express";
import { successResponse } from "@homix/shared";
import { authenticate, requireRoles } from "../auth/auth.middleware.js";
import { providerProfileSchema } from "../auth/auth.validators.js";
import { requireCsrf } from "../middleware/csrf.js";
import { validate } from "../middleware/validate.js";
import { ProviderDocument } from "./provider-document.model.js";
import {
  bookingListQuerySchema,
  cancellationRequestSchema,
  providerAvailabilitySchema,
} from "../bookings/booking.validators.js";
import {
  getProviderAvailability,
  listProviderBookings,
  requestBookingExtension,
  requestBookingCancellation,
  recordProviderWorkPhoto,
  getProviderWorkPhotoUrls,
  updateProviderJobStatus,
  updateProviderAvailability,
} from "../bookings/booking.service.js";
import {
  getProviderProfile,
  getProviderEarnings,
  submitProviderOnboarding,
  updateProviderProfile,
} from "./provider.service.js";
import { providerDocumentMetadataSchema } from "./provider.validators.js";
import {
  receiveProviderDocument,
  receiveProviderWorkPhoto,
} from "./provider-document-upload.js";
import { HttpError } from "../utils/http-error.js";
import {
  acceptJobOffer,
  declineJobOffer,
  listProviderJobOffers,
} from "../matching/matching.service.js";
import {
  extensionRequestSchema,
  providerBookingActionSchema,
  providerJobStatusSchema,
  workPhotoQuerySchema,
} from "./provider.validators.js";
import {
  getProviderDocumentDownload,
  uploadProviderDocument,
} from "./provider.service.js";

const providerRouter = Router();

function asyncRoute(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

function requireActiveProvider(request, response, next) {
  if (request.user?.status !== "active") {
    next(new HttpError(403, "Provider approval is required before accessing jobs"));
    return;
  }
  next();
}

providerRouter.use(authenticate, requireRoles("provider"));

providerRouter.get(
  "/me",
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getProviderProfile(request.user)));
  }),
);

providerRouter.patch(
  "/me",
  requireCsrf,
  validate(providerProfileSchema),
  asyncRoute(async (request, response) => {
    await updateProviderProfile(request.user._id, request.validated.body);
    response.json(
      successResponse(await getProviderProfile(request.user), "Profile updated"),
    );
  }),
);

providerRouter.post(
  "/me/onboarding/submit",
  requireCsrf,
  asyncRoute(async (request, response) => {
    response.json(
      successResponse(
        await submitProviderOnboarding(request.user._id),
        "Profile submitted for platform review",
      ),
    );
  }),
);

providerRouter.post(
  "/me/documents",
  requireCsrf,
  receiveProviderDocument,
  asyncRoute(async (request, response) => {
    const parsed = providerDocumentMetadataSchema.safeParse(request.body);
    if (!parsed.success) throw parsed.error;
    const document = await uploadProviderDocument(request.user._id, request.file, parsed.data);
    const safeDocument = document.toObject();
    delete safeDocument.storageKey;
    response.status(201).json(successResponse({ document: safeDocument }, "Document uploaded for review"));
  }),
);

providerRouter.get(
  "/me/documents",
  asyncRoute(async (request, response) => {
    const documents = await ProviderDocument.find({ provider: request.user._id })
      .select("-storageKey")
      .sort({ createdAt: -1 })
      .lean();
    response.json(successResponse({ documents }));
  }),
);

providerRouter.get(
  "/me/documents/:documentId/download",
  asyncRoute(async (request, response) => {
    const url = await getProviderDocumentDownload(request.user._id, request.params.documentId);
    response.json(successResponse({ url, expiresInSeconds: 300 }));
  }),
);

providerRouter.get(
  "/me/availability",
  asyncRoute(async (request, response) => {
    response.json(successResponse({ availability: await getProviderAvailability(request.user._id) }));
  }),
);

providerRouter.put(
  "/me/availability",
  requireCsrf,
  validate(providerAvailabilitySchema),
  asyncRoute(async (request, response) => {
    const availability = await updateProviderAvailability(
      request.user._id,
      request.validated.body,
    );
    response.json(successResponse({ availability }, "Availability updated"));
  }),
);

providerRouter.get(
  "/me/bookings",
  requireActiveProvider,
  validate(bookingListQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await listProviderBookings(request.user._id, request.validated.query)));
  }),
);

providerRouter.get(
  "/me/job-offers",
  requireActiveProvider,
  asyncRoute(async (request, response) => {
    response.json(successResponse({ offers: await listProviderJobOffers(request.user._id) }));
  }),
);

providerRouter.post(
  "/me/job-offers/:offerId/accept",
  requireActiveProvider,
  requireCsrf,
  asyncRoute(async (request, response) => {
    const booking = await acceptJobOffer(request.user._id, request.params.offerId);
    response.json(successResponse({ booking }, "Job accepted"));
  }),
);

providerRouter.post(
  "/me/job-offers/:offerId/decline",
  requireActiveProvider,
  requireCsrf,
  validate(providerBookingActionSchema),
  asyncRoute(async (request, response) => {
    const result = await declineJobOffer(
      request.user._id,
      request.params.offerId,
      request.validated.body.reason,
    );
    response.json(successResponse(result, "Job declined"));
  }),
);

providerRouter.patch(
  "/me/bookings/:bookingId/status",
  requireActiveProvider,
  requireCsrf,
  validate(providerJobStatusSchema),
  asyncRoute(async (request, response) => {
    const booking = await updateProviderJobStatus(
      request.user._id,
      request.params.bookingId,
      request.validated.body.status,
      request.validated.body.notes,
    );
    response.json(successResponse({ booking }, "Job status updated"));
  }),
);

providerRouter.post(
  "/me/bookings/:bookingId/photos",
  requireActiveProvider,
  requireCsrf,
  validate(workPhotoQuerySchema, "query"),
  receiveProviderWorkPhoto,
  asyncRoute(async (request, response) => {
    const photo = await recordProviderWorkPhoto(
      request.user._id,
      request.params.bookingId,
      request.validated.query.kind,
      request.file,
    );
    response.status(201).json(successResponse({ photo }, "Work photo uploaded"));
  }),
);

providerRouter.get(
  "/me/bookings/:bookingId/photos/:kind",
  requireActiveProvider,
  asyncRoute(async (request, response) => {
    const urls = await getProviderWorkPhotoUrls(
      request.params.bookingId,
      request.user._id,
      request.params.kind,
    );
    response.json(successResponse({ urls }));
  }),
);

providerRouter.post(
  "/me/bookings/:bookingId/extensions",
  requireActiveProvider,
  requireCsrf,
  validate(extensionRequestSchema),
  asyncRoute(async (request, response) => {
    const extension = await requestBookingExtension(
      request.user._id,
      request.params.bookingId,
      request.validated.body,
    );
    response.status(201).json(successResponse({ extension }, "Extension request sent for customer approval"));
  }),
);

providerRouter.get(
  "/me/earnings",
  requireActiveProvider,
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getProviderEarnings(request.user._id)));
  }),
);

providerRouter.post(
  "/me/bookings/:bookingId/cancellation",
  requireActiveProvider,
  requireCsrf,
  validate(cancellationRequestSchema),
  asyncRoute(async (request, response) => {
    const cancellation = await requestBookingCancellation(
      request.user._id,
      request.params.bookingId,
      request.validated.body.reason,
      "provider",
    );
    response.status(201).json(successResponse({ cancellation }, "Cancellation request submitted"));
  }),
);

export default providerRouter;

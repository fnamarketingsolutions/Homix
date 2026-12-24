import { Router } from "express";
import { successResponse } from "@homix/shared";
import { authenticate, requireAdminPermission, requireRoles } from "../auth/auth.middleware.js";
import { requireCsrf } from "../middleware/csrf.js";
import { validate } from "../middleware/validate.js";
import {
  adminBookingStatusSchema,
  adminBookingsQuerySchema,
  availabilityQuerySchema,
  bookingListQuerySchema,
  bookingPolicySchema,
  bookingProviderAssignmentSchema,
  bookingSupportSchema,
  cancellationRequestSchema,
  cancellationReviewSchema,
  createBookingSchema,
  rescheduleRequestSchema,
  rescheduleAvailabilityQuerySchema,
} from "./booking.validators.js";
import {
  customerCompletionDecisionSchema,
  extensionDecisionSchema,
  workPhotoQuerySchema,
} from "../providers/provider.validators.js";
import {
  adminCancelBooking,
  approveBookingCompletion,
  assignBookingProvider,
  createBooking,
  createBookingSupportRequest,
  getBookingAvailability,
  getAdminBookingDetail,
  getBookingEstimate,
  getBookingPolicy,
  getBookingRescheduleAvailability,
  getCustomerBooking,
  listAdminBookingRequests,
  listAdminBookings,
  listAdminSupportRequests,
  listCustomerBookings,
  requestBookingCancellation,
  respondToBookingExtension,
  requestBookingReschedule,
  getProviderWorkPhotoUrls,
  reviewBookingRequest,
  transitionAdminBooking,
  updateBookingPolicy,
} from "./booking.service.js";

const customerRouter = Router();
const adminRouter = Router();

function asyncRoute(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

customerRouter.use(authenticate, requireRoles("customer"));

customerRouter.get(
  "/estimates/:estimateId",
  asyncRoute(async (request, response) => {
    response.json(
      successResponse(await getBookingEstimate(request.user._id, request.params.estimateId)),
    );
  }),
);

customerRouter.get(
  "/availability",
  validate(availabilityQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    const { estimateId, date } = request.validated.query;
    response.json(
      successResponse(await getBookingAvailability(request.user._id, estimateId, date)),
    );
  }),
);

customerRouter.get(
  "/:bookingId/availability",
  validate(rescheduleAvailabilityQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    response.json(
      successResponse(
        await getBookingRescheduleAvailability(
          request.user._id,
          request.params.bookingId,
          request.validated.query.date,
        ),
      ),
    );
  }),
);

customerRouter.post(
  "/",
  requireCsrf,
  validate(createBookingSchema),
  asyncRoute(async (request, response) => {
    const result = await createBooking(
      request.user._id,
      request.validated.body,
      request.get("Idempotency-Key"),
    );
    response.status(201).json(successResponse(result, "Booking created"));
  }),
);

customerRouter.patch(
  "/:bookingId/extensions/:extensionId",
  requireCsrf,
  validate(extensionDecisionSchema),
  asyncRoute(async (request, response) => {
    const extension = await respondToBookingExtension(
      request.user._id,
      request.params.bookingId,
      request.params.extensionId,
      request.validated.body.decision,
      request.validated.body.note,
    );
    response.json(successResponse({ extension }, "Additional work request reviewed"));
  }),
);

customerRouter.post(
  "/:bookingId/completion",
  requireCsrf,
  validate(customerCompletionDecisionSchema),
  asyncRoute(async (request, response) => {
    const booking = await approveBookingCompletion(
      request.user._id,
      request.params.bookingId,
      request.validated.body.decision,
      request.validated.body.note,
    );
    response.json(successResponse({ booking }, "Job completion reviewed"));
  }),
);

customerRouter.get(
  "/:bookingId/photos/:kind",
  asyncRoute(async (request, response) => {
    const parsed = workPhotoQuerySchema.safeParse({ kind: request.params.kind });
    if (!parsed.success) throw parsed.error;
    const urls = await getProviderWorkPhotoUrls(
      request.params.bookingId,
      undefined,
      parsed.data.kind,
      request.user._id,
    );
    response.json(successResponse({ urls }));
  }),
);

customerRouter.get(
  "/",
  validate(bookingListQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await listCustomerBookings(request.user._id, request.validated.query)));
  }),
);

customerRouter.get(
  "/:bookingId",
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getCustomerBooking(request.user._id, request.params.bookingId)));
  }),
);

customerRouter.post(
  "/:bookingId/cancellation",
  requireCsrf,
  validate(cancellationRequestSchema),
  asyncRoute(async (request, response) => {
    const cancellation = await requestBookingCancellation(
      request.user._id,
      request.params.bookingId,
      request.validated.body.reason,
    );
    response.status(201).json(successResponse({ cancellation }, "Cancellation request submitted"));
  }),
);

customerRouter.post(
  "/:bookingId/reschedule",
  requireCsrf,
  validate(rescheduleRequestSchema),
  asyncRoute(async (request, response) => {
    const reschedule = await requestBookingReschedule(
      request.user._id,
      request.params.bookingId,
      request.validated.body.reason,
      request.validated.body.startAt,
    );
    response.status(201).json(successResponse({ reschedule }, "Reschedule request submitted"));
  }),
);

customerRouter.post(
  "/:bookingId/support",
  requireCsrf,
  validate(bookingSupportSchema),
  asyncRoute(async (request, response) => {
    const supportRequest = await createBookingSupportRequest(
      request.user._id,
      request.params.bookingId,
      request.validated.body,
    );
    response.status(201).json(successResponse({ supportRequest }, "Support request submitted"));
  }),
);

adminRouter.use(authenticate, requireRoles("admin", "super_admin"));

adminRouter.get(
  "/policy",
  requireAdminPermission("bookings:read"),
  asyncRoute(async (_request, response) => {
    response.json(successResponse({ policy: await getBookingPolicy() }));
  }),
);

adminRouter.put(
  "/policy",
  requireAdminPermission("bookings:manage"),
  requireCsrf,
  validate(bookingPolicySchema),
  asyncRoute(async (request, response) => {
    response.json(
      successResponse(
        { policy: await updateBookingPolicy(request.user, request.validated.body) },
        "Booking policy updated",
      ),
    );
  }),
);

adminRouter.get(
  "/",
  requireAdminPermission("bookings:read"),
  validate(adminBookingsQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await listAdminBookings(request.validated.query)));
  }),
);

adminRouter.get(
  "/requests",
  requireAdminPermission("support:read"),
  asyncRoute(async (_request, response) => {
    response.json(
      successResponse({
        cancellations: await listAdminBookingRequests(),
        support: await listAdminSupportRequests(),
      }),
    );
  }),
);

adminRouter.get(
  "/:bookingId",
  requireAdminPermission("bookings:read"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getAdminBookingDetail(request.params.bookingId)));
  }),
);

adminRouter.patch(
  "/requests/:requestId",
  requireAdminPermission("bookings:manage"),
  requireCsrf,
  validate(cancellationReviewSchema),
  asyncRoute(async (request, response) => {
    const result = await reviewBookingRequest(
      request.user,
      request.params.requestId,
      request.validated.body.decision,
      request.validated.body.note,
    );
    response.json(successResponse({ request: result }, "Booking request reviewed"));
  }),
);

adminRouter.patch(
  "/:bookingId/status",
  requireAdminPermission("bookings:manage"),
  requireCsrf,
  validate(adminBookingStatusSchema),
  asyncRoute(async (request, response) => {
    const booking = await transitionAdminBooking(
      request.user,
      request.params.bookingId,
      request.validated.body.status,
      request.validated.body.reason,
    );
    response.json(successResponse({ booking }, "Booking status updated"));
  }),
);

adminRouter.post(
  "/:bookingId/assign",
  requireAdminPermission("bookings:manage"),
  requireCsrf,
  validate(bookingProviderAssignmentSchema),
  asyncRoute(async (request, response) => {
    const { providerId } = request.validated.body;
    const booking = await assignBookingProvider(request.user, request.params.bookingId, providerId);
    response.json(successResponse({ booking }, "Provider assigned"));
  }),
);

adminRouter.post(
  "/:bookingId/cancellation",
  requireAdminPermission("bookings:manage"),
  requireCsrf,
  validate(cancellationRequestSchema),
  asyncRoute(async (request, response) => {
    const cancellation = await adminCancelBooking(
      request.user,
      request.params.bookingId,
      request.validated.body.reason,
    );
    response.status(201).json(successResponse({ cancellation }, "Booking cancelled"));
  }),
);

export { adminRouter as adminBookingRouter, customerRouter as bookingRouter };

import { Router } from "express";
import { successResponse } from "@homix/shared";
import { authenticate, requireAdminPermission, requireRoles } from "../auth/auth.middleware.js";
import { requireCsrf } from "../middleware/csrf.js";
import { validate } from "../middleware/validate.js";
import {
  bookingIdSchema,
  createReviewSchema,
  moderateReviewSchema,
  reportIdSchema,
  reportReviewSchema,
  reviewIdSchema,
  reviewListQuerySchema,
  reviewReportDecisionSchema,
  serviceIdSchema,
} from "./review.validators.js";
import {
  createBookingReview,
  getBookingReview,
  listAdminReviews,
  listReviewReports,
  listServiceReviews,
  moderateBookingReview,
  reportReview,
  resolveReviewReport,
} from "./review.service.js";

const router = Router();

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
}

router.get(
  "/services/:serviceId",
  validate(serviceIdSchema, "params"),
  validate(reviewListQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    const { page, limit } = request.validated.query;
    response.json(successResponse(await listServiceReviews(request.validated.params.serviceId, page, limit)));
  }),
);

router.use(authenticate, requireRoles("customer", "provider"));
router.get(
  "/bookings/:bookingId",
  requireRoles("customer"),
  validate(bookingIdSchema, "params"),
  asyncRoute(async (request, response) => {
    response.json(successResponse({ review: await getBookingReview(request.user._id, request.validated.params.bookingId) }));
  }),
);
router.post(
  "/bookings/:bookingId",
  requireRoles("customer"),
  requireCsrf,
  validate(bookingIdSchema, "params"),
  validate(createReviewSchema),
  asyncRoute(async (request, response) => {
    const review = await createBookingReview(request.user._id, request.validated.params.bookingId, request.validated.body);
    response.status(201).json(successResponse({ review }, "Review submitted for moderation"));
  }),
);
router.post(
  "/:reviewId/reports",
  requireCsrf,
  validate(reviewIdSchema, "params"),
  validate(reportReviewSchema),
  asyncRoute(async (request, response) => {
    const report = await reportReview(request.user._id, request.validated.params.reviewId, request.validated.body.reason);
    response.status(201).json(successResponse({ report }, "Review reported"));
  }),
);

export const reviewRouter = router;

const adminRouter = Router();
adminRouter.use(authenticate, requireRoles("admin", "super_admin"));
adminRouter.get(
  "/",
  requireAdminPermission("reviews:read"),
  validate(reviewListQuerySchema, "query"),
  asyncRoute(async (request, response) => {
    response.json(successResponse(await listAdminReviews(request.validated.query)));
  }),
);
adminRouter.patch(
  "/:reviewId",
  requireAdminPermission("reviews:manage"),
  requireCsrf,
  validate(reviewIdSchema, "params"),
  validate(moderateReviewSchema),
  asyncRoute(async (request, response) => {
    const review = await moderateBookingReview(
      request.validated.params.reviewId,
      request.validated.body,
      request.user,
      request,
    );
    response.json(successResponse({ review }, "Review moderated"));
  }),
);
adminRouter.get(
  "/reports",
  requireAdminPermission("reviews:read"),
  validate(reviewListQuerySchema.pick({ page: true, limit: true }), "query"),
  asyncRoute(async (request, response) => {
    const { page, limit } = request.validated.query;
    response.json(successResponse(await listReviewReports(page, limit)));
  }),
);
adminRouter.patch(
  "/reports/:reportId",
  requireAdminPermission("reviews:manage"),
  requireCsrf,
  validate(reportIdSchema, "params"),
  validate(reviewReportDecisionSchema),
  asyncRoute(async (request, response) => {
    const report = await resolveReviewReport(
      request.validated.params.reportId,
      request.validated.body.status,
      request.user,
      request,
    );
    response.json(successResponse({ report }, "Review report resolved"));
  }),
);

export const adminReviewRouter = adminRouter;

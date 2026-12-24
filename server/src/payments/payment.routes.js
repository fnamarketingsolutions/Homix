import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { successResponse } from "@homix/shared";
import { authenticate, requireAdminPermission, requireRoles } from "../auth/auth.middleware.js";
import { config } from "../config/env.js";
import { requireCsrf } from "../middleware/csrf.js";
import { validate } from "../middleware/validate.js";
import { refundSchema } from "./payment.validators.js";
import {
  adminListPaymentRecords,
  createBookingCheckout,
  createProviderOnboardingLink,
  getBookingPaymentStatus,
  getProviderPaymentStatus,
  requestBookingRefund,
} from "./payments.service.js";
import { getStripeClient } from "./stripe-client.js";
import { processStripeWebhookEvent } from "./stripe-webhook.service.js";
import { scheduleStripeWebhookRecovery } from "./webhook-recovery.js";
import { retryFailedProviderPayout } from "./payout.service.js";
import { HttpError } from "../utils/http-error.js";

const paymentRouter = Router();
const customerRouter = Router();
const providerRouter = Router();
const adminRouter = Router();
const checkoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.NODE_ENV === "test" ? 1000 : 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

function asyncRoute(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

customerRouter.use(authenticate, requireRoles("customer"));
customerRouter.post(
  "/bookings/:bookingId/checkout",
  checkoutLimiter,
  requireCsrf,
  asyncRoute(async (request, response) => {
    const checkout = await createBookingCheckout(
      request.user._id,
      request.params.bookingId,
      request.get("Idempotency-Key"),
    );
    response.json(successResponse(checkout, "Secure checkout session created"));
  }),
);
customerRouter.get(
  "/bookings/:bookingId",
  asyncRoute(async (request, response) => {
    response.json(successResponse(await getBookingPaymentStatus(request.user._id, request.params.bookingId)));
  }),
);

providerRouter.use(authenticate, requireRoles("provider"));
providerRouter.post(
  "/connect/onboarding-link",
  requireCsrf,
  asyncRoute(async (request, response) => {
    response.json(successResponse(
      await createProviderOnboardingLink(request.user._id),
      "Stripe onboarding link created",
    ));
  }),
);
providerRouter.get(
  "/connect/status",
  asyncRoute(async (request, response) => {
    response.json(successResponse({ status: await getProviderPaymentStatus(request.user._id) }));
  }),
);

adminRouter.use(authenticate, requireRoles("admin", "super_admin"));
adminRouter.get(
  "/records",
  requireAdminPermission("finance:read"),
  asyncRoute(async (_request, response) => {
    response.json(successResponse(await adminListPaymentRecords()));
  }),
);
adminRouter.post(
  "/payouts/:payoutId/retry",
  requireAdminPermission("finance:manage"),
  requireCsrf,
  asyncRoute(async (request, response) => {
    const payout = await retryFailedProviderPayout(request.params.payoutId, request.user, request);
    response.status(202).json(successResponse({ payout }, "Payout retry queued"));
  }),
);
adminRouter.post(
  "/bookings/:bookingId/refunds",
  requireAdminPermission("finance:manage"),
  requireCsrf,
  checkoutLimiter,
  validate(refundSchema),
  asyncRoute(async (request, response) => {
    const refund = await requestBookingRefund(
      request.user,
      request.params.bookingId,
      request.validated.body,
      request.get("Idempotency-Key"),
      request,
    );
    response.status(202).json(successResponse({ refund }, "Refund request submitted to Stripe"));
  }),
);

paymentRouter.use("/customer", customerRouter);
paymentRouter.use("/provider", providerRouter);
paymentRouter.use("/admin", adminRouter);

export async function stripeWebhookHandler(request, response, next) {
  const signature = request.get("stripe-signature");
  if (!Buffer.isBuffer(request.body) || !signature || !config.STRIPE_WEBHOOK_SECRET) {
    next(new HttpError(400, "A valid Stripe webhook signature is required"));
    return;
  }

  let event;
  try {
    event = getStripeClient().webhooks.constructEvent(
      request.body,
      signature,
      config.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    next(new HttpError(400, "Invalid Stripe webhook signature"));
    return;
  }

  try {
    const result = await processStripeWebhookEvent(event);
    response.status(200).json({ received: true, duplicate: result.duplicate });
  } catch (error) {
    console.error(`Stripe webhook processing failed (${event.id}, ${event.type}):`, error);
    try {
      await scheduleStripeWebhookRecovery(event.id);
    } catch (recoveryError) {
      console.error(`Could not schedule Stripe webhook recovery (${event.id}):`, recoveryError);
    }
    response.status(500).json({ received: false });
  }
}

export default paymentRouter;

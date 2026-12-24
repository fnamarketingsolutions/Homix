import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import morgan from "morgan";
import { API_PREFIX } from "@homix/shared";
import { allowedOrigins, config } from "./config/env.js";
import adminRouter from "./admin/admin.routes.js";
import authRouter from "./auth/auth.routes.js";
import { adminRouter as adminCatalogRouter, catalogRouter, privateUploadRouter } from "./catalog/catalog.routes.js";
import customerRouter from "./customers/customer.routes.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import providerRouter from "./providers/provider.routes.js";
import healthRouter from "./routes/health.js";
import { adminBookingRouter, bookingRouter } from "./bookings/booking.routes.js";
import notificationRouter from "./notifications/notification.routes.js";
import { adminSupportRouter, supportRouter } from "./support/support.routes.js";
import { adminDisputeRouter, disputeRouter } from "./disputes/dispute.routes.js";
import { adminContentRouter, contentRouter } from "./cms/content.routes.js";
import paymentRouter, { stripeWebhookHandler } from "./payments/payment.routes.js";
import { adminReviewRouter, reviewRouter } from "./reviews/review.routes.js";
import locationRouter from "./location/location.routes.js";

const generalRateLimit =
  config.NODE_ENV === "development"
    ? Math.max(config.RATE_LIMIT_MAX, 1000)
    : config.RATE_LIMIT_MAX;

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  if (config.NODE_ENV === "production") {
    app.set("trust proxy", 1);
  }
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error("Origin is not allowed by CORS"));
      },
      credentials: true,
    }),
  );
  app.use(morgan(config.NODE_ENV === "production" ? "combined" : "dev"));
  app.post(
    `${API_PREFIX}/webhooks/stripe`,
    express.raw({ type: "application/json", limit: "1mb" }),
    stripeWebhookHandler,
  );
  app.use(express.json({ limit: config.JSON_BODY_LIMIT }));
  app.use(express.urlencoded({ extended: true, limit: config.JSON_BODY_LIMIT }));
  app.use(cookieParser());
  app.use(
    rateLimit({
      windowMs: config.RATE_LIMIT_WINDOW_MS,
      limit: generalRateLimit,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
  );

  app.use(`${API_PREFIX}/auth`, authRouter);
  app.use(`${API_PREFIX}/customers`, customerRouter);
  app.use(`${API_PREFIX}/providers`, providerRouter);
  app.use(`${API_PREFIX}/admin`, adminRouter);
  app.use(`${API_PREFIX}/admin/catalog`, adminCatalogRouter);
  app.use(`${API_PREFIX}/admin/bookings`, adminBookingRouter);
  app.use(`${API_PREFIX}/catalog`, catalogRouter);
  app.use(`${API_PREFIX}/bookings`, bookingRouter);
  app.use(`${API_PREFIX}/notifications`, notificationRouter);
  app.use(`${API_PREFIX}/payments`, paymentRouter);
  app.use(`${API_PREFIX}/reviews`, reviewRouter);
  app.use(`${API_PREFIX}/admin/reviews`, adminReviewRouter);
  app.use(`${API_PREFIX}/location`, locationRouter);
  app.use(`${API_PREFIX}/support`, supportRouter);
  app.use(`${API_PREFIX}/admin/support`, adminSupportRouter);
  app.use(`${API_PREFIX}/disputes`, disputeRouter);
  app.use(`${API_PREFIX}/admin/disputes`, adminDisputeRouter);
  app.use(`${API_PREFIX}/content`, contentRouter);
  app.use(`${API_PREFIX}/admin/cms`, adminContentRouter);
  app.use(`${API_PREFIX}/uploads`, privateUploadRouter);
  app.use(healthRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

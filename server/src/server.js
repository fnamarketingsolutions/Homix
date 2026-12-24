import { createServer } from "node:http";
import { createApp } from "./app.js";
import { connectToDatabase } from "./config/database.js";
import { config } from "./config/env.js";
import { attachRealtime } from "./realtime.js";
import { closeJobOfferQueue, startJobOfferWorker } from "./matching/job-offer-queue.js";
import { closeNotificationQueue, startNotificationWorker } from "./notifications/notification-queue.js";
import { closePayoutQueue, startPayoutWorker } from "./payments/payout-queue.js";
import { closeWebhookRecoveryQueue, startWebhookRecoveryWorker } from "./payments/webhook-recovery.js";

async function startServer() {
  await connectToDatabase();
  if (!config.REDIS_URL) {
    console.warn(
      "REDIS_URL is not configured; provider offer expiry, payout workers and webhook recovery will use limited fallback behavior.",
    );
  }
  const offerWorker = startJobOfferWorker();
  const notificationWorker = startNotificationWorker();
  const payoutWorker = startPayoutWorker();
  const webhookRecoveryWorker = startWebhookRecoveryWorker();
  await Promise.all([
    offerWorker?.waitUntilReady(),
    notificationWorker?.waitUntilReady(),
    payoutWorker?.waitUntilReady(),
    webhookRecoveryWorker?.waitUntilReady(),
  ]);

  const httpServer = createServer(createApp());
  attachRealtime(httpServer);

  httpServer.listen(config.PORT, () => {
    console.info(`Homix API listening on http://localhost:${config.PORT}`);
  });

  const shutdown = (signal) => {
    console.info(`${signal} received; closing server.`);
    httpServer.close((error) => {
      void Promise.all([
        closeJobOfferQueue(),
        closeNotificationQueue(),
        closePayoutQueue(),
        closeWebhookRecoveryQueue(),
      ]).finally(() => {
        if (error) {
          console.error("Failed to close HTTP server cleanly:", error);
          process.exitCode = 1;
        }
        process.exit();
      });
    });
  };

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

startServer().catch((error) => {
  console.error("Server startup failed:", error);
  process.exitCode = 1;
});

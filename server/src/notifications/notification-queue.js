import { Queue, Worker } from "bullmq";
import { config } from "../config/env.js";
import { redisConnection } from "../jobs/redis-connection.js";

const queueName = "homix-notifications";
let queue;
let worker;

function getQueue() {
  const connection = redisConnection();
  if (!connection) return null;
  queue ??= new Queue(queueName, { connection });
  return queue;
}

export async function queueNotificationDelivery(notificationId) {
  const currentQueue = getQueue();
  if (!currentQueue) {
    if (config.NODE_ENV === "production") {
      throw new Error("Redis is required to deliver production notifications");
    }
    const { deliverNotification } = await import("./notification-delivery.js");
    await deliverNotification(notificationId);
    return false;
  }
  await currentQueue.add(
    "deliver",
    { notificationId: notificationId.toString() },
    {
      jobId: `notification-${notificationId}`,
      attempts: 8,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: true,
    },
  );
  return true;
}

export function startNotificationWorker() {
  const connection = redisConnection();
  if (!connection) return null;
  if (!worker) {
    worker = new Worker(
      queueName,
      async (job) => {
        const { deliverNotification } = await import("./notification-delivery.js");
        await deliverNotification(job.data.notificationId);
      },
      { connection },
    );
    worker.on("failed", (job, error) => {
      console.error(`Notification delivery failed (${job?.id ?? "unknown"}):`, error);
    });
  }
  return worker;
}

export async function closeNotificationQueue() {
  await Promise.all([worker?.close(), queue?.close()]);
  worker = undefined;
  queue = undefined;
}

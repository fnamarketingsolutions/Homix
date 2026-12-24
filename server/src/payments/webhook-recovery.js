import { Queue, Worker } from "bullmq";
import { redisConnection } from "../jobs/redis-connection.js";
import { getStripeClient } from "./stripe-client.js";
import { processStripeWebhookEvent } from "./stripe-webhook.service.js";

const queueName = "homix-stripe-webhook-recovery";
let queue;
let worker;

function getQueue() {
  const connection = redisConnection();
  if (!connection) return null;
  queue ??= new Queue(queueName, { connection });
  return queue;
}

export async function scheduleStripeWebhookRecovery(eventId) {
  const currentQueue = getQueue();
  if (!currentQueue) return false;
  await currentQueue.add(
    "retry",
    { eventId },
    {
      jobId: `stripe-event-${eventId}`,
      attempts: 8,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: true,
      removeOnFail: true,
    },
  );
  return true;
}

export function startWebhookRecoveryWorker() {
  const connection = redisConnection();
  if (!connection) return null;
  if (!worker) {
    worker = new Worker(
      queueName,
      async (job) => {
        const event = await getStripeClient().events.retrieve(job.data.eventId);
        await processStripeWebhookEvent(event);
      },
      { connection },
    );
    worker.on("failed", (job, error) => {
      console.error(`Stripe webhook recovery failed (${job?.data?.eventId ?? "unknown"}):`, error);
    });
  }
  return worker;
}

export async function closeWebhookRecoveryQueue() {
  await Promise.all([worker?.close(), queue?.close()]);
  worker = undefined;
  queue = undefined;
}

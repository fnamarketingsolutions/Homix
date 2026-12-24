import { Queue, Worker } from "bullmq";
import { config } from "../config/env.js";
import { redisConnection } from "../jobs/redis-connection.js";

const queueName = "homix-job-offers";
let queue;
let worker;

function getQueue() {
  if (!config.REDIS_URL) return null;
  queue ??= new Queue(queueName, { connection: redisConnection() });
  return queue;
}

export async function scheduleJobOfferExpiry(offer) {
  const currentQueue = getQueue();
  if (!currentQueue) return false;
  const delay = Math.max(0, offer.expiresAt.getTime() - Date.now());
  await currentQueue.add(
    "expire",
    { offerId: offer._id.toString() },
    {
      jobId: `offer-${offer._id}`,
      delay,
      attempts: 5,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: true,
    },
  );
  return true;
}

export function startJobOfferWorker() {
  if (!config.REDIS_URL) return null;
  if (!worker) {
    worker = new Worker(
      queueName,
      async (job) => {
        const { expireJobOffer } = await import("./matching.service.js");
        await expireJobOffer(job.data.offerId);
      },
      { connection: redisConnection() },
    );
    worker.on("failed", (job, error) => {
      console.error(`Job offer expiry failed (${job?.id ?? "unknown"}):`, error);
    });
  }
  return worker;
}

export async function closeJobOfferQueue() {
  await Promise.all([worker?.close(), queue?.close()]);
  worker = undefined;
  queue = undefined;
}

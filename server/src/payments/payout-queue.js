import { Queue, Worker } from "bullmq";
import { redisConnection } from "../jobs/redis-connection.js";

const queueName = "homix-provider-payouts";
let queue;
let worker;

function getQueue() {
  const connection = redisConnection();
  if (!connection) return null;
  queue ??= new Queue(queueName, { connection });
  return queue;
}

export async function schedulePayoutRelease(payout, delayOverride) {
  const currentQueue = getQueue();
  if (!currentQueue) return false;
  const delay = delayOverride ?? Math.max(0, (payout.availableAt?.getTime() ?? Date.now()) - Date.now());
  await currentQueue.add(
    "release",
    { payoutId: payout._id.toString() },
    {
      jobId: `payout-${payout._id}-${Date.now()}`,
      delay,
      attempts: 5,
      backoff: { type: "exponential", delay: 60_000 },
      removeOnComplete: true,
      removeOnFail: true,
    },
  );
  return true;
}

export function startPayoutWorker() {
  const connection = redisConnection();
  if (!connection) return null;
  if (!worker) {
    worker = new Worker(
      queueName,
      async (job) => {
        const { processProviderPayout } = await import("./payout.service.js");
        await processProviderPayout(job.data.payoutId);
      },
      { connection },
    );
    worker.on("failed", (job, error) => {
      if (!job) return;
      console.error(`Provider payout release failed (${job.id}):`, error);
      if (job.attemptsMade >= (job.opts.attempts ?? 1)) {
        void import("./payout.service.js")
          .then(({ retryProviderPayout }) => retryProviderPayout(job.data.payoutId))
          .catch((retryError) => console.error("Could not reschedule provider payout:", retryError));
      }
    });
  }
  return worker;
}

export async function closePayoutQueue() {
  await Promise.all([worker?.close(), queue?.close()]);
  worker = undefined;
  queue = undefined;
}

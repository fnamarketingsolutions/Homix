import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);

export const createReviewSchema = z.object({
  providerRating: z.number().int().min(1).max(5),
  serviceRating: z.number().int().min(1).max(5),
  feedback: z.string().trim().max(3000).default(""),
}).strict();

export const reportReviewSchema = z.object({
  reason: z.string().trim().min(5).max(1000),
}).strict();

export const reviewListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["pending", "published", "rejected", "hidden"]).optional(),
  reportedOnly: z.enum(["true", "false"]).default("false"),
}).strict();

export const moderateReviewSchema = z.object({
  status: z.enum(["published", "rejected", "hidden"]),
  note: z.string().trim().max(1000).default(""),
}).strict();

export const reviewReportDecisionSchema = z.object({
  status: z.enum(["resolved", "dismissed"]),
}).strict();

export const reviewIdSchema = z.object({ reviewId: objectId }).strict();
export const reportIdSchema = z.object({ reportId: objectId }).strict();
export const bookingIdSchema = z.object({ bookingId: objectId }).strict();
export const serviceIdSchema = z.object({ serviceId: objectId }).strict();

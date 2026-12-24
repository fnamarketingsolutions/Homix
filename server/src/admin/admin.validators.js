import { z } from "zod";

export const analyticsQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
}).strict().superRefine(({ from, to }, context) => {
  if (from && to && from > to) {
    context.addIssue({ code: "custom", path: ["to"], message: "End date must be on or after start date" });
  }
});

export const adminUserIdSchema = z.object({
  userId: z.string().regex(/^[a-f\d]{24}$/i),
}).strict();

export const contentQuerySchema = z.object({
  kind: z.enum(["banner", "landing_page", "faq", "policy", "about", "contact", "promotion"]).optional(),
}).strict();
export const contentIdSchema = z.object({
  contentId: z.string().regex(/^[a-f\d]{24}$/i),
}).strict();

export const contentCreateSchema = z.object({
  kind: z.enum(["banner", "landing_page", "faq", "policy", "about", "contact", "promotion"]),
  slug: z.string().trim().min(1).max(120).regex(/^[a-z0-9-]+$/),
  title: z.string().trim().min(1).max(180),
  body: z.string().trim().max(20000).default(""),
  isPublished: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(10000).default(0),
  metadata: z.record(z.string(), z.unknown()).default({}),
}).strict();

export const contentUpdateSchema = z.object({
  kind: z.enum(["banner", "landing_page", "faq", "policy", "about", "contact", "promotion"]),
  slug: z.string().trim().min(1).max(120).regex(/^[a-z0-9-]+$/),
  title: z.string().trim().min(1).max(180),
  body: z.string().trim().max(20000),
  isPublished: z.boolean(),
  sortOrder: z.number().int().min(0).max(10000),
  metadata: z.record(z.string(), z.unknown()),
}).partial().strict()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one content field");

export const supportTicketQuerySchema = z.object({
  status: z.enum(["open", "in_progress", "waiting_on_customer", "waiting_on_provider", "resolved", "closed"]).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
}).strict();

export const supportTicketCreateSchema = z.object({
  subject: z.string().trim().min(3).max(160),
  message: z.string().trim().min(10).max(5000),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  bookingId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
}).strict();

export const supportMessageSchema = z.object({
  message: z.string().trim().min(1).max(5000),
}).strict();

export const supportTicketUpdateSchema = z.object({
  status: z.enum(["open", "in_progress", "waiting_on_customer", "waiting_on_provider", "resolved", "closed"]).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  assigneeId: z.string().regex(/^[a-f\d]{24}$/i).nullable().optional(),
  message: z.string().trim().min(1).max(5000).optional(),
  internal: z.boolean().default(false),
}).strict().refine((value) => Object.keys(value).length > 1, "Provide a ticket update");

export const disputeCreateSchema = z.object({
  complaint: z.string().trim().min(10).max(5000),
  evidence: z.array(z.string().trim().min(1).max(2000)).max(20).default([]),
}).strict();

export const disputeResponseSchema = z.object({
  response: z.string().trim().min(10).max(5000),
  evidence: z.array(z.string().trim().min(1).max(2000)).max(20).default([]),
}).strict();

export const disputeDecisionSchema = z.object({
  decision: z.enum(["uphold_customer", "uphold_provider", "partial_resolution", "no_action"]),
  note: z.string().trim().min(3).max(5000),
  adjustmentPence: z.number().int().min(0).max(10000000).default(0),
}).strict();

export const disputeListQuerySchema = z.object({
  status: z.enum(["open", "under_review", "resolved"]).optional(),
}).strict();

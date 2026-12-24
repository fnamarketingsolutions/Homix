import { z } from "zod";

export const providerDocumentMetadataSchema = z
  .object({
    kind: z.enum(["identity", "right_to_work", "insurance", "qualification", "other"]),
    qualificationName: z.string().trim().min(1).max(120).optional(),
    expiresAt: z.iso.datetime().optional(),
  })
  .strict();

export const providerBookingActionSchema = z
  .object({ reason: z.string().trim().max(1000).optional() })
  .strict();

export const providerJobCompletionSchema = z
  .object({
    notes: z.string().trim().max(1000).optional(),
    beforeWorkPhotos: z.array(z.string().startsWith("provider-work/")).max(10).optional(),
    afterWorkPhotos: z.array(z.string().startsWith("provider-work/")).max(10).optional(),
  })
  .strict();

export const providerJobStatusSchema = z
  .object({
    status: z.enum(["provider_on_the_way", "arrived", "in_progress", "awaiting_customer_approval"]),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const workPhotoQuerySchema = z
  .object({ kind: z.enum(["before", "after"]) })
  .strict();

export const extensionRequestSchema = z
  .object({
    requestedMinutes: z.number().int().min(15).max(720),
    amountPence: z.number().int().min(0).max(100000000),
    reason: z.string().trim().min(3).max(1000),
  })
  .strict();

export const extensionDecisionSchema = z
  .object({ decision: z.enum(["approved", "rejected"]), note: z.string().trim().max(1000).optional() })
  .strict();

export const customerCompletionDecisionSchema = z
  .object({
    decision: z.enum(["approve", "dispute"]),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

export const providerReviewSchema = z
  .object({
    decision: z.enum(["approve", "reject", "request_changes"]),
    identityVerificationStatus: z.enum(["pending", "approved", "rejected"]).optional(),
    rightToWorkStatus: z.enum(["not_required", "pending", "approved", "rejected"]).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

export const documentReviewSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

export const providerApplicationsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    status: z.enum(["pending", "active", "suspended", "rejected"]).optional(),
  })
  .strict();

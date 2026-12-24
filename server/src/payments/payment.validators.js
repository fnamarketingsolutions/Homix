import { z } from "zod";

export const refundSchema = z.object({
  amountPence: z.number().int().positive().optional(),
  reason: z.enum(["duplicate", "fraudulent", "requested_by_customer", "cancellation", "dispute", "other"]),
});

export const notificationPreferencesSchema = z.object({
  email: z.boolean().optional(),
  sms: z.boolean().optional(),
  realtime: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Select at least one preference to update");

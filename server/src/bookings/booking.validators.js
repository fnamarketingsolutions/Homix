import { z } from "zod";
import { addressSchema } from "../auth/auth.validators.js";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
const ukDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clockTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const bookingStatusSchema = z.enum([
  "draft",
  "pending_payment",
  "confirmed",
  "searching_provider",
  "provider_assigned",
  "provider_on_the_way",
  "arrived",
  "in_progress",
  "awaiting_customer_approval",
  "completed",
  "cancelled",
  "expired",
  "disputed",
]);

export const availabilityQuerySchema = z
  .object({
    estimateId: objectIdSchema,
    date: ukDateSchema,
  })
  .strict();

export const createBookingSchema = z
  .object({
    estimateId: objectIdSchema,
    startAt: z.iso.datetime(),
    address: addressSchema.omit({ isDefault: true }).extend({
      savedAddressId: objectIdSchema.optional(),
    }),
  })
  .strict();

export const bookingListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    group: z.enum(["upcoming", "past", "all"]).default("all"),
    status: bookingStatusSchema.optional(),
  })
  .strict();

export const rescheduleAvailabilityQuerySchema = z
  .object({ date: ukDateSchema })
  .strict();

export const cancellationRequestSchema = z
  .object({ reason: z.string().trim().min(3).max(1000) })
  .strict();

export const bookingSupportSchema = z
  .object({
    subject: z.string().trim().min(3).max(120),
    message: z.string().trim().min(10).max(3000),
  })
  .strict();

export const rescheduleRequestSchema = z
  .object({
    reason: z.string().trim().min(3).max(1000),
    startAt: z.iso.datetime(),
  })
  .strict();

const breakPeriodSchema = z
  .object({ startTime: clockTimeSchema, endTime: clockTimeSchema })
  .strict()
  .refine(({ startTime, endTime }) => startTime < endTime, {
    message: "Break end time must be after its start time",
    path: ["endTime"],
  });

const providerWindowSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6).optional(),
    startTime: clockTimeSchema,
    endTime: clockTimeSchema,
    breaks: z.array(breakPeriodSchema).max(12).default([]),
  })
  .strict()
  .refine(({ startTime, endTime }) => startTime < endTime, {
    message: "Window end time must be after its start time",
    path: ["endTime"],
  })
  .superRefine((window, context) => {
    const breaks = [...window.breaks].sort((a, b) => a.startTime.localeCompare(b.startTime));
    breaks.forEach((breakPeriod, index) => {
      if (breakPeriod.startTime < window.startTime || breakPeriod.endTime > window.endTime) {
        context.addIssue({ code: "custom", path: ["breaks", index], message: "Breaks must fit inside the availability window" });
      }
      if (index && breakPeriod.startTime < breaks[index - 1].endTime) {
        context.addIssue({ code: "custom", path: ["breaks", index], message: "Break periods must not overlap" });
      }
    });
  });

const dateOverrideSchema = z
  .object({
    date: ukDateSchema,
    unavailable: z.boolean().default(false),
    windows: z.array(providerWindowSchema).max(12).default([]),
  })
  .strict();

export const providerAvailabilitySchema = z
  .object({
    isOnline: z.boolean().optional(),
    weeklyWindows: z.array(providerWindowSchema.safeExtend({ dayOfWeek: z.number().int().min(0).max(6) })).max(42),
    dateOverrides: z.array(dateOverrideSchema).max(365).default([]),
  })
  .strict()
  .superRefine(({ weeklyWindows, dateOverrides }, context) => {
    const validateWindows = (windows, key) => {
      const byDay = new Map();
      for (const window of windows) {
        const day = window.dayOfWeek ?? "date";
        const group = byDay.get(day) ?? [];
        group.push(window);
        byDay.set(day, group);
      }
      for (const group of byDay.values()) {
        group.sort((left, right) => left.startTime.localeCompare(right.startTime));
        for (let index = 1; index < group.length; index += 1) {
          if (group[index].startTime < group[index - 1].endTime) {
            context.addIssue({ code: "custom", path: [key], message: "Availability windows must not overlap" });
            break;
          }
        }
      }
    };
    validateWindows(weeklyWindows, "weeklyWindows");
    const seenDates = new Set();
    dateOverrides.forEach((override, index) => {
      if (seenDates.has(override.date)) {
        context.addIssue({ code: "custom", path: ["dateOverrides", index, "date"], message: "Date overrides must be unique" });
      }
      seenDates.add(override.date);
      if (override.unavailable && override.windows.length) {
        context.addIssue({ code: "custom", path: ["dateOverrides", index, "windows"], message: "Unavailable dates cannot include working windows" });
      }
      validateWindows(override.windows, ["dateOverrides", index, "windows"]);
    });
  });

const cancellationRuleSchema = z
  .object({
    freeCancellationMinutesBeforeStart: z.number().int().min(0).max(525600).nullable(),
    lateRefundOutcome: z.enum(["manual_review", "full_refund", "partial_refund", "no_refund"]),
    lateRefundBps: z.number().int().min(0).max(10000).nullable(),
  })
  .strict()
  .superRefine((rule, context) => {
    if (rule.lateRefundOutcome === "partial_refund" && rule.lateRefundBps === null) {
      context.addIssue({
        code: "custom",
        path: ["lateRefundBps"],
        message: "A refund percentage is required for partial refunds",
      });
    }
  });

export const bookingPolicySchema = z
  .object({
    slotIntervalMinutes: z.number().int().min(15).max(120),
    bufferMinutes: z.number().int().min(0).max(240),
    minimumNoticeHours: z.number().int().min(0).max(720),
    bookingWindowDays: z.number().int().min(1).max(365),
    paymentRequirement: z.enum(["before_confirmation", "none"]),
    paymentHoldMinutes: z.number().int().min(5).max(120),
    cancellationRules: z
      .object({
        customer: cancellationRuleSchema,
        provider: cancellationRuleSchema,
        admin: cancellationRuleSchema,
      })
      .strict(),
  })
  .strict();

export const adminBookingStatusSchema = z
  .object({
    status: z.enum([
      "confirmed",
      "searching_provider",
      "provider_assigned",
      "provider_on_the_way",
      "arrived",
      "in_progress",
      "awaiting_customer_approval",
      "completed",
      "cancelled",
      "expired",
      "disputed",
    ]),
    reason: z.string().trim().max(1000).default(""),
  })
  .strict();

export const bookingProviderAssignmentSchema = z
  .object({ providerId: objectIdSchema })
  .strict();

export const cancellationReviewSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().max(1000).default(""),
  })
  .strict();

export const adminBookingsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    status: bookingStatusSchema.optional(),
    q: objectIdSchema.optional(),
  })
  .strict();

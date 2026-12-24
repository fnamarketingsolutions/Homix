import { z } from "zod";

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use a lowercase, URL-safe slug");
const ukPostcodeSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase().replace(/\s+/g, " "))
  .refine((value) => /^(GIR 0AA|[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})$/.test(value), {
    message: "Enter a valid UK postcode",
  });
const outwardPostcodeSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase().replace(/\s+/g, ""))
  .refine((value) => /^[A-Z]{1,2}\d[A-Z\d]?$/.test(value), {
    message: "Enter a UK postcode area or outward code",
  });

export const categoryCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    slug: slugSchema,
    description: z.string().trim().max(2000).optional(),
    imageUrl: z.url().max(2000).optional(),
    sortOrder: z.number().int().min(0).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
export const categoryUpdateSchema = categoryCreateSchema.partial().strict().refine(
  (value) => Object.keys(value).length > 0,
  "Provide at least one category field",
);

export const serviceCreateSchema = z
  .object({
    category: z.string().regex(/^[a-f\d]{24}$/i),
    name: z.string().trim().min(2).max(120),
    slug: slugSchema.max(140),
    description: z.string().trim().max(4000).optional(),
    imageUrl: z.url().max(2000).optional(),
    estimatedDurationMinutes: z.number().int().min(1).max(1440).optional(),
    requiredQualifications: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
    requiresInsurance: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
export const serviceUpdateSchema = serviceCreateSchema
  .omit({ category: true })
  .partial()
  .extend({ category: z.string().regex(/^[a-f\d]{24}$/i).optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one service field");

const questionShape = {
    key: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{0,79}$/),
    label: z.string().trim().min(1).max(200),
    description: z.string().trim().max(500).optional(),
    type: z.enum(["text", "number", "single_selection", "multiple_selection", "yes_no", "file_upload"]),
    required: z.boolean().default(false),
    options: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    minLength: z.number().int().min(0).max(2000).optional(),
    maxLength: z.number().int().min(1).max(2000).optional(),
    maxFiles: z.number().int().min(1).max(10).optional(),
    sortOrder: z.number().int().min(0).optional(),
    isActive: z.boolean().optional(),
};

function validateQuestion(question) {
  return question
  .refine(
    (question) =>
      !["single_selection", "multiple_selection"].includes(question.type) ||
      Boolean(question.options?.length),
    { message: "Selection questions require options", path: ["options"] },
  )
  .refine(
    (question) =>
      question.min === undefined ||
      question.max === undefined ||
      question.min <= question.max,
    { message: "Minimum must not exceed maximum", path: ["min"] },
  )
  .refine(
    (question) =>
      question.minLength === undefined ||
      question.maxLength === undefined ||
      question.minLength <= question.maxLength,
    { message: "Minimum length must not exceed maximum length", path: ["minLength"] },
  );
}

export const questionSchema = validateQuestion(z.object(questionShape).strict());
export const questionUpdateSchema = validateQuestion(
  z.object(
    Object.fromEntries(
      Object.entries(questionShape).map(([key, schema]) => [key, schema.optional()]),
    ),
  ).strict(),
).refine((value) => Object.keys(value).length > 0, "Provide at least one question field");

const addonShape = {
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).optional(),
    pricingType: z.enum(["fixed", "quantity"]).default("fixed"),
    unitAmount: z.number().int().min(0).max(100000000),
    maxQuantity: z.number().int().min(1).max(100).default(1),
    isActive: z.boolean().default(true),
    sortOrder: z.number().int().min(0).default(0),
};

function validateAddon(addon) {
  return addon
  .refine(
    (value) =>
      value.pricingType === undefined ||
      value.pricingType === "quantity" ||
      value.maxQuantity === undefined ||
      value.maxQuantity === 1,
    {
    message: "Fixed add-ons must have maxQuantity 1",
    path: ["maxQuantity"],
    },
  );
}

export const addonSchema = validateAddon(z.object(addonShape).strict());
export const addonUpdateSchema = validateAddon(
  z.object(
    Object.fromEntries(
      Object.entries(addonShape).map(([key, schema]) => [key, schema.optional()]),
    ),
  ).strict(),
).refine((value) => Object.keys(value).length > 0, "Provide at least one add-on field");

export const pricingRuleSchema = z
  .object({
    pricingModel: z.enum(["fixed", "hourly", "quote"]),
    baseAmount: z.number().int().min(0).max(100000000).default(0),
    hourlyRate: z.number().int().min(0).max(100000000).optional(),
    quantityQuestionKey: z.string().trim().toLowerCase().max(80).optional(),
    unitAmount: z.number().int().min(0).max(100000000).optional(),
    propertySizeQuestionKey: z.string().trim().toLowerCase().max(80).optional(),
    sizeBands: z
      .array(
        z.object({
          max: z.number().positive().optional(),
          amount: z.number().int().min(0).max(100000000),
          label: z.string().trim().max(80).optional(),
        }).strict(),
      )
      .max(100)
      .default([]),
    minimumCharge: z.number().int().min(0).max(100000000).default(0),
    quantityDiscounts: z
      .array(
        z.object({
          minQuantity: z.number().int().min(1).max(1000),
          discountBps: z.number().int().min(0).max(10000),
        }).strict(),
      )
      .max(50)
      .default([]),
    commissionBps: z.number().int().min(0).max(10000).default(0),
    taxBps: z.number().int().min(0).max(10000).default(0),
    fees: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(80),
          type: z.enum(["fixed", "percentage"]),
          amount: z.number().int().min(0).max(100000000),
          taxable: z.boolean().default(false),
        }).strict(),
      )
      .max(50)
      .default([]),
  })
  .strict()
  .refine(
    (rule) => rule.pricingModel !== "hourly" || rule.hourlyRate !== undefined,
    { message: "Hourly pricing requires an hourly rate", path: ["hourlyRate"] },
  )
  .refine(
    (rule) =>
      !rule.quantityQuestionKey ||
      rule.pricingModel === "quote" ||
      rule.unitAmount !== undefined ||
      rule.pricingModel === "hourly",
    { message: "Quantity pricing requires a unit amount or hourly model", path: ["unitAmount"] },
  )
  .refine(
    (rule) => !rule.propertySizeQuestionKey || rule.sizeBands.length > 0,
    { message: "Property-size pricing requires size bands", path: ["sizeBands"] },
  )
  .refine(
    (rule) => rule.sizeBands.every((band, index, bands) => index === 0 || (bands[index - 1].max ?? Infinity) < (band.max ?? Infinity)),
    { message: "Property-size bands must be sorted with increasing upper limits", path: ["sizeBands"] },
  )
  .refine(
    (rule) => rule.quantityDiscounts.every((discount, index, discounts) => index === 0 || discounts[index - 1].minQuantity < discount.minQuantity),
    { message: "Quantity discounts must be ordered by increasing quantity", path: ["quantityDiscounts"] },
  );

export const serviceAreaSchema = z
  .object({
    postcode: z.union([ukPostcodeSchema, outwardPostcodeSchema]),
    isActive: z.boolean().default(true),
  })
  .strict();
export const serviceAreaListSchema = z
  .object({ areas: z.array(serviceAreaSchema).max(1000) })
  .strict();

export const estimateSchema = z
  .object({
    answers: z.record(z.string(), z.unknown()).default({}),
    addons: z.record(z.string(), z.number().int().min(1).max(100)).default({}),
    postcode: ukPostcodeSchema,
  })
  .strict();

export const presignSchema = z
  .object({
    fileName: z.string().trim().min(1).max(180),
    contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    size: z.number().int().min(1).max(10 * 1024 * 1024),
  })
  .strict();

export const catalogListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    q: z.string().trim().max(100).optional(),
    includeInactive: z.enum(["true", "false"]).optional(),
  })
  .strict();

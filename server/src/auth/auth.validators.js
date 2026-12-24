import { z } from "zod";
import { SERVICE_CATEGORIES } from "@homix/shared";
import { ADMIN_ROLES } from "../admin/admin-permissions.js";

const emailSchema = z.email().max(254).transform((email) => email.toLowerCase());
const phoneSchema = z
  .string()
  .regex(/^\+[1-9]\d{7,14}$/, "Enter a valid phone number in international format");
const passwordSchema = z
  .string()
  .min(12)
  .max(128)
  .regex(/[a-z]/, "Password must include a lowercase letter")
  .regex(/[A-Z]/, "Password must include an uppercase letter")
  .regex(/\d/, "Password must include a number");
const fullNameSchema = z.string().trim().min(2).max(120);
const postcodeSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase().replace(/\s+/g, " "))
  .refine((value) => /^(GIR 0AA|[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})$/.test(value), {
    message: "Enter a valid UK postcode",
  });

export const customerRegistrationSchema = z
  .object({
    fullName: fullNameSchema,
    email: emailSchema,
    password: passwordSchema,
    phone: phoneSchema.optional(),
  })
  .strict();

export const providerRegistrationSchema = z
  .object({
    fullName: fullNameSchema,
    email: emailSchema,
    password: passwordSchema,
    phone: phoneSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1).max(128),
  })
  .strict();

export const emailSchemaBody = z.object({ email: emailSchema }).strict();
export const tokenSchema = z
  .object({ token: z.string().min(32).max(256) })
  .strict();
export const phoneCodeSchema = z
  .object({ code: z.string().regex(/^\d{6}$/) })
  .strict();
export const resetPasswordSchema = z
  .object({ token: z.string().min(32).max(256), password: passwordSchema })
  .strict();

export const customerProfileSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
    phone: phoneSchema.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one profile field");

export const addressSchema = z
  .object({
    label: z.string().trim().min(1).max(40).default("Home"),
    addressLine1: z.string().trim().min(1).max(120),
    addressLine2: z.string().trim().max(120).optional(),
    town: z.string().trim().min(1).max(80),
    postcode: postcodeSchema,
    isDefault: z.boolean().default(false),
  })
  .strict();

export const addressUpdateSchema = addressSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one address field");

export const providerProfileSchema = z
  .object({
    businessName: z.string().trim().min(2).max(120).optional(),
    profilePhotoUrl: z.url().max(2048).optional(),
    services: z.array(z.enum(SERVICE_CATEGORIES)).max(SERVICE_CATEGORIES.length).optional(),
    servicePostcodes: z.array(postcodeSchema).max(50).optional(),
    homePostcode: postcodeSchema.optional(),
    travelRadiusMiles: z.number().min(1).max(100).optional(),
    experienceYears: z.number().int().min(0).max(80).optional(),
    skills: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
    availabilityPreferences: z.object({
      preferredDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
      preferredStartTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional(),
      preferredEndTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional(),
    }).strict().optional(),
    qualifications: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(120),
          issuer: z.string().trim().max(120).optional(),
          expiresAt: z.iso.datetime().optional(),
        }).strict(),
      )
      .max(30)
      .optional(),
    insurance: z
      .object({
        provider: z.string().trim().max(120).optional(),
        policyNumber: z.string().trim().max(100).optional(),
        expiresAt: z.iso.datetime().optional(),
      })
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one profile field");

export const adminInviteSchema = z
  .object({
    fullName: fullNameSchema,
    email: emailSchema,
    adminRole: z.enum(ADMIN_ROLES).default("operations"),
  })
  .strict();
export const statusUpdateSchema = z
  .object({ status: z.enum(["pending", "active", "suspended", "rejected"]) })
  .strict();

export const userListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    role: z.enum(["customer", "provider", "admin", "super_admin"]).optional(),
    status: z.enum(["pending", "active", "suspended", "rejected"]).optional(),
    q: z.string().trim().max(100).optional(),
  })
  .strict();

export const auditListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

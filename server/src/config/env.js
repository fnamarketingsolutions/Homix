import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { z } from "zod";

dotenv.config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });

const optionalUrl = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().url().optional(),
);

const optionalString = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().optional(),
);

const optionalBoolean = z.preprocess(
  (value) => value === undefined ? false : value === "true" ? true : value === "false" ? false : value,
  z.boolean(),
);

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    MONGODB_URI: optionalString,
    JWT_ACCESS_SECRET: optionalString,
    JWT_REFRESH_SECRET: optionalString,
    CLIENT_URL: optionalUrl.default("http://localhost:5173"),
    PROVIDER_URL: optionalUrl.default("http://localhost:5174"),
    ADMIN_URL: optionalUrl.default("http://localhost:5175"),
    AWS_REGION: optionalString,
    AWS_S3_BUCKET: optionalString,
    AWS_S3_PUBLIC_BASE_URL: optionalUrl,
    AWS_ACCESS_KEY_ID: optionalString,
    AWS_SECRET_ACCESS_KEY: optionalString,
    STRIPE_SECRET_KEY: optionalString,
    STRIPE_WEBHOOK_SECRET: optionalString,
    UK_MARKETPLACE_PAYMENTS_APPROVED: optionalBoolean,
    CONNECT_PAYOUT_RELEASE_DELAY_HOURS: z.coerce.number().int().min(0).max(720).default(24),
    GOOGLE_MAPS_API_KEY: optionalString,
    TWILIO_ACCOUNT_SID: optionalString,
    TWILIO_AUTH_TOKEN: optionalString,
    TWILIO_FROM_NUMBER: optionalString,
    SUPER_ADMIN_EMAIL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().email().optional(),
    ),
    SUPER_ADMIN_PASSWORD: optionalString,
    SUPER_ADMIN_NAME: optionalString,
    AWS_SES_FROM_EMAIL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().email().optional(),
    ),
    REDIS_URL: optionalUrl,
    MATCHING_OFFER_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(1800),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(600),
    REFRESH_TOKEN_DAYS: z.coerce.number().int().positive().default(30),
    EMAIL_VERIFICATION_HOURS: z.coerce.number().int().positive().default(24),
    PASSWORD_RESET_HOURS: z.coerce.number().int().positive().default(1),
    JSON_BODY_LIMIT: z.string().default("1mb"),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== "production") return;

    for (const key of ["MONGODB_URI", "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "REDIS_URL"]) {
      if (!env[key]) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `Required in production`,
        });
      }

      if (Boolean(env.AWS_ACCESS_KEY_ID) !== Boolean(env.AWS_SECRET_ACCESS_KEY)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["AWS_SECRET_ACCESS_KEY"],
          message: "AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must be configured together",
        });
      }

      if (env.TWILIO_FROM_NUMBER && !/^\+[1-9]\d{7,14}$/.test(env.TWILIO_FROM_NUMBER)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["TWILIO_FROM_NUMBER"],
          message: "Must be an E.164 phone number",
        });
      }
    }

    for (const key of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"]) {
      if (env[key] && env[key].length < 32) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `Must be at least 32 characters in production`,
        });
      }
    }

    if (env.BCRYPT_ROUNDS < 10) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["BCRYPT_ROUNDS"],
        message: "Must be at least 10 in production",
      });
    }

    for (const key of [
      "AWS_REGION",
      "AWS_SES_FROM_EMAIL",
      "TWILIO_ACCOUNT_SID",
      "TWILIO_AUTH_TOKEN",
      "TWILIO_FROM_NUMBER",
    ]) {
      if (!env[key]) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: "Required in production for verification and account recovery",
        });
      }
    }

    if (
      env.JWT_ACCESS_SECRET &&
      env.JWT_REFRESH_SECRET &&
      env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_REFRESH_SECRET"],
        message: "Must differ from JWT_ACCESS_SECRET in production",
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map(({ path, message }) => `  - ${path.join(".")}: ${message}`)
    .join("\n");
  throw new Error(`Invalid environment configuration:\n${issues}`);
}

export const config = Object.freeze(parsed.data);
export const allowedOrigins = Object.freeze([
  new URL(config.CLIENT_URL).origin,
  new URL(config.PROVIDER_URL).origin,
  new URL(config.ADMIN_URL).origin,
]);

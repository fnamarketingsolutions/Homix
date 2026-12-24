import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { z } from "zod";
import { connectToDatabase } from "../config/database.js";
import { config } from "../config/env.js";
import { User } from "../models/user.model.js";

const bootstrapSchema = z.object({
  SUPER_ADMIN_EMAIL: z.email().max(254),
  SUPER_ADMIN_PASSWORD: z
    .string()
    .min(12)
    .max(128)
    .regex(/[a-z]/)
    .regex(/[A-Z]/)
    .regex(/\d/),
  SUPER_ADMIN_NAME: z.string().trim().min(2).max(120),
});

async function bootstrap() {
  if (!config.MONGODB_URI) {
    throw new Error("MONGODB_URI is required to bootstrap a super administrator");
  }
  const credentials = bootstrapSchema.parse(process.env);
  await connectToDatabase();

  const email = credentials.SUPER_ADMIN_EMAIL.toLowerCase();
  if (await User.exists({ email })) {
    throw new Error("An account with that email already exists");
  }

  await User.create({
    email,
    displayName: credentials.SUPER_ADMIN_NAME,
    passwordHash: await bcrypt.hash(
      credentials.SUPER_ADMIN_PASSWORD,
      config.BCRYPT_ROUNDS,
    ),
    role: "super_admin",
    status: "active",
    emailVerifiedAt: new Date(),
  });
  console.info(`Super administrator created for ${email}`);
}

bootstrap()
  .catch((error) => {
    console.error("Super administrator bootstrap failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });

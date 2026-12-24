import mongoose from "mongoose";
import { z } from "zod";
import { connectToDatabase } from "../config/database.js";
import { config } from "../config/env.js";
import { seedDemoData } from "./demo-seed-data.js";

const demoPasswordSchema = z
  .string()
  .min(12)
  .max(128)
  .regex(/[a-z]/)
  .regex(/[A-Z]/)
  .regex(/\d/);

function assertLocalDevelopmentTarget() {
  if (config.NODE_ENV !== "development") {
    throw new Error("Demo seeding is permitted only with NODE_ENV=development");
  }
  if (process.env.ALLOW_LOCAL_DEMO_SEED !== "YES") {
    throw new Error("Set ALLOW_LOCAL_DEMO_SEED=YES explicitly to confirm local demo seeding");
  }
  if (!config.MONGODB_URI) {
    throw new Error("MONGODB_URI is required");
  }

  const uri = new URL(config.MONGODB_URI);
  if (!["mongodb:", "mongodb+srv:"].includes(uri.protocol) ||
      !["localhost", "127.0.0.1", "::1", "[::1]"].includes(uri.hostname)) {
    throw new Error("Demo seeding is restricted to a loopback MongoDB host");
  }
}

async function main() {
  assertLocalDevelopmentTarget();
  const password = demoPasswordSchema.parse(process.env.SEED_DEMO_PASSWORD);
  const connected = await connectToDatabase();
  if (!connected) throw new Error("Could not connect to the local development database");

  const counts = await seedDemoData({ password });
  console.info("Local demo data seeded:", counts);
}

main()
  .catch((error) => {
    console.error("Local demo seed failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });

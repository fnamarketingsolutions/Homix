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

function assertStagingTarget() {
  if (process.env.ALLOW_STAGING_DEMO_SEED !== "YES") {
    throw new Error("Set ALLOW_STAGING_DEMO_SEED=YES explicitly to confirm staging demo seeding");
  }
  if (!config.MONGODB_URI) {
    throw new Error("MONGODB_URI is required");
  }

  const uri = new URL(config.MONGODB_URI);
  if (!["mongodb:", "mongodb+srv:"].includes(uri.protocol) ||
      ["localhost", "127.0.0.1", "::1", "[::1]"].includes(uri.hostname)) {
    throw new Error("Staging demo seeding must target a non-loopback database");
  }
  if (uri.protocol !== "mongodb+srv:" && !uri.hostname) {
    throw new Error("A valid staging MongoDB host is required");
  }
}

async function main() {
  assertStagingTarget();
  const password = demoPasswordSchema.parse(process.env.SEED_DEMO_PASSWORD);
  const connected = await connectToDatabase();
  if (!connected) throw new Error("Could not connect to the staging database");

  const counts = await seedDemoData({ password });
  console.info("Staging demo data seeded:", counts);
}

main()
  .catch((error) => {
    console.error("Staging demo seed failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });

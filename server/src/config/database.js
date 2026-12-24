import mongoose from "mongoose";
import { config } from "./env.js";

export async function connectToDatabase() {
  if (!config.MONGODB_URI) {
    console.warn("MONGODB_URI is not configured; starting with database disconnected.");
    return false;
  }

  await mongoose.connect(config.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
  });
  console.info("MongoDB connected.");
  return true;
}

export function getDatabaseStatus() {
  const readyState = mongoose.connection.readyState;
  const states = ["disconnected", "connected", "connecting", "disconnecting"];
  return {
    connected: readyState === 1,
    status: states[readyState] ?? "unknown",
  };
}

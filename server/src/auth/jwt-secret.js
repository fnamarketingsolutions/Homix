import { randomBytes } from "node:crypto";
import { config } from "../config/env.js";

const developmentJwtSecret = randomBytes(32);

export function getJwtSecret() {
  return config.JWT_ACCESS_SECRET ?? developmentJwtSecret;
}

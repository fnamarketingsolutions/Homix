import Stripe from "stripe";
import { config } from "../config/env.js";
import { HttpError } from "../utils/http-error.js";

let stripeClient;

export function getStripeClient() {
  if (stripeClient) return stripeClient;
  if (!config.STRIPE_SECRET_KEY) {
    throw new HttpError(503, "Stripe payments are not configured");
  }
  if (
    config.NODE_ENV === "test" &&
    config.STRIPE_SECRET_KEY.startsWith("sk_live_")
  ) {
    throw new HttpError(503, "Automated tests cannot use live Stripe credentials");
  }
  if (
    config.STRIPE_SECRET_KEY.startsWith("sk_live_") &&
    !config.UK_MARKETPLACE_PAYMENTS_APPROVED
  ) {
    throw new HttpError(
      503,
      "Live payments are disabled until UK marketplace payment approval is recorded",
    );
  }
  if (
    config.NODE_ENV === "production" &&
    (!config.STRIPE_SECRET_KEY.startsWith("sk_live_") ||
      !config.UK_MARKETPLACE_PAYMENTS_APPROVED)
  ) {
    throw new HttpError(
      503,
      "Production payments require an approved UK marketplace model and live Stripe credentials",
    );
  }
  stripeClient = new Stripe(config.STRIPE_SECRET_KEY);
  return stripeClient;
}

export function setStripeClientForTests(client) {
  if (config.NODE_ENV !== "test") {
    throw new Error("Stripe client overrides are only available in tests");
  }
  stripeClient = client;
}

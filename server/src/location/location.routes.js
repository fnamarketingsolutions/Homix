import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { successResponse } from "@homix/shared";
import { config } from "../config/env.js";
import { validate } from "../middleware/validate.js";
import { HttpError } from "../utils/http-error.js";

const router = Router();
const autocompleteQuerySchema = z.object({
  q: z.string().trim().min(4).max(160),
}).strict();
const placeParamsSchema = z.object({
  placeId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
}).strict();

router.use(rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false }));

async function mapsRequest(url, options) {
  if (!config.GOOGLE_MAPS_API_KEY) throw new HttpError(503, "Address lookup is not configured");
  let response;
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(5000) });
  } catch {
    throw new HttpError(503, "Address lookup is temporarily unavailable");
  }
  if (!response.ok) throw new HttpError(503, "Address lookup is temporarily unavailable");
  const result = await response.json();
  if (result.error) throw new HttpError(503, "Address lookup is temporarily unavailable");
  return result;
}

router.get(
  "/autocomplete",
  validate(autocompleteQuerySchema, "query"),
  async (request, response, next) => {
    try {
      const suggestions = await mapsRequest("https://places.googleapis.com/v1/places:autocomplete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": config.GOOGLE_MAPS_API_KEY,
          "X-Goog-FieldMask": "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text",
        },
        body: JSON.stringify({
          input: request.validated.query.q,
          includedRegionCodes: ["gb"],
        }),
      });
      response.json(successResponse({
        suggestions: (suggestions.suggestions ?? [])
          .map(({ placePrediction }) => placePrediction)
          .filter((item) => item?.placeId && item.text?.text)
          .map((item) => ({ placeId: item.placeId, description: item.text.text })),
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/places/:placeId",
  validate(placeParamsSchema, "params"),
  async (request, response, next) => {
    try {
      const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(request.validated.params.placeId)}`;
      const place = await mapsRequest(url, {
        headers: {
          "X-Goog-Api-Key": config.GOOGLE_MAPS_API_KEY,
          "X-Goog-FieldMask": "id,formattedAddress,addressComponents,location",
        },
      });
      const components = place.addressComponents ?? [];
      const component = (type) => components.find((item) => item.types?.includes(type))?.longText ?? "";
      const postcode = component("postal_code").toUpperCase().replace(/\s+/g, " ").trim();
      if (!/^(GIR 0AA|[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})$/.test(postcode)) {
        throw new HttpError(422, "Choose an address with a valid UK postcode");
      }
      response.json(successResponse({
        placeId: place.id,
        formattedAddress: place.formattedAddress,
        addressLine1: [component("street_number"), component("route")].filter(Boolean).join(" "),
        addressLine2: component("subpremise"),
        town: component("postal_town") || component("locality"),
        postcode,
        location: place.location,
      }));
    } catch (error) {
      next(error);
    }
  },
);

export default router;

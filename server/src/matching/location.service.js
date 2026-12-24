import { config } from "../config/env.js";
import { HttpError } from "../utils/http-error.js";
import { PostcodeLocation } from "./postcode-location.model.js";

function normalizePostcode(value) {
  return value.toUpperCase().replace(/\s+/g, " ").trim();
}

async function findCoordinates(postcode) {
  const cached = await PostcodeLocation.findOne({ postcode }).lean();
  if (cached) {
    return cached.status === "ok"
      ? { latitude: cached.latitude, longitude: cached.longitude }
      : null;
  }
  if (!config.GOOGLE_MAPS_API_KEY) return null;

  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", postcode);
  url.searchParams.set("components", "country:GB");
  url.searchParams.set("key", config.GOOGLE_MAPS_API_KEY);
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  } catch {
    throw new HttpError(503, "Postcode distance lookup is temporarily unavailable");
  }
  if (!response.ok) throw new HttpError(503, "Postcode distance lookup is temporarily unavailable");
  const result = await response.json();
  if (result.status !== "OK" && result.status !== "ZERO_RESULTS") {
    throw new HttpError(503, "Postcode distance lookup is not configured correctly");
  }
  const coordinates = result.results?.[0]?.geometry?.location;
  const status = coordinates ? "ok" : "no_result";
  try {
    await PostcodeLocation.create({
      postcode,
      ...(coordinates ? { latitude: coordinates.lat, longitude: coordinates.lng } : {}),
      status,
      expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
  }
  return coordinates ? { latitude: coordinates.lat, longitude: coordinates.lng } : null;
}

export async function postcodeDistanceMiles(firstPostcode, secondPostcode) {
  const [first, second] = await Promise.all([
    findCoordinates(normalizePostcode(firstPostcode)),
    findCoordinates(normalizePostcode(secondPostcode)),
  ]);
  if (!first || !second) return null;
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const arc =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(first.latitude)) *
      Math.cos(radians(second.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 3958.7613 * 2 * Math.atan2(Math.sqrt(arc), Math.sqrt(1 - arc));
}

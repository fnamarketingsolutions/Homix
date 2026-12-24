import assert from "node:assert/strict";
import { test } from "node:test";
import request from "supertest";
import { createApp } from "../src/app.js";
import { config } from "../src/config/env.js";

const app = createApp();

test("UK Places autocomplete and place details stay server-side and require a UK postcode", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const body = String(url).endsWith("places:autocomplete")
      ? { suggestions: [{ placePrediction: { placeId: "ChIJabc123", text: { text: "10 Example Street, Manchester" } } }] }
      : {
          id: "ChIJabc123",
          formattedAddress: "10 Example Street, Manchester M1 1AA, UK",
          addressComponents: [
            { types: ["street_number"], longText: "10" },
            { types: ["route"], longText: "Example Street" },
            { types: ["postal_town"], longText: "Manchester" },
            { types: ["postal_code"], longText: "M1 1AA" },
          ],
          location: { latitude: 53.48, longitude: -2.24 },
        };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const invalid = await request(app).get("/api/v1/location/autocomplete?q=abc");
    assert.equal(invalid.status, 400);

    const autocomplete = await request(app).get("/api/v1/location/autocomplete?q=10%20Example");
    if (!config.GOOGLE_MAPS_API_KEY) {
      assert.equal(autocomplete.status, 503);
      assert.equal(calls.length, 0);
      return;
    }
    assert.equal(autocomplete.status, 200);
    assert.deepEqual(autocomplete.body.data.suggestions, [{
      placeId: "ChIJabc123",
      description: "10 Example Street, Manchester",
    }]);
    assert.equal(calls[0].options.headers["X-Goog-Api-Key"], config.GOOGLE_MAPS_API_KEY);

    const place = await request(app).get("/api/v1/location/places/ChIJabc123");
    assert.equal(place.status, 200);
    assert.equal(place.body.data.addressLine1, "10 Example Street");
    assert.equal(place.body.data.town, "Manchester");
    assert.equal(place.body.data.postcode, "M1 1AA");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

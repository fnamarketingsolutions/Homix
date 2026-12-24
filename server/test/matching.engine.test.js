import assert from "node:assert/strict";
import { test } from "node:test";
import { rankProviders } from "../src/matching/matching.engine.js";

test("matching prioritizes distance, availability preferences, experience and reliability without demographic data", () => {
  const startAt = new Date("2026-06-08T10:00:00.000Z");
  const farther = {
    providerId: "provider-b",
    distanceMiles: 12,
    profile: {
      experienceYears: 2,
      averageRating: 4.5,
      completedJobs: 10,
      acceptedOffers: 1,
      declinedOffers: 4,
      availabilityPreferences: {
        preferredDays: [1],
        preferredStartTime: "09:00",
        preferredEndTime: "17:00",
      },
    },
  };
  const closer = {
    providerId: "provider-a",
    distanceMiles: 2,
    profile: {
      experienceYears: 8,
      averageRating: 4.5,
      completedJobs: 20,
      acceptedOffers: 9,
      declinedOffers: 1,
      availabilityPreferences: {
        preferredDays: [1],
        preferredStartTime: "09:00",
        preferredEndTime: "17:00",
      },
    },
  };

  const ranked = rankProviders([farther, closer], startAt);

  assert.equal(ranked[0].providerId, "provider-a");
  assert.ok(ranked[0].score > ranked[1].score);
  assert.ok(ranked.every((candidate) => Number.isFinite(candidate.score)));
});

test("equal matching scores are ordered deterministically by provider id", () => {
  const candidates = [
    { providerId: "provider-z", distanceMiles: null, profile: {} },
    { providerId: "provider-a", distanceMiles: null, profile: {} },
  ];

  assert.deepEqual(
    rankProviders(candidates, new Date("2026-06-08T10:00:00.000Z")).map((item) => item.providerId),
    ["provider-a", "provider-z"],
  );
});

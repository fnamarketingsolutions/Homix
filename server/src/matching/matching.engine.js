function availabilityPreferenceScore(profile, startAt, timezone) {
  const preferences = profile.availabilityPreferences;
  if (!preferences) return 0;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(startAt);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(values.weekday);
  const minute = Number(values.hour) * 60 + Number(values.minute);
  const from = Number(preferences.preferredStartTime?.slice(0, 2) ?? 0) * 60 +
    Number(preferences.preferredStartTime?.slice(3) ?? 0);
  const to = Number(preferences.preferredEndTime?.slice(0, 2) ?? 23) * 60 +
    Number(preferences.preferredEndTime?.slice(3) ?? 59);
  const dayMatch = !preferences.preferredDays?.length || preferences.preferredDays.includes(day);
  return dayMatch && minute >= from && minute < to ? 15 : 0;
}

export function scoreProvider(candidate, startAt, timezone = "Europe/London") {
  const profile = candidate.profile ?? {};
  const distanceScore = candidate.distanceMiles === null
    ? 0
    : Math.max(0, 100 - candidate.distanceMiles * 5) * 0.25;
  const experienceScore = Math.min(profile.experienceYears ?? 0, 20) * 1.5;
  const ratingScore = Math.min(profile.averageRating ?? 0, 5) * 8;
  const completedScore = Math.min(profile.completedJobs ?? 0, 100) * 0.1;
  const totalResponses = (profile.acceptedOffers ?? 0) + (profile.declinedOffers ?? 0);
  const reliabilityScore = totalResponses
    ? ((profile.acceptedOffers ?? 0) / totalResponses) * 20
    : 0;
  const score =
    distanceScore +
    experienceScore +
    ratingScore +
    completedScore +
    reliabilityScore +
    availabilityPreferenceScore(profile, startAt, timezone);
  return {
    ...candidate,
    score: Math.round(score * 100) / 100,
  };
}

export function rankProviders(candidates, startAt, timezone = "Europe/London") {
  return candidates
    .map((candidate) => scoreProvider(candidate, startAt, timezone))
    .sort((left, right) => right.score - left.score || left.providerId.toString().localeCompare(right.providerId.toString()));
}

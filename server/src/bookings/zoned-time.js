const formatters = new Map();

function formatter(timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(
      timeZone,
      new Intl.DateTimeFormat("en-GB", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }),
    );
  }
  return formatters.get(timeZone);
}

function partsAt(instant, timeZone) {
  return Object.fromEntries(
    formatter(timeZone)
      .formatToParts(instant)
      .filter(({ type }) => type !== "literal")
      .map(({ type, value }) => [type, Number(value)]),
  );
}

function validDateTime(date, time) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
}

export function localDateTimeToInstants(date, time, timeZone = "Europe/London") {
  if (!validDateTime(date, time)) return [];
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wallClock = Date.UTC(year, month - 1, day, hour, minute);
  const offsets = new Set();

  for (const deltaHours of [-24, -12, 0, 12, 24]) {
    const sample = new Date(wallClock + deltaHours * 60 * 60 * 1000);
    const parts = partsAt(sample, timeZone);
    const localAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    offsets.add(localAsUtc - sample.getTime());
  }

  return [...offsets]
    .map((offset) => new Date(wallClock - offset))
    .filter((instant) => {
      const parts = partsAt(instant, timeZone);
      return (
        parts.year === year &&
        parts.month === month &&
        parts.day === day &&
        parts.hour === hour &&
        parts.minute === minute
      );
    })
    .sort((left, right) => left - right);
}

export function localDateParts(instant, timeZone = "Europe/London") {
  const parts = partsAt(instant, timeZone);
  return {
    date: `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`,
    dayOfWeek: new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay(),
  };
}

export function formatZonedDateTime(instant, timeZone = "Europe/London") {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
    hourCycle: "h23",
  }).format(instant);
}

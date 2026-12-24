import assert from "node:assert/strict";
import { test } from "node:test";
import { getBookingStateMachine, isAllowedBookingTransition } from "../src/bookings/booking.service.js";
import { formatZonedDateTime, localDateTimeToInstants } from "../src/bookings/zoned-time.js";

test("every declared booking state transition is allowed and all undeclared transitions are rejected", () => {
  const transitions = getBookingStateMachine();
  for (const [from, destinations] of Object.entries(transitions)) {
    for (const to of Object.keys(transitions)) {
      assert.equal(
        isAllowedBookingTransition(from, to),
        destinations.includes(to),
        `${from} -> ${to}`,
      );
    }
  }
  assert.equal(isAllowedBookingTransition("unknown", "confirmed"), false);
});

test("Europe/London scheduling handles the spring gap, autumn repeated hour, GMT and BST", () => {
  assert.deepEqual(localDateTimeToInstants("2026-03-29", "01:30"), []);
  const repeatedHour = localDateTimeToInstants("2026-10-25", "01:30");
  assert.equal(repeatedHour.length, 2);
  assert.equal(repeatedHour[1].getTime() - repeatedHour[0].getTime(), 60 * 60 * 1000);
  assert.match(formatZonedDateTime(repeatedHour[0]), /BST/);
  assert.match(formatZonedDateTime(repeatedHour[1]), /GMT/);
  assert.equal(localDateTimeToInstants("2026-01-15", "09:00")[0].toISOString(), "2026-01-15T09:00:00.000Z");
  assert.equal(localDateTimeToInstants("2026-07-15", "09:00")[0].toISOString(), "2026-07-15T08:00:00.000Z");
});

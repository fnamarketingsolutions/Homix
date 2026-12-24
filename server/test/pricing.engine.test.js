import assert from "node:assert/strict";
import test from "node:test";
import { calculateEstimate } from "../src/catalog/pricing.engine.js";

const userId = "customer-123";
const question = (key, type = "number", extra = {}) => ({
  _id: key,
  key,
  label: key,
  type,
  required: true,
  isActive: true,
  ...extra,
});
const addon = (id, unitAmount, maxQuantity = 1, pricingType = "fixed") => ({
  _id: { toString: () => id },
  name: id,
  isActive: true,
  unitAmount,
  maxQuantity,
  pricingType,
});
const baseRule = {
  version: 3,
  pricingModel: "fixed",
  baseAmount: 5000,
  minimumCharge: 0,
  commissionBps: 0,
  taxBps: 0,
  fees: [],
  quantityDiscounts: [],
};

test("quantity pricing, add-ons, discounts, minimum charge, fees, tax and commission are calculated in pence", () => {
  const estimate = calculateEstimate({
    rule: {
      ...baseRule,
      quantityQuestionKey: "items",
      unitAmount: 1000,
      minimumCharge: 8500,
      quantityDiscounts: [{ minQuantity: 3, discountBps: 1000 }],
      commissionBps: 1500,
      taxBps: 2000,
      fees: [{ name: "Booking fee", type: "fixed", amount: 250, taxable: true }],
    },
    questions: [question("items")],
    addons: [addon("extra", 500, 5, "quantity")],
    answers: { items: 3 },
    selectedAddons: { extra: 2 },
    userId,
  });

  assert.equal(estimate.pricingRuleVersion, 3);
  assert.equal(estimate.subtotal, 8500);
  assert.equal(estimate.discount, 900);
  assert.equal(estimate.fees[0].amount, 250);
  assert.equal(estimate.tax, 1750);
  assert.equal(estimate.total, 10500);
  assert.equal(estimate.commission, 1275);
  assert.equal(estimate.providerPayout, 7225);
  assert.equal(estimate.breakdown.addonSelections[0].amount, 1000);
});

test("property-size pricing uses the matching band and applies its configured boundary inclusively", () => {
  const estimate = calculateEstimate({
    rule: {
      ...baseRule,
      baseAmount: 0,
      propertySizeQuestionKey: "size",
      sizeBands: [
        { max: 50, amount: 2500, label: "Small" },
        { max: 100, amount: 4000, label: "Medium" },
        { amount: 7000, label: "Large" },
      ],
    },
    questions: [question("size")],
    addons: [],
    answers: { size: 50 },
    selectedAddons: {},
    userId,
  });

  assert.equal(estimate.total, 2500);
  assert.equal(estimate.breakdown.items[1].band, "Small");
  assert.throws(
    () =>
      calculateEstimate({
        rule: { ...baseRule, propertySizeQuestionKey: "size", sizeBands: [{ max: 50, amount: 1000 }] },
        questions: [question("size")],
        addons: [],
        answers: { size: 51 },
        selectedAddons: {},
        userId,
      }),
    /outside the configured pricing bands/,
  );
});

test("hourly and quote models return only server-calculated values", () => {
  const hourly = calculateEstimate({
    rule: {
      ...baseRule,
      pricingModel: "hourly",
      baseAmount: 1000,
      hourlyRate: 3000,
      quantityQuestionKey: "hours",
      minimumCharge: 8000,
    },
    questions: [question("hours")],
    addons: [],
    answers: { hours: 2 },
    selectedAddons: {},
    userId,
  });
  assert.equal(hourly.total, 8000);
  assert.equal(hourly.breakdown.items[1].amount, 6000);

  const quote = calculateEstimate({
    rule: { ...baseRule, pricingModel: "quote" },
    questions: [],
    addons: [addon("visit", 1000)],
    answers: {},
    selectedAddons: { visit: 1 },
    userId,
  });
  assert.equal(quote.requiresQuote, true);
  assert.equal(quote.total, null);
  assert.equal(quote.breakdown.addonSelections[0].amount, null);
});

test("invalid answers, forged keys, add-on quantities and file ownership are rejected", () => {
  const rule = { ...baseRule, quantityQuestionKey: "items", unitAmount: 1000 };
  const questions = [
    question("items", "number", { min: 1, max: 5 }),
    question("finish", "single_selection", { options: ["Basic", "Premium"] }),
    question("photos", "file_upload", { required: false, maxFiles: 2 }),
  ];
  const calculate = (answers, selectedAddons = {}) =>
    calculateEstimate({
      rule,
      questions,
      addons: [addon("fixed", 100, 1)],
      answers,
      selectedAddons,
      userId,
    });

  assert.throws(() => calculate({ items: 0, finish: "Basic" }), /at least 1/);
  assert.throws(() => calculate({ items: 6, finish: "Basic" }), /no more than 5/);
  assert.throws(() => calculate({ items: 1, finish: "Forged" }), /valid option/);
  assert.throws(() => calculate({ items: 1, finish: "Basic", forgedAmount: 1 }), /Unknown service question/);
  assert.throws(() => calculate({ items: 1, finish: "Basic" }, { fixed: 2 }), /Fixed add-ons/);
  assert.throws(
    () => calculate({ items: 1, finish: "Basic", photos: ["service-uploads/other-user/photo.png"] }),
    /valid photos/,
  );
  assert.throws(
    () => calculate({ items: 1, finish: "Basic", photos: ["service-uploads/customer-123/a.png", "service-uploads/customer-123/b.png", "service-uploads/customer-123/c.png"] }),
    /valid photos/,
  );
});

test("missing required and malformed multiple-selection answers fail", () => {
  const rule = { ...baseRule };
  const questions = [
    question("rooms"),
    question("requirements", "multiple_selection", { options: ["Windows", "Oven"], required: true }),
  ];
  const calculate = (answers) =>
    calculateEstimate({ rule, questions, addons: [], answers, selectedAddons: {}, userId });

  assert.throws(() => calculate({}), /rooms is required/);
  assert.throws(
    () => calculate({ rooms: 1, requirements: [] }),
    /Choose valid options/,
  );
  assert.throws(
    () => calculate({ rooms: 1, requirements: ["Oven", "Oven"] }),
    /Choose valid options/,
  );
});

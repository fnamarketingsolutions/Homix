import { HttpError } from "../utils/http-error.js";

function assertNumber(question, value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new HttpError(400, `${question.label} must be a number`);
  }
  if (question.min !== undefined && value < question.min) {
    throw new HttpError(400, `${question.label} must be at least ${question.min}`);
  }
  if (question.max !== undefined && value > question.max) {
    throw new HttpError(400, `${question.label} must be no more than ${question.max}`);
  }
  if (!Number.isInteger(value)) {
    throw new HttpError(400, `${question.label} must be a whole number`);
  }
}

function validateAnswer(question, value, userId) {
  if (value === undefined || value === null || value === "") {
    if (question.required) throw new HttpError(400, `${question.label} is required`);
    return;
  }

  switch (question.type) {
    case "text":
      if (typeof value !== "string") throw new HttpError(400, `${question.label} must be text`);
      if (question.minLength !== undefined && value.length < question.minLength) {
        throw new HttpError(400, `${question.label} is too short`);
      }
      if (question.maxLength !== undefined && value.length > question.maxLength) {
        throw new HttpError(400, `${question.label} is too long`);
      }
      break;
    case "number":
      assertNumber(question, value);
      break;
    case "single_selection":
      if (typeof value !== "string" || !question.options.includes(value)) {
        throw new HttpError(400, `Choose a valid option for ${question.label}`);
      }
      break;
    case "multiple_selection":
      if (
        !Array.isArray(value) ||
        (question.required && value.length === 0) ||
        value.length > question.options.length ||
        value.some((option) => !question.options.includes(option)) ||
        new Set(value).size !== value.length
      ) {
        throw new HttpError(400, `Choose valid options for ${question.label}`);
      }
      break;
    case "yes_no":
      if (typeof value !== "boolean") {
        throw new HttpError(400, `${question.label} must be yes or no`);
      }
      break;
    case "file_upload":
      if (
        !Array.isArray(value) ||
        value.length > question.maxFiles ||
        value.some(
          (fileKey) =>
            typeof fileKey !== "string" ||
            !fileKey.startsWith(`service-uploads/${userId}/`),
        )
      ) {
        throw new HttpError(400, `Upload valid photos for ${question.label}`);
      }
      if (question.required && value.length === 0) {
        throw new HttpError(400, `${question.label} is required`);
      }
      break;
    default:
      throw new HttpError(500, "Unsupported service question type");
  }
}

export function validateServiceAnswers(questions, answers, userId) {
  const activeQuestions = questions.filter((question) => question.isActive);
  const knownKeys = new Set(activeQuestions.map((question) => question.key));
  for (const key of Object.keys(answers)) {
    if (!knownKeys.has(key)) {
      throw new HttpError(400, `Unknown service question: ${key}`);
    }
  }
  for (const question of activeQuestions) {
    validateAnswer(question, answers[question.key], userId);
  }
  return activeQuestions;
}

function checkedAmount(amount, label) {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new HttpError(400, `${label} exceeds supported pricing limits`);
  }
  return amount;
}

function getBaseAmount(rule, answers) {
  if (rule.pricingModel === "quote") {
    return { amount: null, explanation: "Provider quote required" };
  }

  let amount = rule.baseAmount;
  const breakdown = [];

  if (rule.pricingModel === "hourly") {
    const quantity = rule.quantityQuestionKey ? answers[rule.quantityQuestionKey] : 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 80) {
      throw new HttpError(400, "Booking hours must be between 1 and 80");
    }
    const hourlyAmount = checkedAmount(rule.hourlyRate * quantity, "Hourly price");
    amount = checkedAmount(amount + hourlyAmount, "Base price");
    breakdown.push({
      type: "hourly",
      quantity,
      unitAmount: rule.hourlyRate,
      amount: hourlyAmount,
    });
  } else if (rule.quantityQuestionKey) {
    const quantity = answers[rule.quantityQuestionKey];
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
      throw new HttpError(400, "Quantity must be between 1 and 1000");
    }
    const quantityAmount = checkedAmount(rule.unitAmount * quantity, "Quantity price");
    amount = checkedAmount(amount + quantityAmount, "Base price");
    breakdown.push({
      type: "quantity",
      quantity,
      unitAmount: rule.unitAmount,
      amount: quantityAmount,
    });
  }

  if (rule.propertySizeQuestionKey) {
    const size = answers[rule.propertySizeQuestionKey];
    if (typeof size !== "number" || size <= 0) {
      throw new HttpError(400, "Property size must be a positive number");
    }
    const band = rule.sizeBands.find((candidate) => candidate.max === undefined || size <= candidate.max);
    if (!band) throw new HttpError(400, "Property size is outside the configured pricing bands");
    amount = checkedAmount(amount + band.amount, "Base price");
    breakdown.push({
      type: "property_size",
      size,
      band: band.label ?? null,
      amount: band.amount,
    });
  }

  return { amount, breakdown };
}

function getQuantityDiscount(rule, quantity) {
  return [...rule.quantityDiscounts]
    .sort((left, right) => right.minQuantity - left.minQuantity)
    .find((discount) => quantity >= discount.minQuantity)?.discountBps ?? 0;
}

export function calculateEstimate({ rule, questions, addons, answers, selectedAddons, userId }) {
  validateServiceAnswers(questions, answers, userId);

  const knownAddonIds = new Set(addons.filter((addon) => addon.isActive).map((addon) => addon._id.toString()));
  for (const addonId of Object.keys(selectedAddons)) {
    if (!knownAddonIds.has(addonId)) {
      throw new HttpError(400, "One or more selected add-ons are not available");
    }
  }
  const addonSelections = [];
  for (const [addonId, quantity] of Object.entries(selectedAddons)) {
    const addon = addons.find((item) => item._id.toString() === addonId);
    if (!addon || !Number.isInteger(quantity) || quantity < 1) {
      throw new HttpError(400, "Add-on quantity is invalid");
    }
    if (addon.pricingType === "fixed" && quantity !== 1) {
      throw new HttpError(400, "Fixed add-ons can only be selected once");
    }
    if (quantity > addon.maxQuantity) {
      throw new HttpError(400, "Add-on quantity is invalid");
    }
    addonSelections.push({
      addonId: addon._id.toString(),
      name: addon.name,
      quantity,
      unitAmount: addon.unitAmount,
      amount: rule.pricingModel === "quote" ? null : checkedAmount(addon.unitAmount * quantity, "Add-on price"),
    });
  }

  const base = getBaseAmount(rule, answers);
  if (rule.pricingModel === "quote") {
    return {
      pricingModel: rule.pricingModel,
      requiresQuote: true,
      subtotal: null,
      discount: 0,
      fees: [],
      tax: null,
      total: null,
      commission: null,
      providerPayout: null,
      currency: "GBP",
      pricingRuleVersion: rule.version,
      breakdown: {
        pricingModel: "quote",
        message: "A provider will prepare a quote for your requirements.",
        addonSelections,
      },
    };
  }

  let subtotal = base.amount;
  const breakdownItems = [
    { type: "base", amount: rule.baseAmount },
    ...base.breakdown,
  ];

  for (const addonSelection of addonSelections) {
    const amount = addonSelection.amount;
    subtotal = checkedAmount(subtotal + amount, "Subtotal");
    breakdownItems.push({
      type: "addon",
      name: addonSelection.name,
      quantity: addonSelection.quantity,
      amount,
    });
  }

  const quantity = rule.quantityQuestionKey ? answers[rule.quantityQuestionKey] : 1;
  const discountBps = getQuantityDiscount(rule, quantity);
  const discount = checkedAmount(Math.floor((subtotal * discountBps) / 10000), "Discount");
  subtotal -= discount;
  if (discount > 0) breakdownItems.push({ type: "discount", discountBps, amount: -discount });

  const minimumAdjustment = Math.max(0, rule.minimumCharge - subtotal);
  subtotal = checkedAmount(subtotal + minimumAdjustment, "Minimum booking charge");
  if (minimumAdjustment > 0) {
    breakdownItems.push({ type: "minimum_charge_adjustment", amount: minimumAdjustment });
  }

  const feeBreakdown = rule.fees.map((fee) => {
    const amount =
      fee.type === "fixed"
        ? fee.amount
        : checkedAmount(Math.floor((subtotal * fee.amount) / 10000), "Fee");
    return { name: fee.name, amount, taxable: fee.taxable };
  });
  const feeTotal = feeBreakdown.reduce((sum, fee) => checkedAmount(sum + fee.amount, "Fees"), 0);
  const taxableFees = feeBreakdown
    .filter((fee) => fee.taxable)
    .reduce((sum, fee) => checkedAmount(sum + fee.amount, "Taxable fees"), 0);
  const tax = checkedAmount(
    Math.floor(((subtotal + taxableFees) * rule.taxBps) / 10000),
    "Tax",
  );
  const total = checkedAmount(subtotal + feeTotal + tax, "Total");
  const commission = checkedAmount(
    Math.floor((subtotal * rule.commissionBps) / 10000),
    "Commission",
  );

  return {
    pricingModel: rule.pricingModel,
    requiresQuote: false,
    subtotal,
    discount,
    fees: feeBreakdown,
    tax,
    total,
    commission,
    providerPayout: subtotal - commission,
    currency: "GBP",
    pricingRuleVersion: rule.version,
    breakdown: {
      pricingModel: rule.pricingModel,
      items: breakdownItems,
      addonSelections,
      subtotal,
      discount,
      fees: feeBreakdown,
      taxBps: rule.taxBps,
      tax,
      total,
      commissionBps: rule.commissionBps,
      commission,
      providerPayout: subtotal - commission,
      minimumCharge: rule.minimumCharge,
    },
  };
}

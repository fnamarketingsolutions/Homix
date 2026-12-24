import bcrypt from "bcryptjs";
import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { calculateEstimate } from "../catalog/pricing.engine.js";
import { Booking } from "../bookings/models/booking.model.js";
import { BookingAddress } from "../bookings/models/booking-address.model.js";
import { BookingEstimate } from "../bookings/models/booking-estimate.model.js";
import { BookingPolicy } from "../bookings/models/booking-policy.model.js";
import { BookingSchedule } from "../bookings/models/booking-schedule.model.js";
import { BookingStatusHistory } from "../bookings/models/booking-status-history.model.js";
import { ProviderAvailability } from "../bookings/models/provider-availability.model.js";
import { ServiceAddon } from "../catalog/models/service-addon.model.js";
import { ServiceArea } from "../catalog/models/service-area.model.js";
import { ServiceCategory } from "../catalog/models/service-category.model.js";
import { ServiceQuestion } from "../catalog/models/service-question.model.js";
import { Service } from "../catalog/models/service.model.js";
import { PricingRule } from "../catalog/models/pricing-rule.model.js";
import { PricingEstimate } from "../catalog/models/pricing-estimate.model.js";
import { ContentItem } from "../cms/content-item.model.js";
import { BookingDispute } from "../disputes/booking-dispute.model.js";
import { Address } from "../models/address.model.js";
import { CustomerProfile } from "../models/customer-profile.model.js";
import { ProviderProfile } from "../models/provider-profile.model.js";
import { ProviderDocument } from "../providers/provider-document.model.js";
import { User } from "../models/user.model.js";
import { Review } from "../reviews/review.model.js";
import { SupportTicket } from "../support/support-ticket.model.js";

const serviceAreas = [
  "M1 1AE",
  "M2 5DB",
  "M3 4FP",
  "M4 5JD",
  "M15 4FN",
  "M16 0RA",
  "M20 2LS",
  "M21 9PN",
  "M40 8WN",
];

const categoryDefinitions = [
  {
    name: "Cleaning",
    slug: "cleaning",
    description: "Domestic cleaning for apartments and homes across Greater Manchester.",
    sortOrder: 1,
  },
  {
    name: "Handyman",
    slug: "handyman",
    description: "Small repairs, installations and practical home improvements.",
    sortOrder: 2,
  },
  {
    name: "Furniture Assembly",
    slug: "furniture-assembly",
    description: "Assembly help for flat-pack and boxed household furniture.",
    sortOrder: 3,
  },
];

const serviceDefinitions = [
  {
    category: "cleaning",
    name: "Regular Cleaning",
    slug: "regular-cleaning",
    description: "Routine dusting, surface cleaning, vacuuming and floor care for occupied homes. Cleaning products and access instructions are agreed with the provider before the visit.",
    duration: 150,
    family: "cleaning",
    pricing: { bands: [4500, 6500, 8500, 11000], minimum: 4500 },
    addons: [
      { name: "Inside oven", description: "Clean the inside of one oven.", unitAmount: 1800 },
      { name: "Inside fridge", description: "Clean the inside of one empty fridge.", unitAmount: 1200 },
      { name: "Internal windows", description: "Clean reachable internal window panes.", pricingType: "quantity", unitAmount: 500, maxQuantity: 12 },
    ],
  },
  {
    category: "cleaning",
    name: "Deep Cleaning",
    slug: "deep-cleaning",
    description: "A more detailed one-off clean covering built-up dust and grime on reachable surfaces, kitchen and bathroom touchpoints, floors and skirting boards.",
    duration: 240,
    family: "cleaning",
    pricing: { bands: [8500, 12500, 16500, 22000], minimum: 8500 },
    addons: [
      { name: "Inside oven", description: "Clean the inside of one oven.", unitAmount: 1800 },
      { name: "Inside fridge", description: "Clean the inside of one empty fridge.", unitAmount: 1200 },
      { name: "Internal windows", description: "Clean reachable internal window panes.", pricingType: "quantity", unitAmount: 500, maxQuantity: 12 },
    ],
  },
  {
    category: "cleaning",
    name: "End of Tenancy Cleaning",
    slug: "end-of-tenancy-cleaning",
    description: "Detailed move-out cleaning of accessible rooms, kitchen and bathrooms. This is not a guarantee of deposit return; specialist carpet or external work must be agreed separately.",
    duration: 300,
    family: "cleaning",
    pricing: { bands: [12000, 17500, 23500, 31000], minimum: 12000 },
    addons: [
      { name: "Inside oven", description: "Clean the inside of one oven.", unitAmount: 1800 },
      { name: "Inside fridge", description: "Clean the inside of one empty fridge.", unitAmount: 1200 },
      { name: "Internal windows", description: "Clean reachable internal window panes.", pricingType: "quantity", unitAmount: 500, maxQuantity: 12 },
    ],
  },
  {
    category: "cleaning",
    name: "Kitchen Cleaning",
    slug: "kitchen-cleaning",
    description: "Focused cleaning of worktops, cupboard exteriors, sink, hob exterior and kitchen floor. Inside appliances and cupboards are optional extras.",
    duration: 120,
    family: "cleaning",
    pricing: { bands: [4000, 6000, 8000, 10500], minimum: 4000 },
    addons: [
      { name: "Inside oven", description: "Clean the inside of one oven.", unitAmount: 1800 },
      { name: "Inside fridge", description: "Clean the inside of one empty fridge.", unitAmount: 1200 },
      { name: "Inside cupboards", description: "Clean empty kitchen cupboard interiors.", unitAmount: 1500 },
    ],
  },
  {
    category: "cleaning",
    name: "Bathroom Cleaning",
    slug: "bathroom-cleaning",
    description: "Focused cleaning of bath or shower, toilet, basin, mirrors, reachable surfaces and floor. Heavy limescale or specialist restoration may require a separate quote.",
    duration: 90,
    family: "cleaning",
    pricing: { bands: [3500, 5000, 6500, 8000], minimum: 3500 },
    addons: [
      { name: "Second bathroom", description: "Add one additional bathroom.", pricingType: "quantity", unitAmount: 2200, maxQuantity: 5 },
      { name: "Inside cabinets", description: "Clean empty bathroom cabinet interiors.", unitAmount: 1000 },
    ],
  },
  {
    category: "handyman",
    name: "Furniture Assembly",
    slug: "furniture-assembly",
    description: "Assembly of flat-pack furniture using the supplied instructions and fittings. Wall fixing, missing parts and disposal are not included unless selected and agreed.",
    duration: 120,
    family: "furniture",
    pricing: { unitAmount: 3500, baseAmount: 1000, minimum: 4500 },
    addons: [
      { name: "Secure to wall", description: "Secure a suitable assembled item to a suitable wall.", unitAmount: 1500 },
      { name: "Packaging removal", description: "Gather packaging for household disposal.", unitAmount: 1000 },
    ],
  },
  {
    category: "handyman",
    name: "TV Mounting",
    slug: "tv-mounting",
    description: "Mount a customer-supplied television bracket and TV to a suitable wall. Wall type, bracket suitability and cable routing are checked before work starts.",
    duration: 120,
    family: "handyman",
    pricing: { hourlyRate: 4500, baseAmount: 1500, minimum: 6000 },
    addons: [
      { name: "Additional TV", description: "Mount one additional television at the same address.", pricingType: "quantity", unitAmount: 2500, maxQuantity: 3 },
      { name: "Cable tidy", description: "Fit a surface cable tidy using customer-supplied materials.", unitAmount: 1200 },
    ],
  },
  {
    category: "handyman",
    name: "Shelf Installation",
    slug: "shelf-installation",
    description: "Fit shelves to a suitable wall using customer-supplied shelves. The provider checks wall type and fixings; complex or unsafe surfaces may need a separate assessment.",
    duration: 90,
    family: "handyman",
    pricing: { hourlyRate: 4000, baseAmount: 1200, minimum: 5200 },
    addons: [
      { name: "Additional shelf", description: "Install one additional shelf at the same address.", pricingType: "quantity", unitAmount: 1000, maxQuantity: 10 },
    ],
  },
  {
    category: "handyman",
    name: "Door Repairs",
    slug: "door-repairs",
    description: "Assessment and minor adjustment of an internal door, handle, hinge or latch. Replacement parts and structural repairs are not included in the estimate.",
    duration: 90,
    family: "handyman",
    pricing: { hourlyRate: 4000, baseAmount: 1200, minimum: 5200 },
    addons: [
      { name: "Additional door", description: "Assess one additional internal door.", pricingType: "quantity", unitAmount: 1000, maxQuantity: 5 },
    ],
  },
  {
    category: "handyman",
    name: "Minor Household Repairs",
    slug: "minor-household-repairs",
    description: "Help with straightforward non-structural household fixes. Electrical, gas, plumbing and other regulated work is excluded unless completed by an appropriately qualified professional.",
    duration: 120,
    family: "handyman",
    pricing: { hourlyRate: 4200, baseAmount: 1500, minimum: 5700 },
    addons: [
      { name: "Additional task", description: "Add one small, related task for the same visit.", pricingType: "quantity", unitAmount: 1200, maxQuantity: 8 },
    ],
  },
  {
    category: "furniture-assembly",
    name: "Bed Assembly",
    slug: "bed-assembly",
    description: "Assembly of a flat-pack bed frame using the supplied instructions and fittings. Mattress handling and wall fixing are not included.",
    duration: 120,
    family: "furniture",
    pricing: { unitAmount: 4200, baseAmount: 1000, minimum: 5200 },
    addons: [
      { name: "Second bed", description: "Assemble one additional bed frame.", pricingType: "quantity", unitAmount: 3800, maxQuantity: 3 },
      { name: "Packaging removal", description: "Gather packaging for household disposal.", unitAmount: 1000 },
    ],
  },
  {
    category: "furniture-assembly",
    name: "Wardrobe Assembly",
    slug: "wardrobe-assembly",
    description: "Assembly of a flat-pack wardrobe using the supplied instructions. Large wardrobes may require a clear room and a second person; wall anchoring is optional.",
    duration: 180,
    family: "furniture",
    pricing: { unitAmount: 6500, baseAmount: 1200, minimum: 7700 },
    addons: [
      { name: "Secure to wall", description: "Secure a suitable wardrobe to a suitable wall.", unitAmount: 1500 },
      { name: "Packaging removal", description: "Gather packaging for household disposal.", unitAmount: 1000 },
    ],
  },
  {
    category: "furniture-assembly",
    name: "Table Assembly",
    slug: "table-assembly",
    description: "Assembly of a flat-pack dining, coffee or side table using the supplied instructions and fittings.",
    duration: 75,
    family: "furniture",
    pricing: { unitAmount: 2800, baseAmount: 800, minimum: 3600 },
    addons: [
      { name: "Additional table", description: "Assemble one additional table.", pricingType: "quantity", unitAmount: 2400, maxQuantity: 8 },
      { name: "Packaging removal", description: "Gather packaging for household disposal.", unitAmount: 1000 },
    ],
  },
  {
    category: "furniture-assembly",
    name: "Desk Assembly",
    slug: "desk-assembly",
    description: "Assembly of a flat-pack desk using the supplied instructions. Cable management and wall fixing are not included unless selected and agreed.",
    duration: 90,
    family: "furniture",
    pricing: { unitAmount: 3200, baseAmount: 800, minimum: 4000 },
    addons: [
      { name: "Secure to wall", description: "Secure a suitable desk or unit to a suitable wall.", unitAmount: 1200 },
      { name: "Packaging removal", description: "Gather packaging for household disposal.", unitAmount: 1000 },
    ],
  },
  {
    category: "furniture-assembly",
    name: "Flat-pack Furniture Assembly",
    slug: "flat-pack-furniture-assembly",
    description: "Assembly of common flat-pack furniture using the supplied instructions. Enter the furniture type, quantity and dimensions so the provider can check the estimated time.",
    duration: 120,
    family: "furniture",
    pricing: { unitAmount: 3500, baseAmount: 1000, minimum: 4500 },
    addons: [
      { name: "Secure to wall", description: "Secure a suitable assembled item to a suitable wall.", unitAmount: 1500 },
      { name: "Packaging removal", description: "Gather packaging for household disposal.", unitAmount: 1000 },
    ],
  },
];

function questionDefinitions(family, serviceName) {
  if (family === "cleaning") {
    return [
      { key: "property_type", label: "Property type", description: "Choose the type of property to be cleaned.", type: "single_selection", required: true, options: ["Flat", "House", "Other"] },
      { key: "bedrooms", label: "Bedrooms", description: "Number of bedrooms included in the clean.", type: "number", required: true, min: 0, max: 20 },
      { key: "bathrooms", label: "Bathrooms", description: "Number of bathrooms included in the clean.", type: "number", required: true, min: 1, max: 20 },
      { key: "property_size", label: "Property size (square metres)", description: "Approximate floor area used for the development estimate.", type: "number", required: true, min: 1, max: 500 },
      { key: "cleaning_condition", label: "Current cleaning condition", description: "Select the closest match for the areas being cleaned.", type: "single_selection", required: true, options: ["Well maintained", "Needs extra attention", "Heavily soiled"] },
      { key: "room_priorities", label: "Rooms to prioritise", description: "Select any rooms that need particular attention.", type: "multiple_selection", required: false, options: ["Kitchen", "Bathroom", "Bedrooms", "Living areas"] },
      { key: "additional_requirements", label: "Additional requirements", description: "Tell the provider about access, supplies or other relevant details.", type: "text", required: false, maxLength: 1000 },
      { key: "pets", label: "Are there pets at the property?", description: "This helps the provider prepare for the visit.", type: "yes_no", required: true },
      { key: "photos", label: "Add photos (optional)", description: "Photos help explain any areas that need special attention.", type: "file_upload", required: false, maxFiles: 5 },
    ];
  }

  if (family === "furniture") {
    return [
      { key: "furniture_type", label: "Furniture type", description: `Select the closest type for ${serviceName.toLowerCase()}.`, type: "single_selection", required: true, options: ["Bed", "Wardrobe", "Table", "Desk", "Other flat-pack furniture"] },
      { key: "quantity", label: "Number of items", description: "Number of furniture items to assemble.", type: "number", required: true, min: 1, max: 50 },
      { key: "product_dimensions", label: "Product dimensions or model", description: "Add the product model or approximate dimensions if known.", type: "text", required: false, maxLength: 500 },
      { key: "wall_mounting", label: "Does this require wall mounting?", description: "Wall mounting is only included when selected and suitable.", type: "yes_no", required: true },
      { key: "product_photos", label: "Add product photos (optional)", description: "A photo of the boxes or product listing can help with preparation.", type: "file_upload", required: false, maxFiles: 5 },
    ];
  }

  return [
    { key: "repair_type", label: "What do you need help with?", description: `Describe the issue or installation for ${serviceName.toLowerCase()}.`, type: "text", required: true, maxLength: 1000 },
    { key: "quantity", label: "Number of items or fixtures", description: "Number of separate items involved.", type: "number", required: true, min: 1, max: 50 },
    { key: "hours", label: "Estimated hours", description: "Choose the closest estimate; the provider will confirm the scope before work.", type: "number", required: true, min: 1, max: 12 },
    { key: "wall_mounting", label: "Does this require wall mounting?", description: "Tell the provider if an item needs to be attached to a wall.", type: "yes_no", required: false },
    { key: "photos", label: "Add photos (optional)", description: "Photos can help the provider understand the task.", type: "file_upload", required: false, maxFiles: 5 },
  ];
}

async function upsert(Model, filter, values) {
  return Model.findOneAndUpdate(
    filter,
    { $set: values },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
}

function stableObjectId(key) {
  return new mongoose.Types.ObjectId(
    createHash("sha256").update(`homix-demo:${key}`).digest("hex").slice(0, 24),
  );
}

function dateOffset(days, hour = 10) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, 0, 0, 0);
  return date;
}

async function upsertUser({ email, displayName, phone, role, adminRole, passwordHash }) {
  const values = {
    email,
    displayName,
    phone,
    passwordHash,
    role,
    ...(adminRole ? { adminRole } : {}),
    status: "active",
    emailVerifiedAt: new Date(),
    phoneVerifiedAt: new Date(),
    mustResetPassword: false,
  };
  const existing = await User.findOne({ email }).select("+passwordHash");
  if (existing) {
    if (existing.role !== role) {
      throw new Error(`Demo account ${email} already exists with a different role`);
    }
    Object.assign(existing, values);
    await existing.save();
    return existing;
  }
  return User.create(values);
}

async function createEstimateAndBooking({
  key,
  status,
  customer,
  provider,
  service,
  serviceCategory,
  admin,
  postcode,
  town,
  addressLine1,
  startAt,
  answers,
  statuses,
}) {
  const [rule, questions, addons] = await Promise.all([
    PricingRule.findOne({ service: service._id, isActive: true }).sort({ version: -1 }).lean(),
    ServiceQuestion.find({ service: service._id, isActive: true }).sort({ sortOrder: 1 }).lean(),
    ServiceAddon.find({ service: service._id, isActive: true }).lean(),
  ]);
  if (!rule) throw new Error(`Missing active pricing rule for ${service.slug}`);

  const estimateResult = calculateEstimate({
    rule,
    questions,
    addons,
    answers,
    selectedAddons: {},
    userId: customer._id.toString(),
  });
  if (estimateResult.requiresQuote || estimateResult.total === null) {
    throw new Error(`Demo booking service ${service.slug} must have a fixed estimate`);
  }

  const expiresAt = new Date("2099-12-31T23:59:59.000Z");
  const pricingEstimate = await upsert(PricingEstimate, { _id: stableObjectId(`${key}:pricing`) }, {
    service: service._id,
    customer: customer._id,
    pricingRuleVersion: rule.version,
    currency: "GBP",
    pricingModel: rule.pricingModel,
    breakdown: estimateResult,
    answers,
    postcode,
    requiresQuote: false,
    expiresAt,
  });
  const bookingEstimate = await upsert(BookingEstimate, { sourceEstimate: pricingEstimate._id }, {
    sourceEstimate: pricingEstimate._id,
    customer: customer._id,
    service: service._id,
    category: serviceCategory._id,
    serviceName: service.name,
    pricingRuleVersion: rule.version,
    pricingModel: rule.pricingModel,
    answers,
    breakdown: estimateResult,
    currency: "GBP",
    totalPence: estimateResult.total,
    durationMinutes: service.estimatedDurationMinutes,
    postcode,
    expiresAt,
  });

  const endAt = new Date(startAt.getTime() + service.estimatedDurationMinutes * 60_000);
  const booking = await upsert(Booking, { customer: customer._id, idempotencyKey: key }, {
    customer: customer._id,
    provider: provider?._id,
    service: service._id,
    category: serviceCategory._id,
    bookingEstimate: bookingEstimate._id,
    idempotencyKey: key,
    status,
    paymentStatus: "not_required",
    timezone: "Europe/London",
    startAt,
    endAt,
    durationMinutes: service.estimatedDurationMinutes,
    bufferMinutes: 30,
    currency: "GBP",
    totalPence: estimateResult.total,
    commissionPence: estimateResult.commission,
    providerEarningsPence: estimateResult.providerPayout,
    cancellationPolicyVersion: 1,
    ...(status === "completed" ? {
      startedAt: startAt,
      completedAt: endAt,
      completionSubmittedAt: endAt,
      providerCompletionNotes: "Development demo record; no payment was collected.",
    } : {}),
  });

  await upsert(BookingAddress, { booking: booking._id }, {
    booking: booking._id,
    label: "Development demo address",
    addressLine1,
    town,
    postcode,
  });

  const historyEnd = status === "completed" || status === "disputed" ? endAt : new Date();
  for (const [index, toStatus] of statuses.entries()) {
    const occurredAt = status === "completed" || status === "disputed"
      ? new Date(startAt.getTime() + ((endAt.getTime() - startAt.getTime()) * index) / Math.max(1, statuses.length - 1))
      : new Date(historyEnd.getTime() - (statuses.length - index) * 60_000);
    const providerAction = ["provider_on_the_way", "arrived", "in_progress", "awaiting_customer_approval", "completed"].includes(toStatus);
    const actor = toStatus === "disputed" ? customer : providerAction ? provider : admin;
    await upsert(BookingStatusHistory, { _id: stableObjectId(`${key}:status:${index}`) }, {
      booking: booking._id,
      fromStatus: index === 0 ? null : statuses[index - 1],
      toStatus,
      actor: actor._id,
      actorRole: actor.role,
      reason: "Development demo record.",
      occurredAt,
    });
  }

  if (provider && status === "provider_assigned") {
    await BookingSchedule.deleteMany({ booking: booking._id });
    const intervalMs = 15 * 60_000;
    const lockUntil = endAt.getTime() + booking.bufferMinutes * 60_000;
    for (let timestamp = Math.floor(startAt.getTime() / intervalMs) * intervalMs; timestamp < lockUntil; timestamp += intervalMs) {
      await upsert(BookingSchedule, {
        provider: provider._id,
        bucketStartAt: new Date(timestamp),
      }, {
        provider: provider._id,
        booking: booking._id,
        bucketStartAt: new Date(timestamp),
      });
    }
  }

  return booking;
}

export async function seedDemoData({ password }) {
  if (mongoose.connection.readyState !== 1) {
    throw new Error("Connect to the staging or local development database before seeding demo data");
  }
  if (typeof password !== "string" || password.length < 12) {
    throw new Error("A demo password of at least 12 characters is required");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const users = {};
  users.customer = await upsertUser({
    email: "demo.customer@homix.test",
    displayName: "Aisha Demo",
    phone: "+447700900001",
    role: "customer",
    passwordHash,
  });
  users.providerCleaning = await upsertUser({
    email: "demo.provider.cleaning@homix.test",
    displayName: "North Star Cleaning Demo",
    phone: "+447700900002",
    role: "provider",
    passwordHash,
  });
  users.providerHandyman = await upsertUser({
    email: "demo.provider.handyman@homix.test",
    displayName: "Manchester Home Fix Demo",
    phone: "+447700900003",
    role: "provider",
    passwordHash,
  });
  users.providerAssembly = await upsertUser({
    email: "demo.provider.assembly@homix.test",
    displayName: "Flatpack Helpers Demo",
    phone: "+447700900004",
    role: "provider",
    passwordHash,
  });
  users.admin = await upsertUser({
    email: "demo.admin@homix.test",
    displayName: "Homix Demo Operations",
    phone: "+447700900005",
    role: "admin",
    adminRole: "operations",
    passwordHash,
  });

  const categories = new Map();
  for (const definition of categoryDefinitions) {
    categories.set(
      definition.slug,
      await upsert(ServiceCategory, { slug: definition.slug }, {
        ...definition,
        isActive: true,
      }),
    );
  }

  const services = new Map();
  for (const definition of serviceDefinitions) {
    const category = categories.get(definition.category);
    const service = await upsert(Service, {
      category: category._id,
      slug: definition.slug,
    }, {
      category: category._id,
      name: definition.name,
      slug: definition.slug,
      description: definition.description,
      estimatedDurationMinutes: definition.duration,
      requiredQualifications: [],
      requiresInsurance: false,
      isActive: true,
      publishedAt: new Date(),
    });
    services.set(definition.slug, service);

    const questions = questionDefinitions(definition.family, definition.name);
    for (const [questionIndex, question] of questions.entries()) {
      await upsert(ServiceQuestion, { service: service._id, key: question.key }, {
        ...question,
        service: service._id,
        sortOrder: questionIndex,
        isActive: true,
      });
    }
    await ServiceQuestion.updateMany(
      { service: service._id, key: { $nin: questions.map(({ key }) => key) } },
      { $set: { isActive: false } },
    );

    for (const [addonIndex, addon] of definition.addons.entries()) {
      await upsert(ServiceAddon, { service: service._id, name: addon.name }, {
        ...addon,
        service: service._id,
        description: addon.description,
        pricingType: addon.pricingType ?? "fixed",
        maxQuantity: addon.maxQuantity ?? 1,
        isActive: true,
        sortOrder: addonIndex,
      });
    }

    const commissionBps = definition.category === "handyman" ? 1700 : definition.category === "cleaning" ? 1500 : 1600;
    const pricing = definition.pricing;
    const pricingRule = await upsert(PricingRule, { service: service._id, version: 1 }, {
      service: service._id,
      version: 1,
      pricingModel: definition.family === "handyman" ? "hourly" : "fixed",
      baseAmount: pricing.baseAmount ?? 0,
      ...(pricing.hourlyRate ? { hourlyRate: pricing.hourlyRate, quantityQuestionKey: "hours" } : {}),
      ...(pricing.unitAmount ? { quantityQuestionKey: "quantity", unitAmount: pricing.unitAmount } : {}),
      ...(pricing.bands ? {
        propertySizeQuestionKey: "property_size",
        sizeBands: pricing.bands.map((amount, bandIndex) => ({
          ...(bandIndex < pricing.bands.length - 1 ? { max: [50, 100, 150][bandIndex] } : {}),
          amount,
          label: ["Up to 50 sqm", "51–100 sqm", "101–150 sqm", "Over 150 sqm"][bandIndex],
        })),
      } : {}),
      minimumCharge: pricing.minimum ?? 0,
      quantityDiscounts: [],
      commissionBps,
      taxBps: 0,
      fees: [],
      isActive: true,
      effectiveFrom: new Date(),
    });
    for (const postcode of serviceAreas) {
      await upsert(ServiceArea, { service: service._id, postcode }, {
        service: service._id,
        postcode,
        isActive: true,
      });
    }

  }

  const providerProfiles = [
    {
      user: users.providerCleaning,
      businessName: "North Star Cleaning Demo",
      services: ["Cleaning"],
      skills: ["Regular cleaning", "Deep cleaning", "End of tenancy cleaning"],
      experienceYears: 5,
      preferredDays: [1, 2, 3, 4, 5, 6],
    },
    {
      user: users.providerHandyman,
      businessName: "Manchester Home Fix Demo",
      services: ["Handyman"],
      skills: ["TV mounting", "Shelf installation", "Door repairs"],
      experienceYears: 7,
      preferredDays: [1, 2, 3, 4, 5],
    },
    {
      user: users.providerAssembly,
      businessName: "Flatpack Helpers Demo",
      services: ["Furniture Assembly"],
      skills: ["Bed assembly", "Wardrobe assembly", "Flat-pack furniture"],
      experienceYears: 4,
      preferredDays: [1, 2, 3, 4, 5, 6],
    },
  ];

  for (const profile of providerProfiles) {
    await upsert(ProviderProfile, { user: profile.user._id }, {
      user: profile.user._id,
      businessName: profile.businessName,
      services: profile.services,
      servicePostcodes: serviceAreas,
      homePostcode: "M1 1AE",
      travelRadiusMiles: 15,
      experienceYears: profile.experienceYears,
      skills: profile.skills,
      qualifications: [],
      availabilityPreferences: {
        preferredDays: profile.preferredDays,
        preferredStartTime: "09:00",
        preferredEndTime: "17:00",
      },
      identityVerificationStatus: "approved",
      rightToWorkStatus: "not_required",
      approvedAt: new Date(),
      approvedBy: users.admin._id,
      lastReviewNote: "Fictional local development demo profile; not a real verification decision.",
      averageRating: profile.user._id.equals(users.providerAssembly._id) ? 5 : 0,
      ratingCount: profile.user._id.equals(users.providerAssembly._id) ? 1 : 0,
      completedJobs: profile.user._id.equals(users.providerAssembly._id) ? 1 : 0,
      acceptedOffers: 1,
      declinedOffers: 0,
      payoutOnboardingStatus: "not_started",
      profileCompletion: 100,
      onboardingSubmittedAt: new Date(),
    });

    await upsert(ProviderDocument, {
      provider: profile.user._id,
      kind: "identity",
    }, {
      provider: profile.user._id,
      kind: "identity",
      storageKey: `staging/demo/${profile.user._id}/identity.pdf`,
      originalName: "fictional-identity-document.pdf",
      contentType: "application/pdf",
      size: 100,
      reviewStatus: "approved",
      reviewedAt: new Date(),
      reviewNote: "Fictional staging/demo verification fixture.",
    });

    await upsert(ProviderAvailability, { provider: profile.user._id }, {
      provider: profile.user._id,
      timezone: "Europe/London",
      isOnline: true,
      weeklyWindows: profile.preferredDays.map((dayOfWeek) => ({
        dayOfWeek,
        startTime: "09:00",
        endTime: "17:00",
        breaks: [{ startTime: "13:00", endTime: "13:30" }],
      })),
      dateOverrides: [],
    });
  }

  await upsert(CustomerProfile, { user: users.customer._id }, {
    user: users.customer._id,
    firstName: "Aisha",
    lastName: "Demo",
    marketingConsent: false,
    favoriteServices: [services.get("regular-cleaning")._id],
    favoriteProviders: [users.providerCleaning._id],
  });
  const savedAddress = await upsert(Address, { user: users.customer._id, label: "Demo home" }, {
    user: users.customer._id,
    label: "Demo home",
    addressLine1: "10 Demo Street",
    addressLine2: "Flat 2",
    town: "Manchester",
    postcode: "M1 1AE",
    isDefault: true,
  });

  await BookingPolicy.findOneAndUpdate({ _id: "default" }, { $setOnInsert: {
    _id: "default",
    timezone: "Europe/London",
    slotIntervalMinutes: 30,
    bufferMinutes: 30,
    minimumNoticeHours: 24,
    bookingWindowDays: 90,
    paymentRequirement: "none",
    paymentHoldMinutes: 30,
    cancellationRules: {
      customer: { lateRefundOutcome: "manual_review" },
      provider: { lateRefundOutcome: "manual_review" },
      admin: { lateRefundOutcome: "manual_review" },
    },
    version: 1,
    updatedBy: users.admin._id,
  } }, { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true });

  const cleaningCategory = categories.get("cleaning");
  const furnitureCategory = categories.get("furniture-assembly");
  const handymanCategory = categories.get("handyman");
  const upcoming = await createEstimateAndBooking({
    key: "demo-upcoming-cleaning",
    status: "provider_assigned",
    customer: users.customer,
    provider: users.providerCleaning,
    service: services.get("regular-cleaning"),
    serviceCategory: cleaningCategory,
    admin: users.admin,
    postcode: savedAddress.postcode,
    town: savedAddress.town,
    addressLine1: savedAddress.addressLine1,
    startAt: dateOffset(4),
    answers: {
      property_type: "Flat",
      bedrooms: 2,
      bathrooms: 1,
      property_size: 75,
      cleaning_condition: "Well maintained",
      room_priorities: ["Kitchen", "Bathroom"],
      additional_requirements: "Please use the rear entrance.",
      pets: false,
    },
    statuses: ["confirmed", "provider_assigned"],
  });
  const completed = await createEstimateAndBooking({
    key: "demo-completed-bed-assembly",
    status: "completed",
    customer: users.customer,
    provider: users.providerAssembly,
    service: services.get("bed-assembly"),
    serviceCategory: furnitureCategory,
    admin: users.admin,
    postcode: savedAddress.postcode,
    town: savedAddress.town,
    addressLine1: savedAddress.addressLine1,
    startAt: dateOffset(-4),
    answers: {
      furniture_type: "Bed",
      quantity: 1,
      product_dimensions: "Double bed frame, development sample",
      wall_mounting: false,
    },
    statuses: ["confirmed", "searching_provider", "provider_assigned", "provider_on_the_way", "arrived", "in_progress", "awaiting_customer_approval", "completed"],
  });
  const disputed = await createEstimateAndBooking({
    key: "demo-disputed-tv-mounting",
    status: "disputed",
    customer: users.customer,
    provider: users.providerHandyman,
    service: services.get("tv-mounting"),
    serviceCategory: handymanCategory,
    admin: users.admin,
    postcode: savedAddress.postcode,
    town: savedAddress.town,
    addressLine1: savedAddress.addressLine1,
    startAt: dateOffset(-2),
    answers: {
      repair_type: "Mount a customer-supplied television bracket.",
      quantity: 1,
      hours: 2,
      wall_mounting: true,
    },
    statuses: ["confirmed", "searching_provider", "provider_assigned", "provider_on_the_way", "arrived", "in_progress", "disputed"],
  });

  await upsert(Review, { booking: completed._id }, {
    booking: completed._id,
    customer: users.customer._id,
    provider: users.providerAssembly._id,
    service: completed.service,
    providerRating: 5,
    serviceRating: 5,
    feedback: "Clear communication and careful assembly. Development demo review.",
    status: "published",
    verifiedBooking: true,
  });
  await upsert(BookingDispute, { booking: disputed._id }, {
    booking: disputed._id,
    initiatedBy: users.customer._id,
    initiatorRole: "customer",
    complaint: "The demo customer has asked for clarification about the completed mounting work.",
    customerEvidence: [],
    providerResponse: "The provider has added a development-only response for the demo workflow.",
    providerEvidence: [],
    status: "under_review",
  });

  await upsert(SupportTicket, { _id: stableObjectId("customer-support") }, {
    requester: users.customer._id,
    requesterRole: "customer",
    booking: upcoming._id,
    subject: "[DEMO] Access instructions for my cleaning booking",
    priority: "normal",
    status: "in_progress",
    assignee: users.admin._id,
    messages: [
      { author: users.customer._id, authorRole: "customer", body: "Please confirm that the rear entrance note is visible to the provider.", internal: false },
      { author: users.admin._id, authorRole: "admin", body: "The note is attached to the development demo booking.", internal: false },
    ],
  });
  await upsert(SupportTicket, { _id: stableObjectId("provider-support") }, {
    requester: users.providerCleaning._id,
    requesterRole: "provider",
    booking: upcoming._id,
    subject: "[DEMO] Preparing for an upcoming cleaning job",
    priority: "low",
    status: "open",
    messages: [
      { author: users.providerCleaning._id, authorRole: "provider", body: "This is a development-only provider support example.", internal: false },
    ],
  });

  const cmsItems = [
    { kind: "banner", slug: "demo-homepage-banner", title: "A little help goes a long way", body: "Book trusted local help for cleaning, repairs and furniture assembly across Greater Manchester.", sortOrder: 0, isPublished: true },
    { kind: "about", slug: "demo-about-homix", title: "About Homix", body: "Homix is a development demo for a managed home-services marketplace connecting customers with independent local service providers.", sortOrder: 0, isPublished: true },
    { kind: "contact", slug: "demo-contact", title: "Contact Homix", body: "Development contact placeholder: support@homix.test. Replace this with a monitored business contact before launch.", sortOrder: 0, isPublished: true },
    { kind: "landing_page", slug: "demo-cleaning", title: "Home cleaning", body: "Choose regular, deep, end-of-tenancy, kitchen or bathroom cleaning. Service scope and development pricing are shown before booking.", sortOrder: 1, isPublished: true },
    { kind: "landing_page", slug: "demo-handyman", title: "Handyman services", body: "Find help with TV mounting, shelves, door repairs and minor household tasks. Regulated work is excluded unless performed by an appropriately qualified provider.", sortOrder: 2, isPublished: true },
    { kind: "landing_page", slug: "demo-furniture-assembly", title: "Furniture assembly", body: "Book local help for beds, wardrobes, tables, desks and common flat-pack furniture.", sortOrder: 3, isPublished: true },
    { kind: "faq", slug: "demo-faq-pricing", title: "How is my price calculated?", body: "The server calculates an estimate from the selected service, answers and add-ons. Seed prices are illustrative development values and are not approved launch prices.", sortOrder: 1, isPublished: true },
    { kind: "faq", slug: "demo-faq-providers", title: "Who will do the work?", body: "Services are provided by independent providers. Provider matching depends on service eligibility, location and availability.", sortOrder: 2, isPublished: true },
    { kind: "faq", slug: "demo-faq-changes", title: "What if the scope changes?", body: "Additional work or charges must be explained and approved before they are added to a booking.", sortOrder: 3, isPublished: true },
    { kind: "policy", slug: "demo-terms-draft", title: "Terms of service (draft)", body: "DEVELOPMENT DRAFT ONLY. Replace with terms reviewed for the operating model and applicable UK consumer requirements before publishing in production.", sortOrder: 1, isPublished: false },
    { kind: "policy", slug: "demo-cancellation-draft", title: "Cancellation policy (draft)", body: "DEVELOPMENT DRAFT ONLY. Cancellation and refund outcomes are configured in the booking policy. Obtain appropriate UK consumer-law review before production use.", sortOrder: 2, isPublished: false },
    { kind: "policy", slug: "demo-privacy-draft", title: "Privacy information (draft)", body: "DEVELOPMENT DRAFT ONLY. Document actual data collection, processors, retention and user rights before production use.", sortOrder: 3, isPublished: false },
  ];
  for (const item of cmsItems) {
    await upsert(ContentItem, { kind: item.kind, slug: item.slug }, {
      ...item,
      metadata: { developmentSeed: true },
      createdBy: users.admin._id,
      updatedBy: users.admin._id,
    });
  }

  await ProviderProfile.updateOne(
    { user: users.providerAssembly._id },
    { $set: { averageRating: 5, ratingCount: 1, completedJobs: 1 } },
  );
  await Service.updateOne(
    { _id: completed.service },
    { $set: { averageRating: 5, ratingCount: 1 } },
  );

  return {
    categories: categories.size,
    services: services.size,
    questions: await ServiceQuestion.countDocuments({ service: { $in: [...services.values()].map(({ _id }) => _id) }, isActive: true }),
    addOns: await ServiceAddon.countDocuments({ service: { $in: [...services.values()].map(({ _id }) => _id) }, isActive: true }),
    serviceAreas: serviceAreas.length * services.size,
    demoUsers: Object.keys(users).length,
    bookings: 3,
    reviews: 1,
    supportTickets: 2,
    disputes: 1,
    cmsItems: cmsItems.length,
    financialRecords: 0,
  };
}

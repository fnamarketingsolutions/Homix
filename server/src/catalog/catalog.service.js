import mongoose from "mongoose";
import { PricingEstimate } from "./models/pricing-estimate.model.js";
import { PricingRule } from "./models/pricing-rule.model.js";
import { Service } from "./models/service.model.js";
import { ServiceAddon } from "./models/service-addon.model.js";
import { ServiceArea } from "./models/service-area.model.js";
import { ServiceCategory } from "./models/service-category.model.js";
import { ServiceQuestion } from "./models/service-question.model.js";
import { calculateEstimate } from "./pricing.engine.js";
import { HttpError } from "../utils/http-error.js";

function assertObjectId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(400, `Invalid ${label} identifier`);
}

function asPlain(document) {
  return document?.toObject ? document.toObject() : document;
}

async function findService(serviceKey, { activeOnly = false } = {}) {
  const filter = mongoose.isValidObjectId(serviceKey)
    ? { _id: serviceKey }
    : { slug: serviceKey };
  if (activeOnly) filter.isActive = true;
  const service = await Service.findOne(filter).populate("category", "name slug isActive");
  if (!service || (activeOnly && !service.category?.isActive)) {
    throw new HttpError(404, "Service not found");
  }
  return service;
}

async function currentPricingRule(serviceId) {
  const rule = await PricingRule.findOne({ service: serviceId, isActive: true })
    .sort({ version: -1 })
    .lean();
  if (!rule) throw new HttpError(409, "Service pricing is not configured");
  return rule;
}

async function hasMatchingServiceArea(serviceId, postcode) {
  const normalized = postcode.toUpperCase().replace(/\s+/g, " ").trim();
  const outward = normalized.split(" ")[0];
  return ServiceArea.exists({
    service: serviceId,
    isActive: true,
    postcode: { $in: [normalized, outward] },
  });
}

function cleanService(service) {
  const result = asPlain(service);
  if (result.category && typeof result.category === "object") {
    result.category = {
      id: result.category._id?.toString(),
      name: result.category.name,
      slug: result.category.slug,
    };
  }
  return result;
}

export async function listPublicCategories() {
  const categories = await ServiceCategory.find({ isActive: true })
    .sort({ sortOrder: 1, name: 1 })
    .lean();
  if (!categories.length) return [];

  const counts = await Service.aggregate([
    { $match: { isActive: true, category: { $in: categories.map((item) => item._id) } } },
    { $group: { _id: "$category", count: { $sum: 1 } } },
  ]);
  const countById = new Map(counts.map((item) => [item._id.toString(), item.count]));
  return categories.map((category) => ({
    ...category,
    serviceCount: countById.get(category._id.toString()) ?? 0,
  }));
}

export async function listAdminCategories(query) {
  const filter = {};
  if (query.q) filter.name = new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  if (query.includeInactive !== "true") filter.isActive = true;
  const skip = (query.page - 1) * query.limit;
  const [categories, total] = await Promise.all([
    ServiceCategory.find(filter).sort({ sortOrder: 1, name: 1 }).skip(skip).limit(query.limit).lean(),
    ServiceCategory.countDocuments(filter),
  ]);
  return {
    items: categories,
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
  };
}

export async function createCategory(input) {
  try {
    return await ServiceCategory.create(input);
  } catch (error) {
    if (error?.code === 11000) throw new HttpError(409, "A category with this slug already exists");
    throw error;
  }
}

export async function updateCategory(id, input) {
  assertObjectId(id, "category");
  try {
    const category = await ServiceCategory.findByIdAndUpdate(
      id,
      { $set: input },
      { new: true, runValidators: true },
    );
    if (!category) throw new HttpError(404, "Category not found");
    return category;
  } catch (error) {
    if (error?.code === 11000) throw new HttpError(409, "A category with this slug already exists");
    throw error;
  }
}

export async function listAdminServices(query) {
  const filter = {};
  if (query.q) filter.name = new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  if (query.includeInactive !== "true") filter.isActive = true;
  const skip = (query.page - 1) * query.limit;
  const [services, total] = await Promise.all([
    Service.find(filter)
      .populate("category", "name slug")
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean(),
    Service.countDocuments(filter),
  ]);
  return {
    items: services,
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
  };
}

export async function createService(input) {
  assertObjectId(input.category, "category");
  if (!(await ServiceCategory.exists({ _id: input.category }))) {
    throw new HttpError(404, "Category not found");
  }
  if (input.isActive) throw new HttpError(409, "Configure pricing and service areas before publishing");
  try {
    return await Service.create(input);
  } catch (error) {
    if (error?.code === 11000) throw new HttpError(409, "A service with this category and slug already exists");
    throw error;
  }
}

export async function updateService(id, input) {
  assertObjectId(id, "service");
  const service = await Service.findById(id);
  if (!service) throw new HttpError(404, "Service not found");

  if (input.category) {
    assertObjectId(input.category, "category");
    if (!(await ServiceCategory.exists({ _id: input.category }))) {
      throw new HttpError(404, "Category not found");
    }
  }

  if (input.isActive === true && !service.isActive) {
    const categoryId = input.category ?? service.category;
    const category = await ServiceCategory.exists({ _id: categoryId, isActive: true });
    const [rule, serviceArea] = await Promise.all([
      PricingRule.exists({ service: service._id, isActive: true }),
      ServiceArea.exists({ service: service._id, isActive: true }),
    ]);
    if (!category || !rule || !serviceArea) {
      throw new HttpError(
        409,
        "Activate the category, configure pricing and add supported postcodes before publishing",
      );
    }
    input.publishedAt = new Date();
  }
  if (input.isActive === false) input.publishedAt = undefined;

  Object.assign(service, input);
  try {
    await service.save();
    return service;
  } catch (error) {
    if (error?.code === 11000) throw new HttpError(409, "A service with this category and slug already exists");
    throw error;
  }
}

export async function listServiceQuestions(serviceKey, { activeOnly = false } = {}) {
  const service = await findService(serviceKey, { activeOnly });
  const filter = { service: service._id };
  if (activeOnly) filter.isActive = true;
  const questions = await ServiceQuestion.find(filter).sort({ sortOrder: 1, createdAt: 1 }).lean();
  return { service: cleanService(service), items: questions };
}

export async function createServiceQuestion(serviceId, input) {
  assertObjectId(serviceId, "service");
  if (!(await Service.exists({ _id: serviceId }))) throw new HttpError(404, "Service not found");
  try {
    return await ServiceQuestion.create({ ...input, service: serviceId });
  } catch (error) {
    if (error?.code === 11000) throw new HttpError(409, "A question with this key already exists");
    throw error;
  }
}

export async function updateServiceQuestion(serviceId, questionId, input) {
  assertObjectId(serviceId, "service");
  assertObjectId(questionId, "question");
  const question = await ServiceQuestion.findOneAndUpdate(
    { _id: questionId, service: serviceId },
    { $set: input },
    { new: true, runValidators: true },
  );
  if (!question) throw new HttpError(404, "Question not found");
  return question;
}

export async function deleteServiceQuestion(serviceId, questionId) {
  assertObjectId(serviceId, "service");
  assertObjectId(questionId, "question");
  const result = await ServiceQuestion.deleteOne({ _id: questionId, service: serviceId });
  if (!result.deletedCount) throw new HttpError(404, "Question not found");
}

export async function listServiceAddons(serviceKey, { activeOnly = false } = {}) {
  const service = await findService(serviceKey, { activeOnly });
  const filter = { service: service._id };
  if (activeOnly) filter.isActive = true;
  return {
    service: cleanService(service),
    items: await ServiceAddon.find(filter).sort({ sortOrder: 1, name: 1 }).lean(),
  };
}

export async function createServiceAddon(serviceId, input) {
  assertObjectId(serviceId, "service");
  if (!(await Service.exists({ _id: serviceId }))) throw new HttpError(404, "Service not found");
  return ServiceAddon.create({ ...input, service: serviceId });
}

export async function updateServiceAddon(serviceId, addonId, input) {
  assertObjectId(serviceId, "service");
  assertObjectId(addonId, "add-on");
  const addon = await ServiceAddon.findOne({ _id: addonId, service: serviceId });
  if (!addon) throw new HttpError(404, "Add-on not found");
  Object.assign(addon, input);
  if (addon.pricingType === "fixed") {
    if (input.pricingType === "fixed" && input.maxQuantity === undefined) {
      addon.maxQuantity = 1;
    } else if (addon.maxQuantity !== 1) {
      throw new HttpError(400, "Fixed add-ons must have maxQuantity 1");
    }
  }
  await addon.save();
  return addon;
}

export async function deleteServiceAddon(serviceId, addonId) {
  assertObjectId(serviceId, "service");
  assertObjectId(addonId, "add-on");
  const result = await ServiceAddon.deleteOne({ _id: addonId, service: serviceId });
  if (!result.deletedCount) throw new HttpError(404, "Add-on not found");
}

export async function getPricingRule(serviceKey, { activeOnly = false } = {}) {
  const service = await findService(serviceKey, { activeOnly });
  if (!activeOnly && !(await Service.exists({ _id: service._id }))) {
    throw new HttpError(404, "Service not found");
  }
  const rule = await PricingRule.findOne({ service: service._id, isActive: true })
    .sort({ version: -1 })
    .lean();
  if (!rule) {
    if (activeOnly) throw new HttpError(404, "Service not found");
    return { service: cleanService(service), rule: null };
  }
  return { service: cleanService(service), rule };
}

export async function createPricingRule(serviceId, input) {
  assertObjectId(serviceId, "service");
  if (!(await Service.exists({ _id: serviceId }))) throw new HttpError(404, "Service not found");

  const questions = await ServiceQuestion.find({
    service: serviceId,
    isActive: true,
  }).select("key type").lean();
  for (const [key, label] of [
    [input.quantityQuestionKey, "quantity"],
    [input.propertySizeQuestionKey, "property size"],
  ].filter(([key]) => key)) {
    const question = questions.find((item) => item.key === key);
    if (!question) {
      throw new HttpError(400, `Pricing question "${key}" must be configured and active for this service`);
    }
    if (question.type !== "number") {
      throw new HttpError(400, `Pricing ${label} question "${key}" must use the number type`);
    }
  }

  const latest = await PricingRule.findOne({ service: serviceId })
    .sort({ version: -1 })
    .select("version")
    .lean();
  const version = (latest?.version ?? 0) + 1;
  await PricingRule.updateMany({ service: serviceId, isActive: true }, { $set: { isActive: false } });
  try {
    const rule = await PricingRule.create({ ...input, service: serviceId, version, isActive: true });
    return rule;
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(409, "Pricing was changed concurrently; reload and retry");
    }
    throw error;
  }
}

export async function listServiceAreas(serviceId) {
  assertObjectId(serviceId, "service");
  if (!(await Service.exists({ _id: serviceId }))) throw new HttpError(404, "Service not found");
  return ServiceArea.find({ service: serviceId }).sort({ postcode: 1 }).lean();
}

export async function replaceServiceAreas(serviceId, areas) {
  assertObjectId(serviceId, "service");
  if (!(await Service.exists({ _id: serviceId }))) throw new HttpError(404, "Service not found");
  await ServiceArea.deleteMany({ service: serviceId });
  try {
    if (areas.length) await ServiceArea.insertMany(areas.map((area) => ({ ...area, service: serviceId })));
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(409, "Duplicate postcode in service area");
    }
    throw error;
  }
  return listServiceAreas(serviceId);
}

export async function checkServiceAvailability(serviceKey, postcode) {
  const service = await findService(serviceKey, { activeOnly: true });
  const available = Boolean(await hasMatchingServiceArea(service._id, postcode));
  return { service: cleanService(service), postcode, available };
}

export async function listPublicServices({ categorySlug, page = 1, limit = 25 }) {
  const category = await ServiceCategory.findOne({ slug: categorySlug, isActive: true }).lean();
  if (!category) throw new HttpError(404, "Category not found");
  const filter = { category: category._id, isActive: true };
  const skip = (page - 1) * limit;
  const [services, total] = await Promise.all([
    Service.find(filter).sort({ name: 1 }).skip(skip).limit(limit).lean(),
    Service.countDocuments(filter),
  ]);
  const rules = await PricingRule.find({
    service: { $in: services.map((service) => service._id) },
    isActive: true,
  }).lean();
  const rulesByService = new Map(rules.map((rule) => [rule.service.toString(), rule]));
  return {
    category,
    items: services.map((service) => {
      const rule = rulesByService.get(service._id.toString());
      return {
        ...service,
        pricing: rule
          ? {
              model: rule.pricingModel,
              fromAmount:
                rule.pricingModel === "quote"
                  ? null
                  : Math.max(
                      rule.minimumCharge,
                      rule.pricingModel === "hourly"
                        ? rule.hourlyRate
                        : rule.baseAmount,
                    ),
              currency: "GBP",
            }
          : null,
      };
    }),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

export async function getPublicServiceDetail(serviceKey) {
  const service = await findService(serviceKey, { activeOnly: true });
  const [rule, questions, addons, areas] = await Promise.all([
    currentPricingRule(service._id),
    ServiceQuestion.find({ service: service._id, isActive: true }).sort({ sortOrder: 1, createdAt: 1 }).lean(),
    ServiceAddon.find({ service: service._id, isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    ServiceArea.find({ service: service._id, isActive: true }).select("postcode").lean(),
  ]);
  return {
    service: cleanService(service),
    questions,
    addons,
    pricing: {
      model: rule.pricingModel,
      minimumCharge: rule.minimumCharge,
      version: rule.version,
      currency: "GBP",
    },
    supportedPostcodes: areas.map((area) => area.postcode),
  };
}

export async function createCustomerEstimate(serviceKey, input, customerId) {
  const service = await findService(serviceKey, { activeOnly: true });
  if (!(await hasMatchingServiceArea(service._id, input.postcode))) {
    throw new HttpError(409, "This service is not currently available at the selected postcode");
  }
  const [rule, questions, addons] = await Promise.all([
    currentPricingRule(service._id),
    ServiceQuestion.find({ service: service._id, isActive: true }).sort({ sortOrder: 1 }).lean(),
    ServiceAddon.find({ service: service._id, isActive: true }).lean(),
  ]);
  const pricing = calculateEstimate({
    rule,
    questions,
    addons,
    answers: input.answers,
    selectedAddons: input.addons,
    userId: customerId.toString(),
  });
  const estimate = await PricingEstimate.create({
    service: service._id,
    customer: customerId,
    pricingRuleVersion: rule.version,
    currency: pricing.currency,
    pricingModel: pricing.pricingModel,
    breakdown: pricing,
    answers: input.answers,
    postcode: input.postcode,
    requiresQuote: pricing.requiresQuote,
    expiresAt: new Date(Date.now() + 30 * 60 * 1000),
  });
  return { estimateId: estimate._id.toString(), service: cleanService(service), ...pricing, expiresAt: estimate.expiresAt };
}

export function getServiceByKey(serviceKey, options) {
  return findService(serviceKey, options);
}

import mongoose from "mongoose";
import { connectToDatabase } from "../config/database.js";
import { ServiceCategory } from "../catalog/models/service-category.model.js";
import { Service } from "../catalog/models/service.model.js";
import { ServiceQuestion } from "../catalog/models/service-question.model.js";

const categoryDefinitions = [
  {
    name: "Cleaning",
    slug: "cleaning",
    description: "Thoughtful cleaning services for a home that feels fresh.",
    sortOrder: 1,
  },
  {
    name: "Handyman",
    slug: "handyman",
    description: "Reliable help with everyday home repairs and installations.",
    sortOrder: 2,
  },
  {
    name: "Furniture Assembly",
    slug: "furniture-assembly",
    description: "Local help putting your flat-pack furniture together.",
    sortOrder: 3,
  },
];

const cleaningQuestions = [
  { key: "property_type", label: "Property type", type: "single_selection", required: true, options: ["Flat", "House", "Other"] },
  { key: "bedrooms", label: "Bedrooms", type: "number", required: true, min: 0, max: 20 },
  { key: "bathrooms", label: "Bathrooms", type: "number", required: true, min: 0, max: 20 },
  { key: "property_size", label: "Property size (square metres)", type: "number", required: false, min: 1, max: 2000 },
  { key: "cleaning_condition", label: "Current cleaning condition", type: "single_selection", required: true, options: ["Well maintained", "Needs extra attention", "Heavily soiled"] },
  { key: "additional_requirements", label: "Additional requirements", type: "text", required: false, maxLength: 1000 },
  { key: "pets", label: "Are there pets at the property?", type: "yes_no", required: true },
  { key: "photos", label: "Add photos (optional)", type: "file_upload", required: false, maxFiles: 5 },
];

const furnitureQuestions = [
  { key: "furniture_type", label: "Furniture type", type: "single_selection", required: true, options: ["Bed", "Wardrobe", "Table", "Desk", "Other flat-pack furniture"] },
  { key: "quantity", label: "Number of items", type: "number", required: true, min: 1, max: 50 },
  { key: "product_dimensions", label: "Product dimensions or model", type: "text", required: false, maxLength: 500 },
  { key: "wall_mounting", label: "Does this require wall mounting?", type: "yes_no", required: true },
  { key: "product_photos", label: "Add product photos (optional)", type: "file_upload", required: false, maxFiles: 5 },
];

const handymanQuestions = [
  { key: "repair_type", label: "What do you need help with?", type: "text", required: true, maxLength: 1000 },
  { key: "quantity", label: "Number of items", type: "number", required: true, min: 1, max: 50 },
  { key: "wall_mounting", label: "Does this require wall mounting?", type: "yes_no", required: false },
  { key: "photos", label: "Add photos (optional)", type: "file_upload", required: false, maxFiles: 5 },
];

const serviceDefinitions = [
  { category: "cleaning", name: "Regular Cleaning", slug: "regular-cleaning", questions: cleaningQuestions },
  { category: "cleaning", name: "Deep Cleaning", slug: "deep-cleaning", questions: cleaningQuestions },
  { category: "cleaning", name: "End of Tenancy Cleaning", slug: "end-of-tenancy-cleaning", questions: cleaningQuestions },
  { category: "cleaning", name: "Kitchen Cleaning", slug: "kitchen-cleaning", questions: cleaningQuestions },
  { category: "cleaning", name: "Bathroom Cleaning", slug: "bathroom-cleaning", questions: cleaningQuestions },
  { category: "handyman", name: "Furniture Assembly", slug: "furniture-assembly", questions: furnitureQuestions },
  { category: "handyman", name: "TV Mounting", slug: "tv-mounting", questions: handymanQuestions },
  { category: "handyman", name: "Shelf Installation", slug: "shelf-installation", questions: handymanQuestions },
  { category: "handyman", name: "Door Repairs", slug: "door-repairs", questions: handymanQuestions },
  { category: "handyman", name: "Minor Household Repairs", slug: "minor-household-repairs", questions: handymanQuestions },
  { category: "furniture-assembly", name: "Bed Assembly", slug: "bed-assembly", questions: furnitureQuestions },
  { category: "furniture-assembly", name: "Wardrobe Assembly", slug: "wardrobe-assembly", questions: furnitureQuestions },
  { category: "furniture-assembly", name: "Table Assembly", slug: "table-assembly", questions: furnitureQuestions },
  { category: "furniture-assembly", name: "Desk Assembly", slug: "desk-assembly", questions: furnitureQuestions },
  { category: "furniture-assembly", name: "Flat-pack Furniture Assembly", slug: "flat-pack-furniture-assembly", questions: furnitureQuestions },
];

async function seedCatalog() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required to seed the service catalog");
  }
  await connectToDatabase();

  const categories = new Map();
  for (const definition of categoryDefinitions) {
    const category = await ServiceCategory.findOneAndUpdate(
      { slug: definition.slug },
      { $setOnInsert: { ...definition, isActive: true } },
      { new: true, upsert: true },
    );
    categories.set(category.slug, category);
  }

  let createdServices = 0;
  let createdQuestions = 0;
  for (const definition of serviceDefinitions) {
    const service = await Service.findOneAndUpdate(
      { category: categories.get(definition.category)._id, slug: definition.slug },
      {
        $setOnInsert: {
          category: categories.get(definition.category)._id,
          name: definition.name,
          slug: definition.slug,
          description: `${definition.name} from an independent local service professional.`,
          estimatedDurationMinutes: 60,
          isActive: false,
        },
      },
      { new: true, upsert: true, includeResultMetadata: true },
    );
    if (service.lastErrorObject?.updatedExisting === false) createdServices += 1;
    for (const [index, question] of definition.questions.entries()) {
      const result = await ServiceQuestion.updateOne(
        { service: service.value._id, key: question.key },
        {
          $setOnInsert: {
            ...question,
            service: service.value._id,
            sortOrder: index,
            isActive: true,
          },
        },
        { upsert: true },
      );
      if (result.upsertedCount) createdQuestions += 1;
    }
  }

  console.info(
    `Catalog seeded: ${categories.size} categories, ${createdServices} new services, ${createdQuestions} new questions. Services remain unpublished until pricing and service areas are configured.`,
  );
}

seedCatalog()
  .catch((error) => {
    console.error("Catalog seeding failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });

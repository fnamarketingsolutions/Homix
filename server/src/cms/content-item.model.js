import mongoose from "mongoose";

const contentItemSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: ["banner", "landing_page", "faq", "policy", "about", "contact", "promotion"],
      required: true,
      index: true,
    },
    slug: { type: String, required: true, trim: true, lowercase: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    body: { type: String, trim: true, maxlength: 20000, default: "" },
    isPublished: { type: Boolean, default: false, index: true },
    sortOrder: { type: Number, min: 0, max: 10000, default: 0 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false },
);

contentItemSchema.index({ kind: 1, slug: 1 }, { unique: true });

export const ContentItem = mongoose.models.ContentItem ?? mongoose.model("ContentItem", contentItemSchema);

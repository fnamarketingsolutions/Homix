import mongoose from "mongoose";

const serviceQuestionSchema = new mongoose.Schema(
  {
    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      required: true,
      index: true,
    },
    key: { type: String, required: true, trim: true, lowercase: true, maxlength: 80 },
    label: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    type: {
      type: String,
      required: true,
      enum: ["text", "number", "single_selection", "multiple_selection", "yes_no", "file_upload"],
    },
    required: { type: Boolean, default: false },
    options: [{ type: String, trim: true, maxlength: 100 }],
    min: { type: Number },
    max: { type: Number },
    minLength: { type: Number, min: 0, max: 2000 },
    maxLength: { type: Number, min: 1, max: 2000 },
    maxFiles: { type: Number, min: 1, max: 10, default: 5 },
    sortOrder: { type: Number, min: 0, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);

serviceQuestionSchema.index({ service: 1, key: 1 }, { unique: true });
serviceQuestionSchema.index({ service: 1, isActive: 1, sortOrder: 1 });

export const ServiceQuestion =
  mongoose.models.ServiceQuestion ??
  mongoose.model("ServiceQuestion", serviceQuestionSchema);

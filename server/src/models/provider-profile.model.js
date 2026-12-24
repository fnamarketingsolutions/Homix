import mongoose from "mongoose";
import { SERVICE_CATEGORIES } from "@homix/shared";

const qualificationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    issuer: { type: String, trim: true, maxlength: 120 },
    expiresAt: { type: Date },
    verificationStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    verifiedAt: { type: Date },
  },
  { _id: true },
);

const insuranceSchema = new mongoose.Schema(
  {
    provider: { type: String, trim: true, maxlength: 120 },
    policyNumber: { type: String, trim: true, maxlength: 100 },
    expiresAt: { type: Date },
    verificationStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
  },
  { _id: false },
);

const availabilityPreferenceSchema = new mongoose.Schema(
  {
    preferredDays: [{ type: Number, min: 0, max: 6 }],
    preferredStartTime: { type: String, default: "09:00" },
    preferredEndTime: { type: String, default: "17:00" },
  },
  { _id: false },
);

const providerProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },
    businessName: { type: String, trim: true, maxlength: 120 },
    profilePhotoUrl: { type: String, trim: true, maxlength: 2048 },
    services: [{ type: String, enum: SERVICE_CATEGORIES }],
    servicePostcodes: [{ type: String, uppercase: true, trim: true }],
    homePostcode: { type: String, uppercase: true, trim: true },
    travelRadiusMiles: { type: Number, min: 1, max: 100, default: 10 },
    experienceYears: { type: Number, min: 0, max: 80 },
    skills: [{ type: String, trim: true, maxlength: 80 }],
    qualifications: [qualificationSchema],
    insurance: insuranceSchema,
    availabilityPreferences: { type: availabilityPreferenceSchema, default: () => ({}) },
    identityVerificationStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    rightToWorkStatus: {
      type: String,
      enum: ["not_required", "pending", "approved", "rejected"],
      default: "pending",
    },
    approvedAt: { type: Date },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    lastReviewNote: { type: String, trim: true, maxlength: 1000, default: "" },
    averageRating: { type: Number, min: 0, max: 5, default: 0 },
    ratingCount: { type: Number, min: 0, default: 0 },
    completedJobs: { type: Number, min: 0, default: 0 },
    acceptedOffers: { type: Number, min: 0, default: 0 },
    declinedOffers: { type: Number, min: 0, default: 0 },
    payoutOnboardingStatus: {
      type: String,
      enum: ["not_started", "in_progress", "submitted", "verified", "rejected"],
      default: "not_started",
    },
    stripeConnectAccountId: { type: String, select: false },
    stripePayoutScheduleManual: { type: Boolean, default: false },
    onboardingSubmittedAt: { type: Date },
    profileCompletion: { type: Number, min: 0, max: 100, default: 0 },
  },
  { timestamps: true, versionKey: false },
);

providerProfileSchema.index({ servicePostcodes: 1 });
providerProfileSchema.index({ services: 1 });

export const ProviderProfile =
  mongoose.models.ProviderProfile ??
  mongoose.model("ProviderProfile", providerProfileSchema);

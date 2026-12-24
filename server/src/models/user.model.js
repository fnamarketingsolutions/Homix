import mongoose from "mongoose";

const accountRoles = ["customer", "provider", "admin", "super_admin"];
const accountStatuses = ["pending", "active", "suspended", "rejected"];

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      index: true,
    },
    displayName: { type: String, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 20 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, required: true, enum: accountRoles, immutable: true },
    adminRole: {
      type: String,
      enum: ["operations", "finance", "support"],
      default() {
        return this.role === "admin" ? "operations" : undefined;
      },
    },
    status: { type: String, required: true, enum: accountStatuses, default: "pending" },
    emailVerifiedAt: { type: Date },
    phoneVerifiedAt: { type: Date },
    emailVerificationTokenHash: { type: String, select: false },
    emailVerificationExpiresAt: { type: Date, select: false },
    phoneVerificationCodeHash: { type: String, select: false },
    phoneVerificationExpiresAt: { type: Date, select: false },
    phoneVerificationAttempts: { type: Number, default: 0, select: false },
    passwordResetTokenHash: { type: String, select: false },
    passwordResetExpiresAt: { type: Date, select: false },
    mustResetPassword: { type: Boolean, default: false },
    loginAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false },
    lastLoginAt: { type: Date },
  },
  { timestamps: true, versionKey: false },
);

userSchema.index({ role: 1, status: 1, createdAt: -1 });

export const User =
  mongoose.models.User ?? mongoose.model("User", userSchema);

import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { config } from "../config/env.js";
import { AdminAuditLog } from "../models/admin-audit-log.model.js";
import { ProviderProfile } from "../models/provider-profile.model.js";
import { Session } from "../models/session.model.js";
import { User } from "../models/user.model.js";
import { sendEmail } from "../services/messaging.js";
import { HttpError } from "../utils/http-error.js";
import { createOpaqueToken, hashOpaqueToken } from "../utils/tokens.js";
import { ProviderDocument } from "../providers/provider-document.model.js";
import { Service } from "../catalog/models/service.model.js";
import { ServiceCategory } from "../catalog/models/service-category.model.js";
import { createProviderDocumentDownloadUrl } from "../providers/provider-document-upload.js";
import { Booking } from "../bookings/models/booking.model.js";
import { CustomerProfile } from "../models/customer-profile.model.js";
import { Address } from "../models/address.model.js";
import { ProviderPayout } from "../providers/provider-payout.model.js";

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function auditContext(request) {
  return {
    ipAddress: request.ip?.slice(0, 64),
    userAgent: request.get("user-agent")?.slice(0, 500),
  };
}

export async function getAdminUserDetail(userId) {
  if (!mongoose.isValidObjectId(userId)) throw new HttpError(400, "Invalid user identifier");
  const user = await User.findById(userId)
    .select("email displayName phone role adminRole status emailVerifiedAt phoneVerifiedAt createdAt lastLoginAt")
    .lean();
  if (!user) throw new HttpError(404, "User not found");
  const [customerProfile, providerProfile, addresses, bookings] = await Promise.all([
    CustomerProfile.findOne({ user: user._id }).lean(),
    ProviderProfile.findOne({ user: user._id }).lean(),
    Address.find({ user: user._id }).sort({ isDefault: -1, createdAt: -1 }).lean(),
    Booking.find({ $or: [{ customer: user._id }, { provider: user._id }] })
      .populate("service", "name")
      .sort({ startAt: -1 })
      .limit(50)
      .lean(),
  ]);
  return { user, customerProfile, providerProfile, addresses, bookings };
}

export async function getAdminProviderOverview(providerId) {
  if (!mongoose.isValidObjectId(providerId)) throw new HttpError(400, "Invalid provider identifier");
  const user = await User.findOne({ _id: providerId, role: "provider" })
    .select("email displayName phone status createdAt")
    .lean();
  if (!user) throw new HttpError(404, "Provider not found");
  const [profile, bookings, payouts] = await Promise.all([
    ProviderProfile.findOne({ user: providerId }).lean(),
    Booking.find({ provider: providerId })
      .populate("service", "name")
      .sort({ startAt: -1 })
      .limit(100)
      .lean(),
    ProviderPayout.find({ provider: providerId }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  return { user, profile, bookings, payouts };
}

export async function listUsers(query) {
  const filter = {};
  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.q) {
    const search = new RegExp(escapeRegex(query.q), "i");
    filter.$or = [{ email: search }, { phone: search }, { displayName: search }];
  }

  const skip = (query.page - 1) * query.limit;
  const [users, total] = await Promise.all([
    User.find(filter)
      .select("email displayName phone role adminRole status emailVerifiedAt phoneVerifiedAt createdAt lastLoginAt")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean(),
    User.countDocuments(filter),
  ]);
  return {
    users,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      pages: Math.ceil(total / query.limit),
    },
  };
}

export async function inviteAdmin(input, actor, request) {
  const initialPassword = randomBytes(32).toString("base64url");
  const setupToken = createOpaqueToken();
  const user = new User({
    email: input.email,
    displayName: input.fullName,
    passwordHash: await bcrypt.hash(initialPassword, config.BCRYPT_ROUNDS),
    role: "admin",
    adminRole: input.adminRole,
    status: "pending",
    mustResetPassword: true,
    passwordResetTokenHash: hashOpaqueToken(setupToken),
    passwordResetExpiresAt: new Date(
      Date.now() + config.PASSWORD_RESET_HOURS * 60 * 60 * 1000,
    ),
  });

  try {
    await user.save();
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(409, "An account with this email already exists");
    }
    throw error;
  }

  const audit = await AdminAuditLog.create({
    actor: actor._id,
    action: "admin.account.invitation.created",
    targetUser: user._id,
    metadata: { email: user.email, role: user.role, setupEmailStatus: "pending" },
    ...auditContext(request),
  });

  const setupUrl = new URL("/reset-password", config.ADMIN_URL);
  setupUrl.searchParams.set("token", setupToken);
  await sendEmail({
    to: user.email,
    subject: "Set up your Homix administrator account",
    text: `Set your administrator password by opening this link:\n${setupUrl.toString()}\n\nThe link expires in ${config.PASSWORD_RESET_HOURS} hour(s).`,
  });
  await AdminAuditLog.updateOne(
    { _id: audit._id },
    { $set: { "metadata.setupEmailStatus": "sent" } },
  );

  return { id: user._id.toString(), email: user.email, status: user.status, adminRole: user.adminRole };
}

export async function updateUserStatus(targetId, status, actor, request) {
  if (!mongoose.isValidObjectId(targetId)) {
    throw new HttpError(400, "Invalid user identifier");
  }
  if (targetId === actor._id.toString()) {
    throw new HttpError(400, "You cannot change your own account status");
  }

  const target = await User.findById(targetId);
  if (!target) throw new HttpError(404, "User not found");
  if (target.role === "super_admin") {
    throw new HttpError(403, "Super administrator accounts cannot be changed here");
  }
  if (target.role === "admin" && actor.role !== "super_admin") {
    throw new HttpError(403, "Only a super administrator can manage admin accounts");
  }
  if (status === "active") {
    if (!target.emailVerifiedAt) {
      throw new HttpError(409, "The user's email must be verified before activation");
    }
    if (target.role === "provider") {
      const profile = await ProviderProfile.findOne({ user: target._id });
      const identityDocument = await ProviderDocument.exists({
        provider: target._id,
        kind: "identity",
        reviewStatus: "approved",
        $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }],
      });
      const rightToWorkDocument = profile?.rightToWorkStatus === "approved"
        ? await ProviderDocument.exists({
          provider: target._id,
          kind: "right_to_work",
          reviewStatus: "approved",
          $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }],
        })
        : true;
      if (
        !target.phoneVerifiedAt ||
        !profile?.onboardingSubmittedAt ||
        profile.profileCompletion !== 100 ||
        profile.identityVerificationStatus !== "approved" ||
        !identityDocument ||
        !rightToWorkDocument ||
        !["approved", "not_required"].includes(profile.rightToWorkStatus)
      ) {
        throw new HttpError(
          409,
          "Provider verification, right-to-work review, phone verification and complete onboarding are required before approval",
        );
      }
      await assertRequiredProviderQualifications(profile);
    }
  }

  const audit = await AdminAuditLog.create({
    actor: actor._id,
    action: "user.status.changed",
    targetUser: target._id,
    metadata: { from: target.status, to: status },
    ...auditContext(request),
  });

  target.status = status;
  await target.save();
  if (status === "suspended" || status === "rejected") {
    await Session.updateMany(
      { user: target._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
  }
  return { user: target, auditId: audit._id.toString() };
}

async function assertRequiredProviderQualifications(profile) {
  const categories = await ServiceCategory.find({ name: { $in: profile.services } }).select("_id").lean();
  const services = await Service.find({
    category: { $in: categories.map((category) => category._id) },
    isActive: true,
  }).select("requiredQualifications").lean();
  const required = new Set(services.flatMap((service) => service.requiredQualifications ?? []));
  const validQualifications = new Set(
    profile.qualifications
      .filter(
        (qualification) =>
          qualification.verificationStatus === "approved" &&
          (!qualification.expiresAt || qualification.expiresAt > new Date()),
      )
      .map((qualification) => qualification.name),
  );
  const missing = [...required].filter((qualification) => !validQualifications.has(qualification));
  if (missing.length) {
    throw new HttpError(409, `Required qualifications must be verified: ${missing.join(", ")}`);
  }
}

export async function listProviderApplications(query) {
  const filter = {};
  if (query.status) filter.status = query.status;
  const skip = (query.page - 1) * query.limit;
  const [users, total] = await Promise.all([
    User.find({ role: "provider", ...filter })
      .select("email displayName phone status emailVerifiedAt phoneVerifiedAt createdAt")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean(),
    User.countDocuments({ role: "provider", ...filter }),
  ]);
  const profiles = await ProviderProfile.find({ user: { $in: users.map((user) => user._id) } }).lean();
  const profileByUser = new Map(profiles.map((profile) => [profile.user.toString(), profile]));
  const documents = await ProviderDocument.find({ provider: { $in: users.map((user) => user._id) } })
    .select("-storageKey")
    .sort({ createdAt: -1 })
    .lean();
  const documentsByProvider = new Map();
  for (const document of documents) {
    const key = document.provider.toString();
    documentsByProvider.set(key, [...(documentsByProvider.get(key) ?? []), document]);
  }
  return {
    items: users.map((user) => ({
      ...user,
      profile: profileByUser.get(user._id.toString()) ?? null,
      documents: documentsByProvider.get(user._id.toString()) ?? [],
    })),
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
  };
}

export async function reviewProviderDocument(providerId, documentId, decision, note, actor, request) {
  if (!mongoose.isValidObjectId(documentId)) throw new HttpError(400, "Invalid document identifier");
  const document = await ProviderDocument.findOne({ _id: documentId, provider: providerId });
  if (!document) throw new HttpError(404, "Provider document not found");
  if (document.expiresAt && document.expiresAt <= new Date() && decision === "approved") {
    throw new HttpError(409, "Expired documents cannot be approved");
  }
  document.reviewStatus = decision;
  document.reviewedBy = actor._id;
  document.reviewedAt = new Date();
  document.reviewNote = note ?? "";
  await document.save();

  const profile = await ProviderProfile.findOne({ user: document.provider });
  if (profile) {
    if (document.kind === "identity") profile.identityVerificationStatus = decision;
    if (document.kind === "right_to_work") {
      profile.rightToWorkStatus = decision === "approved" ? "approved" : "rejected";
    }
    if (document.kind === "insurance" && profile.insurance) {
      profile.insurance.verificationStatus = decision;
      if (document.expiresAt) profile.insurance.expiresAt = document.expiresAt;
    }
    if (document.kind === "qualification" && document.qualificationName) {
      const qualification = profile.qualifications.find(
        (item) => item.name === document.qualificationName,
      );
      if (qualification) {
        qualification.verificationStatus = decision;
        qualification.verifiedAt = decision === "approved" ? new Date() : undefined;
        qualification.expiresAt = document.expiresAt;
      }
    }
    await profile.save();
  }

  await AdminAuditLog.create({
    actor: actor._id,
    action: "provider.document_reviewed",
    targetUser: document.provider,
    metadata: { documentId: document._id.toString(), kind: document.kind, decision, note: note ?? "" },
    ...auditContext(request),
  });
  return document;
}

export async function getProviderReviewDocumentUrl(providerId, documentId) {
  if (!mongoose.isValidObjectId(documentId)) throw new HttpError(400, "Invalid document identifier");
  const document = await ProviderDocument.findOne({
    _id: documentId,
    provider: providerId,
  }).select("+storageKey");
  if (!document) throw new HttpError(404, "Provider document not found");
  return createProviderDocumentDownloadUrl(document.storageKey);
}

export async function reviewProviderApplication(providerId, input, actor, request) {
  if (!mongoose.isValidObjectId(providerId)) throw new HttpError(400, "Invalid provider identifier");
  const user = await User.findOne({ _id: providerId, role: "provider" });
  const profile = await ProviderProfile.findOne({ user: providerId });
  if (!user || !profile) throw new HttpError(404, "Provider application not found");
  const fromStatus = user.status;
  if (input.identityVerificationStatus) {
    profile.identityVerificationStatus = input.identityVerificationStatus;
  }
  if (input.rightToWorkStatus) profile.rightToWorkStatus = input.rightToWorkStatus;

  if (input.decision === "approve") {
    const approvedIdentity = await ProviderDocument.exists({
      provider: user._id,
      kind: "identity",
      reviewStatus: "approved",
      $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }],
    });
    if (
      !user.emailVerifiedAt ||
      !user.phoneVerifiedAt ||
      !profile.onboardingSubmittedAt ||
      profile.profileCompletion !== 100 ||
      !approvedIdentity ||
      profile.identityVerificationStatus !== "approved" ||
      !["approved", "not_required"].includes(profile.rightToWorkStatus)
    ) {
      throw new HttpError(409, "Approve a valid identity document, review right-to-work status, and complete onboarding before activation");
    }
    if (profile.rightToWorkStatus === "approved" && !(await ProviderDocument.exists({
      provider: user._id,
      kind: "right_to_work",
      reviewStatus: "approved",
      $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }],
    }))) {
      throw new HttpError(409, "An approved, current right-to-work document is required");
    }
    await assertRequiredProviderQualifications(profile);
    profile.approvedAt = new Date();
    profile.approvedBy = actor._id;
    user.status = "active";
  } else if (input.decision === "reject") {
    user.status = "rejected";
    profile.approvedAt = undefined;
    profile.approvedBy = undefined;
    await Session.updateMany(
      { user: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
  }
  profile.lastReviewNote = input.note ?? "";
  await profile.save();
  await user.save();
  await AdminAuditLog.create({
    actor: actor._id,
    action: `provider.application.${input.decision}`,
    targetUser: user._id,
    metadata: {
      fromStatus,
      toStatus: user.status,
      identityVerificationStatus: profile.identityVerificationStatus,
      rightToWorkStatus: profile.rightToWorkStatus,
      note: input.note ?? "",
    },
    ...auditContext(request),
  });
  return { user, profile };
}

export async function listAuditLogs(page, limit) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    AdminAuditLog.find()
      .populate("actor", "email role")
      .populate("targetUser", "email role")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AdminAuditLog.countDocuments(),
  ]);
  return {
    items,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

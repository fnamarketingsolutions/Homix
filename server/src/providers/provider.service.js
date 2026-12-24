import { ProviderProfile } from "../models/provider-profile.model.js";
import { User } from "../models/user.model.js";
import { HttpError } from "../utils/http-error.js";
import { serializeUser } from "../auth/auth.service.js";
import { ProviderDocument } from "./provider-document.model.js";
import { Booking } from "../bookings/models/booking.model.js";
import { ProviderPayout } from "./provider-payout.model.js";
import {
  createProviderDocumentDownloadUrl,
  uploadProviderDocument as uploadDocument,
} from "./provider-document-upload.js";

function getCompletion(profile) {
  const checks = [
    Boolean(profile.businessName),
    profile.services.length > 0,
    profile.servicePostcodes.length > 0,
    Boolean(profile.homePostcode),
    Number.isInteger(profile.experienceYears),
    profile.skills.length > 0,
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

export async function getProviderProfile(user) {
  const profile = await ProviderProfile.findOne({ user: user._id }).lean();
  if (!profile) throw new HttpError(404, "Provider profile not found");
  const documents = await ProviderDocument.find({ provider: user._id })
    .select("-storageKey")
    .sort({ createdAt: -1 })
    .lean();
  return {
    user: serializeUser(user),
    profile,
    documents: documents.map((document) => ({
      ...document,
      isExpired: Boolean(document.expiresAt && document.expiresAt <= new Date()),
    })),
    onboarding: {
      completion: profile.profileCompletion,
      submitted: Boolean(profile.onboardingSubmittedAt),
      canSubmit: profile.profileCompletion === 100 && Boolean(user.phoneVerifiedAt),
      approved: user.status === "active" && profile.identityVerificationStatus === "approved",
    },
  };
}

export async function updateProviderProfile(userId, input) {
  const profile = await ProviderProfile.findOne({ user: userId });
  if (!profile) throw new HttpError(404, "Provider profile not found");
  const nextQualifications = input.qualifications?.map((qualification) => {
    const unchanged = profile.qualifications.find(
      (current) =>
        current.name === qualification.name &&
        current.issuer === qualification.issuer &&
        current.expiresAt?.toISOString() === qualification.expiresAt,
    );
    return unchanged
      ? unchanged.toObject()
      : { ...qualification, verificationStatus: "pending" };
  });
  Object.assign(profile, {
    ...input,
    ...(nextQualifications ? { qualifications: nextQualifications } : {}),
  });
  profile.profileCompletion = getCompletion(profile);
  await profile.save();
  return profile;
}

export async function uploadProviderDocument(providerId, file, input) {
  const stored = await uploadDocument(file, providerId.toString());
  return ProviderDocument.create({
    provider: providerId,
    kind: input.kind,
    qualificationName: input.qualificationName,
    expiresAt: input.expiresAt ? new Date(input.expiresAt) : undefined,
    originalName: file.originalname.slice(0, 180),
    contentType: stored.contentType,
    size: stored.size,
    storageKey: stored.key,
  });
}

export async function getProviderDocumentDownload(providerId, documentId) {
  const document = await ProviderDocument.findOne({
    _id: documentId,
    provider: providerId,
  }).select("+storageKey");
  if (!document) throw new HttpError(404, "Provider document not found");
  if (document.expiresAt && document.expiresAt <= new Date()) {
    throw new HttpError(409, "This document has expired");
  }
  return createProviderDocumentDownloadUrl(document.storageKey);
}

export async function getProviderEarnings(providerId) {
  const [bookings, payouts] = await Promise.all([
    Booking.find({ provider: providerId, status: "completed" })
      .select("totalPence commissionPence providerEarningsPence adjustmentPence refundPence")
      .lean(),
    ProviderPayout.find({ provider: providerId }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  const totals = bookings.reduce(
    (result, booking) => ({
      grossPence: result.grossPence + booking.totalPence,
      commissionPence: result.commissionPence + booking.commissionPence,
      adjustmentPence: result.adjustmentPence + booking.adjustmentPence,
      refundPence: result.refundPence + booking.refundPence,
      estimatedEarningsPence: result.estimatedEarningsPence + booking.providerEarningsPence,
    }),
    {
      grossPence: 0,
      commissionPence: 0,
      adjustmentPence: 0,
      refundPence: 0,
      estimatedEarningsPence: 0,
    },
  );
  const paidPence = payouts
    .filter((payout) => payout.status === "paid")
    .reduce((sum, payout) => sum + payout.amountPence, 0);
  return {
    currency: "GBP",
    completedJobs: bookings.length,
    ...totals,
    paidPence,
    payoutOnboardingStatus: (await ProviderProfile.findOne({ user: providerId }).select("payoutOnboardingStatus").lean())
      ?.payoutOnboardingStatus ?? "not_started",
    payouts: payouts.map(({ _id, amountPence, currency, status, paidAt, createdAt }) => ({
      id: _id.toString(),
      amountPence,
      currency,
      status,
      paidAt,
      createdAt,
    })),
  };
}

export async function submitProviderOnboarding(userId) {
  const [user, profile] = await Promise.all([
    User.findById(userId),
    ProviderProfile.findOne({ user: userId }),
  ]);
  if (!user || !profile) throw new HttpError(404, "Provider profile not found");
  profile.profileCompletion = getCompletion(profile);
  if (profile.profileCompletion < 100 || !user.phoneVerifiedAt) {
    throw new HttpError(400, "Complete your profile and verify your phone before submitting");
  }
  profile.onboardingSubmittedAt = new Date();
  await profile.save();
  return {
    ...await getProviderProfile(user),
    reviewStatus: "pending",
  };
}

import mongoose from "mongoose";
import { AdminAuditLog } from "../models/admin-audit-log.model.js";
import { ProviderProfile } from "../models/provider-profile.model.js";
import { Booking } from "../bookings/models/booking.model.js";
import { Service } from "../catalog/models/service.model.js";
import { HttpError } from "../utils/http-error.js";
import { Review } from "./review.model.js";
import { ReviewReport } from "./review-report.model.js";

function assertObjectId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(400, `Invalid ${label} identifier`);
}

async function updatePublishedRatings(providerId, serviceId) {
  const [providerRatings, serviceRatings] = await Promise.all([
    Review.aggregate([
      { $match: { provider: new mongoose.Types.ObjectId(providerId), status: "published" } },
      { $group: { _id: null, average: { $avg: "$providerRating" }, count: { $sum: 1 } } },
    ]),
    Review.aggregate([
      { $match: { service: new mongoose.Types.ObjectId(serviceId), status: "published" } },
      { $group: { _id: null, average: { $avg: "$serviceRating" }, count: { $sum: 1 } } },
    ]),
  ]);
  const provider = providerRatings[0];
  const service = serviceRatings[0];
  await Promise.all([
    ProviderProfile.updateOne(
      { user: providerId },
      { $set: { averageRating: provider?.average ?? 0, ratingCount: provider?.count ?? 0 } },
    ),
    Service.updateOne(
      { _id: serviceId },
      { $set: { averageRating: service?.average ?? 0, ratingCount: service?.count ?? 0 } },
    ),
  ]);
}

export async function createBookingReview(customerId, bookingId, input) {
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findOne({
    _id: bookingId,
    customer: customerId,
    status: "completed",
    completedAt: { $exists: true },
  }).select("_id provider service");
  if (!booking) throw new HttpError(409, "A review can only be submitted for your completed booking");
  try {
    return await Review.create({
      booking: booking._id,
      customer: customerId,
      provider: booking.provider,
      service: booking.service,
      ...input,
    });
  } catch (error) {
    if (error?.code === 11000) throw new HttpError(409, "This booking already has a review");
    throw error;
  }
}

export async function getBookingReview(customerId, bookingId) {
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findOne({ _id: bookingId, customer: customerId }).select("_id");
  if (!booking) throw new HttpError(404, "Booking not found");
  return Review.findOne({ booking: booking._id }).lean();
}

export async function listServiceReviews(serviceId, page, limit) {
  assertObjectId(serviceId, "service");
  const service = await Service.findOne({ _id: serviceId, isActive: true }).select("_id");
  if (!service) throw new HttpError(404, "Service not found");
  const filter = { service: service._id, status: "published" };
  const [items, total] = await Promise.all([
    Review.find(filter)
      .select("providerRating serviceRating feedback verifiedBooking createdAt")
      .populate("customer", "displayName")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Review.countDocuments(filter),
  ]);
  return { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

export async function reportReview(userId, reviewId, reason) {
  assertObjectId(reviewId, "review");
  const review = await Review.findOne({ _id: reviewId, status: "published" }).select("_id customer");
  if (!review) throw new HttpError(404, "Published review not found");
  if (review.customer.equals(userId)) throw new HttpError(400, "You cannot report your own review");
  try {
    return await ReviewReport.create({ review: review._id, reporter: userId, reason });
  } catch (error) {
    if (error?.code === 11000) throw new HttpError(409, "You have already reported this review");
    throw error;
  }
}

export async function listAdminReviews(query) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.reportedOnly === "true") {
    const reviewIds = await ReviewReport.distinct("review", { status: "open" });
    filter._id = { $in: reviewIds };
  }
  const [items, total] = await Promise.all([
    Review.find(filter)
      .populate("customer", "displayName email")
      .populate("provider", "displayName email")
      .populate("service", "name")
      .populate("booking", "status completedAt")
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    Review.countDocuments(filter),
  ]);
  const reportCounts = await ReviewReport.aggregate([
    { $match: { review: { $in: items.map((item) => item._id) }, status: "open" } },
    { $group: { _id: "$review", count: { $sum: 1 } } },
  ]);
  const countById = new Map(reportCounts.map((item) => [item._id.toString(), item.count]));
  return {
    items: items.map((item) => ({ ...item, openReportCount: countById.get(item._id.toString()) ?? 0 })),
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
  };
}

export async function moderateBookingReview(reviewId, input, actor, request) {
  assertObjectId(reviewId, "review");
  const review = await Review.findById(reviewId);
  if (!review) throw new HttpError(404, "Review not found");
  const previousStatus = review.status;
  review.status = input.status;
  review.moderatedBy = actor._id;
  review.moderatedAt = new Date();
  review.moderationNote = input.note;
  await review.save();
  await updatePublishedRatings(review.provider, review.service);
  await AdminAuditLog.create({
    actor: actor._id,
    action: "review.moderated",
    metadata: { reviewId: review._id.toString(), previousStatus, status: review.status },
    ipAddress: request.ip?.slice(0, 64),
    userAgent: request.get("user-agent")?.slice(0, 500),
  });
  return review;
}

export async function listReviewReports(page, limit) {
  const filter = { status: "open" };
  const [items, total] = await Promise.all([
    ReviewReport.find(filter)
      .populate({ path: "review", populate: [{ path: "customer", select: "displayName" }, { path: "service", select: "name" }] })
      .populate("reporter", "displayName email")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ReviewReport.countDocuments(filter),
  ]);
  return { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

export async function resolveReviewReport(reportId, status, actor, request) {
  assertObjectId(reportId, "report");
  const report = await ReviewReport.findOneAndUpdate(
    { _id: reportId, status: "open" },
    { $set: { status, reviewedBy: actor._id, reviewedAt: new Date() } },
    { new: true, runValidators: true },
  );
  if (!report) throw new HttpError(404, "Open review report not found");
  await AdminAuditLog.create({
    actor: actor._id,
    action: "review.report_resolved",
    metadata: { reportId: report._id.toString(), status },
    ipAddress: request.ip?.slice(0, 64),
    userAgent: request.get("user-agent")?.slice(0, 500),
  });
  return report;
}

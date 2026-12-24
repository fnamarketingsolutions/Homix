import { Booking } from "../bookings/models/booking.model.js";
import { ProviderPayout } from "../providers/provider-payout.model.js";
import { ProviderProfile } from "../models/provider-profile.model.js";
import { User } from "../models/user.model.js";
import { ServiceCategory } from "../catalog/models/service-category.model.js";
import { BookingCancellation } from "../bookings/models/booking-cancellation.model.js";
import { localDateTimeToInstants } from "../bookings/zoned-time.js";

function dateFilter(from, to) {
  if (!from && !to) return {};
  const filter = {};
  if (from) filter.$gte = localDateTimeToInstants(from, "00:00")[0];
  if (to) {
    const endDate = new Date(`${to}T12:00:00.000Z`);
    endDate.setUTCDate(endDate.getUTCDate() + 1);
    const nextDay = endDate.toISOString().slice(0, 10);
    filter.$lt = localDateTimeToInstants(nextDay, "00:00")[0];
  }
  return { createdAt: filter };
}

const activeStatuses = ["pending_payment", "confirmed", "searching_provider", "provider_assigned", "provider_on_the_way", "arrived", "in_progress", "awaiting_customer_approval"];

function trendFacet(unit) {
  return [
    { $group: {
      _id: { $dateTrunc: { date: "$createdAt", unit, timezone: "Europe/London" } },
      bookings: { $sum: 1 },
      completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
      cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } },
      grossPence: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$totalPence", 0] } },
      commissionPence: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$commissionPence", 0] } },
    } },
    { $sort: { _id: 1 } },
    { $limit: 120 },
  ];
}

export async function getAdminAnalytics({ from, to }) {
  const bookingMatch = dateFilter(from, to);
  const [
    customerCount,
    providerCount,
    pendingProviders,
    activeProviders,
    bookingResults,
    payoutResults,
    allTimeCompleted,
    allTimePaid,
  ] = await Promise.all([
    User.countDocuments({ role: "customer" }),
    User.countDocuments({ role: "provider" }),
    User.countDocuments({ role: "provider", status: "pending" }),
    User.countDocuments({ role: "provider", status: "active" }),
    Booking.aggregate([
      { $match: bookingMatch },
      { $facet: {
        overview: [{ $group: {
          _id: null,
          totalBookings: { $sum: 1 },
          activeBookings: { $sum: { $cond: [{ $in: ["$status", activeStatuses] }, 1, 0] } },
          completedBookings: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
          cancelledBookings: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } },
          grossBookingValuePence: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$totalPence", 0] } },
          platformCommissionPence: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$commissionPence", 0] } },
          refundPence: { $sum: "$refundPence" },
          estimatedProviderEarningsPence: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$providerEarningsPence", 0] } },
        } }],
        daily: trendFacet("day"),
        weekly: trendFacet("week"),
        monthly: trendFacet("month"),
        categories: [{ $match: { status: "completed" } }, { $group: {
          _id: "$category",
          completedBookings: { $sum: 1 },
          grossPence: { $sum: "$totalPence" },
          commissionPence: { $sum: "$commissionPence" },
        } }, { $sort: { grossPence: -1 } }],
        providers: [{ $match: { status: "completed", provider: { $exists: true } } }, { $group: {
          _id: "$provider",
          completedBookings: { $sum: 1 },
          grossPence: { $sum: "$totalPence" },
          earningsPence: { $sum: "$providerEarningsPence" },
        } }, { $sort: { completedBookings: -1 } }, { $limit: 50 }],
        customerCounts: [{ $group: { _id: "$customer", bookings: { $sum: 1 } } }, { $group: {
          _id: null,
          customersWithBookings: { $sum: 1 },
          returningCustomers: { $sum: { $cond: [{ $gt: ["$bookings", 1] }, 1, 0] } },
        } }],
      } },
    ]),
    ProviderPayout.aggregate([
      { $match: dateFilter(from, to) },
      { $group: {
        _id: null,
        paidPence: { $sum: { $cond: [{ $eq: ["$status", "paid"] }, "$amountPence", 0] } },
        pendingPence: { $sum: { $cond: [{ $in: ["$status", ["pending", "processing"]] }, "$amountPence", 0] } },
        failedPence: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, "$amountPence", 0] } },
      } },
    ]),
    Booking.aggregate([{ $match: { status: "completed" } }, { $group: { _id: null, earnings: { $sum: "$providerEarningsPence" } } }]),
    ProviderPayout.aggregate([{ $match: { status: "paid" } }, { $group: { _id: null, paid: { $sum: "$amountPence" } } }]),
  ]);
  const [facet = {}] = bookingResults;
  const overview = facet.overview?.[0] ?? {};
  const payout = payoutResults[0] ?? {};
  const allCompletedEarnings = allTimeCompleted[0]?.earnings ?? 0;
  const allTimePaidPence = allTimePaid[0]?.paid ?? 0;
  const categoryIds = (facet.categories ?? []).map((item) => item._id);
  const providerIds = (facet.providers ?? []).map((item) => item._id);
  const [categories, providers, providerProfiles] = await Promise.all([
    ServiceCategory.find({ _id: { $in: categoryIds } }).select("name").lean(),
    User.find({ _id: { $in: providerIds } }).select("displayName email").lean(),
    ProviderProfile.find({ user: { $in: providerIds } }).select("user averageRating").lean(),
  ]);
  const categoryName = new Map(categories.map((item) => [item._id.toString(), item.name]));
  const providerById = new Map(providers.map((item) => [item._id.toString(), item]));
  const ratingByProvider = new Map(providerProfiles.map((item) => [item.user.toString(), item.averageRating]));
  const customerStats = facet.customerCounts?.[0] ?? {};
  const totalBookings = overview.totalBookings ?? 0;
  const completedBookings = overview.completedBookings ?? 0;

  return {
    period: { from: from ?? null, to: to ?? null },
    summary: {
      totalCustomers: customerCount,
      totalProviders: providerCount,
      pendingProviderApplications: pendingProviders,
      approvedProviders: activeProviders,
      activeBookings: overview.activeBookings ?? 0,
      completedBookings,
      cancelledBookings: overview.cancelledBookings ?? 0,
      grossBookingValuePence: overview.grossBookingValuePence ?? 0,
      platformCommissionPence: overview.platformCommissionPence ?? 0,
      refundPence: overview.refundPence ?? 0,
      paidPayoutPence: payout.paidPence ?? 0,
      pendingPayoutPence: payout.pendingPence ?? 0,
      failedPayoutPence: payout.failedPence ?? 0,
      currentProviderPayoutLiabilityPence: Math.max(0, allCompletedEarnings - allTimePaidPence),
      averageCompletedBookingValuePence: completedBookings
        ? Math.round((overview.grossBookingValuePence ?? 0) / completedBookings)
        : 0,
      cancellationRateBps: totalBookings
        ? Math.round(((overview.cancelledBookings ?? 0) / totalBookings) * 10000)
        : 0,
      customersWithBookings: customerStats.customersWithBookings ?? 0,
      returningCustomers: customerStats.returningCustomers ?? 0,
    },
    trends: {
      daily: facet.daily ?? [],
      weekly: facet.weekly ?? [],
      monthly: facet.monthly ?? [],
    },
    categoryPerformance: (facet.categories ?? []).map((item) => ({
      categoryId: item._id,
      categoryName: categoryName.get(item._id.toString()) ?? "Unknown category",
      ...item,
    })),
    providerPerformance: (facet.providers ?? []).map((item) => ({
      providerId: item._id,
      displayName: providerById.get(item._id.toString())?.displayName ?? "Provider",
      email: providerById.get(item._id.toString())?.email ?? "",
      averageRating: ratingByProvider.get(item._id.toString()) ?? 0,
      ...item,
    })),
    financeDataNote: "Booking values are completed-job snapshots, not proof of collected payments. Payout totals include only recorded payout entries.",
  };
}

export async function getAdminFinance({ from, to }) {
  const [analytics, payouts, refundRequests, failedPaymentBookings] = await Promise.all([
    getAdminAnalytics({ from, to }),
    ProviderPayout.find(dateFilter(from, to))
      .populate("provider", "displayName email")
      .sort({ createdAt: -1 })
      .limit(200)
      .lean(),
    BookingCancellation.find({
      ...dateFilter(from, to),
      requestType: "cancellation",
      status: "requested",
    })
      .populate("booking", "status totalPence refundPence currency")
      .populate("requestedBy", "displayName email role")
      .sort({ createdAt: -1 })
      .limit(200)
      .lean(),
    Booking.find({ ...dateFilter(from, to), paymentStatus: "failed" })
      .select("status totalPence currency startAt createdAt")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
  ]);
  return {
    period: analytics.period,
    summary: analytics.summary,
    payouts: payouts.map(({ _id, provider, amountPence, currency, status, paidAt, createdAt }) => ({
      id: _id.toString(),
      provider,
      amountPence,
      currency,
      status,
      paidAt,
      createdAt,
    })),
    refundRequests,
    failedPaymentBookings,
    paymentTransactions: [],
    reconciliationNote: "Gateway payment transactions are not available because payment capture is not integrated. No financial records are editable from this report.",
  };
}

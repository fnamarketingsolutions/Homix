import mongoose from "mongoose";
import { Booking } from "../bookings/models/booking.model.js";
import { markBookingDisputed } from "../bookings/booking.service.js";
import { AdminAuditLog } from "../models/admin-audit-log.model.js";
import { BookingDispute } from "./booking-dispute.model.js";
import { HttpError } from "../utils/http-error.js";

function assertId(id) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(400, "Invalid dispute or booking identifier");
}

function auditContext(request) {
  return {
    ipAddress: request.ip?.slice(0, 64),
    userAgent: request.get("user-agent")?.slice(0, 500),
  };
}

function isTransactionsUnsupported(error) {
  return error?.code === 20 ||
    (error?.codeName === "IllegalOperation" &&
      /transaction numbers are only allowed|does not support transactions/i.test(error.message));
}

async function withOptionalTransaction(operation) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await operation(session); });
    return result;
  } catch (error) {
    if (!isTransactionsUnsupported(error)) throw error;
    return operation(null);
  } finally {
    await session.endSession();
  }
}

export async function createBookingDispute(user, bookingId, input) {
  assertId(bookingId);
  const ownerField = user.role === "provider" ? "provider" : "customer";
  const booking = await Booking.findOne({ _id: bookingId, [ownerField]: user._id });
  if (!booking) throw new HttpError(404, "Booking not found");
  if (["cancelled", "expired"].includes(booking.status)) {
    throw new HttpError(409, "Cancelled or expired bookings cannot be disputed");
  }
  if (await BookingDispute.exists({ booking: booking._id })) {
    throw new HttpError(409, "A dispute already exists for this booking");
  }
  try {
    return await withOptionalTransaction(async (session) => {
      const [dispute] = await BookingDispute.create([{
        booking: booking._id,
        initiatedBy: user._id,
        initiatorRole: user.role,
        complaint: input.complaint,
        ...(user.role === "customer"
          ? { customerEvidence: input.evidence }
          : { providerEvidence: input.evidence }),
      }], session ? { session } : {});
      if (session) {
        await markBookingDisputed(
          booking._id,
          user,
          `${user.role === "customer" ? "Customer" : "Provider"} opened a dispute`,
          session,
        );
      } else {
        try {
          await markBookingDisputed(
            booking._id,
            user,
            `${user.role === "customer" ? "Customer" : "Provider"} opened a dispute`,
          );
        } catch (error) {
          await BookingDispute.deleteOne({ _id: dispute._id });
          throw error;
        }
      }
      return dispute;
    });
  } catch (error) {
    if (error?.code === 11000) throw new HttpError(409, "A dispute already exists for this booking");
    throw error;
  }
}

export async function respondToBookingDispute(user, bookingId, input) {
  assertId(bookingId);
  const ownerField = user.role === "provider" ? "provider" : "customer";
  const booking = await Booking.findOne({ _id: bookingId, [ownerField]: user._id });
  if (!booking) throw new HttpError(404, "Booking not found");
  const dispute = await BookingDispute.findOne({ booking: booking._id, status: { $in: ["open", "under_review"] } });
  if (!dispute) throw new HttpError(404, "Open dispute not found");
  if (dispute.initiatorRole === user.role) throw new HttpError(409, "The party that opened this dispute cannot submit the response");
  if (user.role === "provider") {
    dispute.providerResponse = input.response;
    dispute.providerEvidence.push(...input.evidence);
  } else {
    dispute.customerResponse = input.response;
    dispute.customerEvidence.push(...input.evidence);
  }
  dispute.status = "under_review";
  await dispute.save();
  return dispute;
}

export async function getParticipantDispute(user, bookingId) {
  assertId(bookingId);
  const ownerField = user.role === "provider" ? "provider" : "customer";
  const booking = await Booking.findOne({ _id: bookingId, [ownerField]: user._id }).select("_id");
  if (!booking) throw new HttpError(404, "Booking not found");
  return BookingDispute.findOne({ booking: booking._id }).populate("initiatedBy", "displayName role").lean();
}

export async function listAdminDisputes(status) {
  const filter = status ? { status } : {};
  return BookingDispute.find(filter)
    .populate({
      path: "booking",
      select: "customer provider service status startAt totalPence currency",
      populate: [
        { path: "service", select: "name slug" },
        { path: "customer", select: "displayName email" },
        { path: "provider", select: "displayName email" },
      ],
    })
    .populate("initiatedBy", "displayName email role")
    .populate("decidedBy", "displayName email")
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
}

export async function getAdminDispute(disputeId) {
  assertId(disputeId);
  const dispute = await BookingDispute.findById(disputeId)
    .populate({
      path: "booking",
      select: "customer provider service status startAt totalPence currency",
      populate: [
        { path: "service", select: "name slug" },
        { path: "customer", select: "displayName email" },
        { path: "provider", select: "displayName email" },
      ],
    })
    .populate("initiatedBy", "displayName email role")
    .populate("decidedBy", "displayName email")
    .lean();
  if (!dispute) throw new HttpError(404, "Dispute not found");
  return dispute;
}

export async function decideDispute(disputeId, input, actor, request) {
  assertId(disputeId);
  return withOptionalTransaction(async (session) => {
    const dispute = await BookingDispute.findOneAndUpdate(
      { _id: disputeId, status: { $in: ["open", "under_review"] } },
      {
        $set: {
          status: "resolved",
          decision: input.decision,
          decisionNote: input.note,
          adjustmentPence: input.adjustmentPence,
          decidedBy: actor._id,
          decidedAt: new Date(),
        },
      },
      { new: true, runValidators: true, ...(session ? { session } : {}) },
    );
    if (!dispute) throw new HttpError(409, "Dispute was already resolved or not found");
    const audit = {
      actor: actor._id,
      action: "dispute.decided",
      metadata: {
        disputeId: dispute._id.toString(),
        bookingId: dispute.booking.toString(),
        decision: dispute.decision,
        adjustmentPence: dispute.adjustmentPence,
        financialAction: dispute.adjustmentPence > 0 ? "requires_separate_finance_processing" : "none",
      },
      ...auditContext(request),
    };
    if (session) await AdminAuditLog.create([audit], { session });
    else await AdminAuditLog.create(audit);
    return dispute;
  });
}

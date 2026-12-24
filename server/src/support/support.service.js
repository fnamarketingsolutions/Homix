import mongoose from "mongoose";
import { Booking } from "../bookings/models/booking.model.js";
import { AdminAuditLog } from "../models/admin-audit-log.model.js";
import { User } from "../models/user.model.js";
import { SupportTicket } from "./support-ticket.model.js";
import { HttpError } from "../utils/http-error.js";

function auditContext(request) {
  return {
    ipAddress: request.ip?.slice(0, 64),
    userAgent: request.get("user-agent")?.slice(0, 500),
  };
}

function validateId(id) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(400, "Invalid ticket identifier");
}

function visibleTicket(ticket, requesterId) {
  if (!ticket || ticket.requester.toString() !== requesterId.toString()) throw new HttpError(404, "Support ticket not found");
  return ticket;
}

function requesterTicket(ticket) {
  const result = ticket.toObject ? ticket.toObject() : ticket;
  return { ...result, messages: result.messages.filter((message) => !message.internal) };
}

export async function createSupportTicket(user, input) {
  if (input.bookingId) {
    const ownerField = user.role === "provider" ? "provider" : "customer";
    const booking = await Booking.findOne({ _id: input.bookingId, [ownerField]: user._id }).select("_id");
    if (!booking) throw new HttpError(404, "Booking not found");
  }
  return SupportTicket.create({
    requester: user._id,
    requesterRole: user.role,
    booking: input.bookingId,
    subject: input.subject,
    priority: input.priority,
    messages: [{ author: user._id, authorRole: user.role, body: input.message }],
  });
}

export async function listRequesterTickets(user) {
  const tickets = await SupportTicket.find({ requester: user._id })
    .populate("booking", "status startAt")
    .sort({ updatedAt: -1 })
    .lean();
  return tickets.map(requesterTicket);
}

export async function getRequesterTicket(user, ticketId) {
  validateId(ticketId);
  const ticket = await SupportTicket.findById(ticketId).populate("booking", "status startAt").lean();
  return requesterTicket(visibleTicket(ticket, user._id));
}

export async function respondToSupportTicket(user, ticketId, body) {
  validateId(ticketId);
  const ticket = await SupportTicket.findOne({ _id: ticketId, requester: user._id });
  if (!ticket) throw new HttpError(404, "Support ticket not found");
  if (["resolved", "closed"].includes(ticket.status)) throw new HttpError(409, "This support ticket is closed");
  ticket.messages.push({ author: user._id, authorRole: user.role, body, internal: false });
  ticket.status = "open";
  await ticket.save();
  return requesterTicket(ticket);
}

export async function listAdminSupportTickets(query) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;
  const tickets = await SupportTicket.find(filter)
    .populate("requester", "displayName email role")
    .populate("assignee", "displayName email")
    .populate("booking", "status startAt")
    .sort({ updatedAt: -1 })
    .limit(200)
    .lean();
  const priorityRank = { urgent: 0, high: 1, normal: 2, low: 3 };
  return tickets.sort((left, right) =>
    priorityRank[left.priority] - priorityRank[right.priority] ||
    new Date(right.updatedAt) - new Date(left.updatedAt),
  );
}

export async function getAdminSupportTicket(ticketId) {
  validateId(ticketId);
  const ticket = await SupportTicket.findById(ticketId)
    .populate("requester", "displayName email role")
    .populate("assignee", "displayName email")
    .populate("booking", "status startAt")
    .populate("messages.author", "displayName email role")
    .lean();
  if (!ticket) throw new HttpError(404, "Support ticket not found");
  return ticket;
}

export async function updateAdminSupportTicket(ticketId, input, actor, request) {
  validateId(ticketId);
  const ticket = await SupportTicket.findById(ticketId);
  if (!ticket) throw new HttpError(404, "Support ticket not found");
  if (input.assigneeId) {
    const assignee = await User.findOne({
      _id: input.assigneeId,
      role: { $in: ["admin", "super_admin"] },
      status: "active",
    });
    if (!assignee) throw new HttpError(400, "The selected assignee is not an active administrator");
    ticket.assignee = assignee._id;
  } else if (input.assigneeId === null) {
    ticket.assignee = undefined;
  }
  if (input.status) ticket.status = input.status;
  if (input.priority) ticket.priority = input.priority;
  if (input.message) {
    ticket.messages.push({
      author: actor._id,
      authorRole: actor.role,
      body: input.message,
      internal: input.internal,
    });
  }
  await ticket.save();
  await AdminAuditLog.create({
    actor: actor._id,
    action: "support.ticket_updated",
    metadata: {
      ticketId: ticket._id.toString(),
      status: ticket.status,
      priority: ticket.priority,
      assignedTo: ticket.assignee?.toString() ?? null,
      internalNote: Boolean(input.message && input.internal),
    },
    ...auditContext(request),
  });
  return ticket;
}

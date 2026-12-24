import mongoose from "mongoose";

const bookingAddressSchema = new mongoose.Schema(
  {
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
      unique: true,
      index: true,
    },
    savedAddress: { type: mongoose.Schema.Types.ObjectId, ref: "Address" },
    label: { type: String, trim: true, maxlength: 40, default: "Service address" },
    addressLine1: { type: String, required: true, trim: true, maxlength: 120 },
    addressLine2: { type: String, trim: true, maxlength: 120, default: "" },
    town: { type: String, required: true, trim: true, maxlength: 80 },
    postcode: { type: String, required: true, uppercase: true, trim: true },
  },
  { timestamps: true, versionKey: false },
);

export const BookingAddress =
  mongoose.models.BookingAddress ??
  mongoose.model("BookingAddress", bookingAddressSchema);

import mongoose from "mongoose";

const createWindowSchema = (requireDayOfWeek) => new mongoose.Schema(
  {
    dayOfWeek: { type: Number, required: requireDayOfWeek, min: 0, max: 6 },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    breaks: {
      type: [
        new mongoose.Schema(
          {
            startTime: { type: String, required: true },
            endTime: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { _id: false },
);

const weeklyWindowSchema = createWindowSchema(true);
const overrideWindowSchema = createWindowSchema(false);

const dateOverrideSchema = new mongoose.Schema(
  {
    date: { type: String, required: true },
    unavailable: { type: Boolean, default: false },
    windows: { type: [overrideWindowSchema], default: [] },
  },
  { _id: false },
);

const providerAvailabilitySchema = new mongoose.Schema(
  {
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },
    timezone: { type: String, enum: ["Europe/London"], default: "Europe/London" },
    isOnline: { type: Boolean, default: true },
    weeklyWindows: { type: [weeklyWindowSchema], default: [] },
    dateOverrides: { type: [dateOverrideSchema], default: [] },
  },
  { timestamps: true, versionKey: false },
);

export const ProviderAvailability =
  mongoose.models.ProviderAvailability ??
  mongoose.model("ProviderAvailability", providerAvailabilitySchema);

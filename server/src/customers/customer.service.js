import mongoose from "mongoose";
import { Address } from "../models/address.model.js";
import { CustomerProfile } from "../models/customer-profile.model.js";
import { User } from "../models/user.model.js";
import { HttpError } from "../utils/http-error.js";
import { serializeUser } from "../auth/auth.service.js";
import { Booking } from "../bookings/models/booking.model.js";
import { Service } from "../catalog/models/service.model.js";
import { ProviderProfile } from "../models/provider-profile.model.js";

export async function getCustomerProfile(user) {
  const [profile, addresses] = await Promise.all([
    CustomerProfile.findOne({ user: user._id }).lean(),
    Address.find({ user: user._id }).sort({ isDefault: -1, createdAt: -1 }).lean(),
  ]);
  return {
    user: serializeUser(user),
    profile,
    addresses,
  };
}

export async function updateCustomerProfile(user, input) {
  const profileUpdates = {};
  if (input.firstName !== undefined) profileUpdates.firstName = input.firstName;
  if (input.lastName !== undefined) profileUpdates.lastName = input.lastName;

  const profile = Object.keys(profileUpdates).length
    ? await CustomerProfile.findOneAndUpdate(
        { user: user._id },
        { $set: profileUpdates },
        { new: true, runValidators: true },
      )
    : await CustomerProfile.findOne({ user: user._id });
  if (!profile) throw new HttpError(404, "Customer profile not found");

  if (input.phone !== undefined && input.phone !== user.phone) {
    user.phone = input.phone ?? undefined;
    user.phoneVerifiedAt = undefined;
    await user.save();
  }

  return getCustomerProfile(user);
}

function assertCustomerResourceId(resourceId) {
  if (!mongoose.isValidObjectId(resourceId)) {
    throw new HttpError(400, "Invalid resource identifier");
  }
}

export async function createCustomerAddress(userId, input) {
  const hasAddresses = await Address.exists({ user: userId });
  const isDefault = input.isDefault || !hasAddresses;
  if (isDefault) {
    await Address.updateMany({ user: userId, isDefault: true }, { $set: { isDefault: false } });
  }
  try {
    return await Address.create({ ...input, user: userId, isDefault });
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(409, "A default address was selected concurrently; retry");
    }
    throw error;
  }
}

export async function updateCustomerAddress(userId, addressId, input) {
  assertCustomerResourceId(addressId);
  const address = await Address.findOne({ _id: addressId, user: userId });
  if (!address) throw new HttpError(404, "Address not found");

  if (input.isDefault === true) {
    await Address.updateMany(
      { user: userId, _id: { $ne: address._id }, isDefault: true },
      { $set: { isDefault: false } },
    );
  }

  Object.assign(address, input);
  try {
    await address.save();
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(409, "A default address was selected concurrently; retry");
    }
    throw error;
  }
  return address;
}

export async function setDefaultCustomerAddress(userId, addressId) {
  assertCustomerResourceId(addressId);
  const address = await Address.findOne({ _id: addressId, user: userId });
  if (!address) throw new HttpError(404, "Address not found");
  await Address.updateMany(
    { user: userId, _id: { $ne: address._id }, isDefault: true },
    { $set: { isDefault: false } },
  );
  address.isDefault = true;
  try {
    await address.save();
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(409, "A default address was selected concurrently; retry");
    }
    throw error;
  }
  return address;
}

export async function deleteCustomerAddress(userId, addressId) {
  assertCustomerResourceId(addressId);
  const address = await Address.findOneAndDelete({ _id: addressId, user: userId });
  if (!address) throw new HttpError(404, "Address not found");

  if (address.isDefault) {
    const nextDefault = await Address.findOne({ user: userId }).sort({ createdAt: -1 });
    if (nextDefault) {
      nextDefault.isDefault = true;
      try {
        await nextDefault.save();
      } catch (error) {
        if (error?.code !== 11000) throw error;
      }
    }
  }
}

export async function getCustomerFavorites(userId) {
  const profile = await CustomerProfile.findOne({ user: userId })
    .populate("favoriteServices", "name slug imageUrl averageRating ratingCount")
    .populate("favoriteProviders", "displayName")
    .lean();
  if (!profile) throw new HttpError(404, "Customer profile not found");
  return {
    services: profile.favoriteServices ?? [],
    providers: profile.favoriteProviders ?? [],
  };
}

export async function addFavoriteService(userId, serviceId) {
  assertCustomerResourceId(serviceId);
  const service = await Service.findOne({ _id: serviceId, isActive: true }).select("_id");
  if (!service) throw new HttpError(404, "Active service not found");
  await CustomerProfile.updateOne({ user: userId }, { $addToSet: { favoriteServices: service._id } });
  return getCustomerFavorites(userId);
}

export async function removeFavoriteService(userId, serviceId) {
  assertCustomerResourceId(serviceId);
  await CustomerProfile.updateOne({ user: userId }, { $pull: { favoriteServices: serviceId } });
  return getCustomerFavorites(userId);
}

export async function addFavoriteProvider(userId, providerId) {
  assertCustomerResourceId(providerId);
  const hasCompletedBooking = await Booking.exists({
    customer: userId,
    provider: providerId,
    status: "completed",
  });
  if (!hasCompletedBooking) throw new HttpError(404, "Provider not found in your completed bookings");
  const providerProfile = await ProviderProfile.findOne({
    user: providerId,
    identityVerificationStatus: "approved",
  }).select("_id");
  if (!providerProfile) throw new HttpError(404, "Approved provider not found");
  await CustomerProfile.updateOne({ user: userId }, { $addToSet: { favoriteProviders: providerId } });
  return getCustomerFavorites(userId);
}

export async function removeFavoriteProvider(userId, providerId) {
  assertCustomerResourceId(providerId);
  await CustomerProfile.updateOne({ user: userId }, { $pull: { favoriteProviders: providerId } });
  return getCustomerFavorites(userId);
}

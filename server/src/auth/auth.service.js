import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { config } from "../config/env.js";
import { CustomerProfile } from "../models/customer-profile.model.js";
import { ProviderProfile } from "../models/provider-profile.model.js";
import { Session } from "../models/session.model.js";
import { User } from "../models/user.model.js";
import { sendEmail, sendSms } from "../services/messaging.js";
import { HttpError } from "../utils/http-error.js";
import { disconnectSessionSockets, disconnectUserSockets } from "../realtime.js";
import {
  createOpaqueToken,
  hashOpaqueToken,
  hashPhoneCode,
  safeEqual,
} from "../utils/tokens.js";
import { getAuthCookieNames } from "./cookies.js";
import { getJwtSecret } from "./jwt-secret.js";
import { getAdminPermissions } from "../admin/admin-permissions.js";

const dummyPasswordHash = await bcrypt.hash(
  createOpaqueToken(),
  config.BCRYPT_ROUNDS,
);
const ACCESS_TOKEN_ISSUER = "homix-api";
const ACCESS_TOKEN_AUDIENCE = "homix-app";

export function serializeUser(user) {
  return {
    id: user._id.toString(),
    email: user.email,
    displayName: user.displayName ?? null,
    phone: user.phone ?? null,
    role: user.role,
    ...(user.role === "admin" || user.role === "super_admin"
      ? {
          adminRole: user.role === "super_admin" ? "super_admin" : user.adminRole,
          permissions: getAdminPermissions(user),
        }
      : {}),
    status: user.status,
    emailVerified: Boolean(user.emailVerifiedAt),
    phoneVerified: Boolean(user.phoneVerifiedAt),
    createdAt: user.createdAt,
  };
}

function splitName(fullName) {
  const [firstName, ...lastName] = fullName.trim().split(/\s+/);
  return { firstName, lastName: lastName.join(" ") };
}

function frontendUrlFor(role) {
  if (role === "provider") return config.PROVIDER_URL;
  if (role === "admin" || role === "super_admin") return config.ADMIN_URL;
  return config.CLIENT_URL;
}

async function deliverVerificationEmail(user, token) {
  const verificationUrl = new URL("/verify-email", frontendUrlFor(user.role));
  verificationUrl.searchParams.set("token", token);
  await sendEmail({
    to: user.email,
    subject: "Verify your Homix email address",
    text: `Verify your email address by opening this link:\n${verificationUrl.toString()}\n\nThis link expires in ${config.EMAIL_VERIFICATION_HOURS} hours.`,
  });
}

async function issueEmailVerification(user) {
  const token = createOpaqueToken();
  user.emailVerificationTokenHash = hashOpaqueToken(token);
  user.emailVerificationExpiresAt = new Date(
    Date.now() + config.EMAIL_VERIFICATION_HOURS * 60 * 60 * 1000,
  );
  await user.save();
  await deliverVerificationEmail(user, token);
}

async function deliverPasswordReset(user, token) {
  const resetUrl = new URL("/reset-password", frontendUrlFor(user.role));
  resetUrl.searchParams.set("token", token);
  await sendEmail({
    to: user.email,
    subject: "Reset your Homix password",
    text: `Set a new password by opening this link:\n${resetUrl.toString()}\n\nThis link expires in ${config.PASSWORD_RESET_HOURS} hour(s). If you did not request this, you can ignore this email.`,
  });
}

async function createSession(user, request) {
  const refreshToken = createOpaqueToken();
  const sessionExpiresAt = new Date(
    Date.now() + config.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
  );
  const session = await Session.create({
    user: user._id,
    tokenHash: hashOpaqueToken(refreshToken),
    familyId: createOpaqueToken(16),
    expiresAt: sessionExpiresAt,
    userAgent: request.get("user-agent")?.slice(0, 500),
    ipAddress: request.ip?.slice(0, 64),
  });
  const accessToken = jwt.sign(
    { role: user.role, sid: session._id.toString() },
    getJwtSecret(),
    {
      subject: user._id.toString(),
      expiresIn: config.ACCESS_TOKEN_TTL_SECONDS,
      issuer: ACCESS_TOKEN_ISSUER,
      audience: ACCESS_TOKEN_AUDIENCE,
    },
  );
  return { accessToken, refreshToken };
}

export async function registerCustomer(input) {
  const { firstName, lastName } = splitName(input.fullName);
  const user = new User({
    email: input.email,
    displayName: input.fullName,
    phone: input.phone,
    passwordHash: await bcrypt.hash(input.password, config.BCRYPT_ROUNDS),
    role: "customer",
    status: "pending",
  });

  try {
    await user.save();
    await CustomerProfile.create({
      user: user._id,
      firstName,
      lastName,
    });
    await issueEmailVerification(user);
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(409, "An account with this email already exists");
    }
    if (error instanceof HttpError) throw error;
    await Promise.all([
      CustomerProfile.deleteOne({ user: user._id }),
      User.deleteOne({ _id: user._id, emailVerifiedAt: null }),
    ]);
    throw error;
  }

  return { message: "Check your email to verify your account" };
}

export async function registerProvider(input) {
  const { firstName, lastName } = splitName(input.fullName);
  const user = new User({
    email: input.email,
    displayName: input.fullName,
    phone: input.phone,
    passwordHash: await bcrypt.hash(input.password, config.BCRYPT_ROUNDS),
    role: "provider",
    status: "pending",
  });

  try {
    await user.save();
    await ProviderProfile.create({ user: user._id });
    const code = randomInt(100000, 1000000).toString();
    user.phoneVerificationCodeHash = hashPhoneCode(code);
    user.phoneVerificationExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();
    await issueEmailVerification(user);
    await sendSms({
      to: input.phone,
      text: `Your Homix verification code is ${code}. It expires in 10 minutes.`,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(409, "An account with this email already exists");
    }
    if (error instanceof HttpError) throw error;
    await Promise.all([
      ProviderProfile.deleteOne({ user: user._id }),
      User.deleteOne({ _id: user._id, emailVerifiedAt: null }),
    ]);
    throw error;
  }

  return {
    message: "Check your email and phone to complete verification",
  };
}

async function recordFailedLogin(user) {
  if (!user) return;
  const now = new Date();
  await User.updateOne(
    { _id: user._id },
    [
      {
        $set: {
          loginAttempts: {
            $add: [{ $ifNull: ["$loginAttempts", 0] }, 1],
          },
        },
      },
      {
        $set: {
          lockUntil: {
            $cond: [
              { $gte: ["$loginAttempts", 5] },
              new Date(now.getTime() + 15 * 60 * 1000),
              "$lockUntil",
            ],
          },
        },
      },
    ],
  );
}

export async function login(input, request, allowedRoles) {
  const user = await User.findOne({
    email: input.email,
    role: { $in: allowedRoles },
  }).select("+passwordHash +loginAttempts +lockUntil");

  const passwordMatches = await bcrypt.compare(
    input.password,
    user?.passwordHash ?? dummyPasswordHash,
  );
  if (!user || !passwordMatches) {
    await recordFailedLogin(user);
    throw new HttpError(401, "Email or password is incorrect");
  }

  if (user.lockUntil && user.lockUntil > new Date()) {
    throw new HttpError(429, "Too many unsuccessful attempts. Try again later.");
  }
  if (user.status === "suspended" || user.status === "rejected") {
    throw new HttpError(403, "This account cannot sign in");
  }
  if (!user.emailVerifiedAt) {
    throw new HttpError(403, "Verify your email address before signing in");
  }
  if (user.role === "admin" || user.role === "super_admin") {
    if (user.status !== "active" || user.mustResetPassword) {
      throw new HttpError(403, "This administrator account is not ready to sign in");
    }
  }

  user.loginAttempts = 0;
  user.lockUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();

  return {
    user: serializeUser(user),
    tokens: await createSession(user, request),
  };
}

export async function verifyEmail(token) {
  const now = new Date();
  const user = await User.findOneAndUpdate(
    {
      emailVerificationTokenHash: hashOpaqueToken(token),
      emailVerificationExpiresAt: { $gt: now },
      emailVerifiedAt: null,
    },
    {
      $set: {
        emailVerifiedAt: now,
      },
      $unset: {
        emailVerificationTokenHash: 1,
        emailVerificationExpiresAt: 1,
      },
    },
    { new: true },
  );

  if (!user) throw new HttpError(400, "Verification link is invalid or expired");
  if (user.role === "customer") {
    user.status = "active";
    await user.save();
  }
  return serializeUser(user);
}

export async function resendEmailVerification(email) {
  const user = await User.findOne({
    email,
    role: { $in: ["customer", "provider"] },
    emailVerifiedAt: null,
  });
  if (user) await issueEmailVerification(user);
  return { message: "If the account needs verification, a new link has been sent" };
}

export async function verifyProviderPhone(user, code) {
  const candidate = await User.findById(user._id).select(
    "+phoneVerificationCodeHash +phoneVerificationExpiresAt +phoneVerificationAttempts",
  );
  if (
    !candidate ||
    !candidate.phoneVerificationCodeHash ||
    !candidate.phoneVerificationExpiresAt ||
    candidate.phoneVerificationExpiresAt <= new Date() ||
    candidate.phoneVerificationAttempts >= 5
  ) {
    throw new HttpError(400, "Verification code is invalid or expired");
  }

  if (!safeEqual(hashPhoneCode(code), candidate.phoneVerificationCodeHash)) {
    candidate.phoneVerificationAttempts += 1;
    if (candidate.phoneVerificationAttempts >= 5) {
      candidate.phoneVerificationCodeHash = undefined;
      candidate.phoneVerificationExpiresAt = undefined;
    }
    await candidate.save();
    throw new HttpError(400, "Verification code is invalid or expired");
  }

  candidate.phoneVerifiedAt = new Date();
  candidate.phoneVerificationCodeHash = undefined;
  candidate.phoneVerificationExpiresAt = undefined;
  candidate.phoneVerificationAttempts = 0;
  await candidate.save();
  return serializeUser(candidate);
}

export async function resendProviderPhoneCode(user) {
  const candidate = await User.findById(user._id).select(
    "+phoneVerificationAttempts",
  );
  if (!candidate?.phone || candidate.phoneVerifiedAt) {
    throw new HttpError(400, "A phone verification code is not available");
  }

  const code = randomInt(100000, 1000000).toString();
  candidate.phoneVerificationCodeHash = hashPhoneCode(code);
  candidate.phoneVerificationExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
  candidate.phoneVerificationAttempts = 0;
  await candidate.save();
  await sendSms({
    to: candidate.phone,
    text: `Your Homix verification code is ${code}. It expires in 10 minutes.`,
  });
  return { message: "A new verification code has been sent" };
}

export async function requestPasswordReset(email) {
  const user = await User.findOne({ email });
  if (user) {
    const token = createOpaqueToken();
    user.passwordResetTokenHash = hashOpaqueToken(token);
    user.passwordResetExpiresAt = new Date(
      Date.now() + config.PASSWORD_RESET_HOURS * 60 * 60 * 1000,
    );
    await user.save();
    await deliverPasswordReset(user, token);
  }
  return { message: "If the account exists, password reset instructions have been sent" };
}

export async function resetPassword(token, password) {
  const user = await User.findOne({
    passwordResetTokenHash: hashOpaqueToken(token),
    passwordResetExpiresAt: { $gt: new Date() },
  }).select("+passwordResetTokenHash +passwordResetExpiresAt");
  if (!user) throw new HttpError(400, "Password reset link is invalid or expired");

  user.passwordHash = await bcrypt.hash(password, config.BCRYPT_ROUNDS);
  user.passwordResetTokenHash = undefined;
  user.passwordResetExpiresAt = undefined;
  if (user.role === "admin" && user.mustResetPassword) {
    user.status = "active";
    user.emailVerifiedAt = new Date();
    user.mustResetPassword = false;
  }
  user.loginAttempts = 0;
  user.lockUntil = undefined;
  await user.save();
  await Session.updateMany(
    { user: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
  return { message: "Password updated. Sign in with your new password." };
}

export async function refreshSession(refreshToken, request) {
  if (!refreshToken) throw new HttpError(401, "Session expired. Sign in again.");
  const oldHash = hashOpaqueToken(refreshToken);
  const currentSession = await Session.findOne({ tokenHash: oldHash }).select(
    "+usedTokenHashes",
  );

  if (!currentSession) {
    const reusedSession = await Session.findOne({
      usedTokenHashes: oldHash,
      revokedAt: null,
    });
    if (reusedSession) {
      reusedSession.revokedAt = new Date();
      await reusedSession.save();
    }
    throw new HttpError(401, "Session expired. Sign in again.");
  }
  if (currentSession.revokedAt || currentSession.expiresAt <= new Date()) {
    throw new HttpError(401, "Session expired. Sign in again.");
  }

  const user = await User.findById(currentSession.user);
  if (
    !user ||
    user.status === "suspended" ||
    user.status === "rejected" ||
    !user.emailVerifiedAt
  ) {
    currentSession.revokedAt = new Date();
    await currentSession.save();
    throw new HttpError(401, "Session expired. Sign in again.");
  }

  const nextRefreshToken = createOpaqueToken();
  const nextExpiry = new Date(
    Date.now() + config.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
  );
  const rotatedSession = await Session.findOneAndUpdate(
    {
      _id: currentSession._id,
      tokenHash: oldHash,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    },
    {
      $set: {
        tokenHash: hashOpaqueToken(nextRefreshToken),
        expiresAt: nextExpiry,
        lastUsedAt: new Date(),
        userAgent: request.get("user-agent")?.slice(0, 500),
        ipAddress: request.ip?.slice(0, 64),
      },
      $push: { usedTokenHashes: oldHash },
    },
    { new: true },
  );

  if (!rotatedSession) {
    await Session.updateOne(
      { _id: currentSession._id, usedTokenHashes: oldHash, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    throw new HttpError(401, "Session expired. Sign in again.");
  }

  const accessToken = jwt.sign(
    { role: user.role, sid: rotatedSession._id.toString() },
    getJwtSecret(),
    {
      subject: user._id.toString(),
      expiresIn: config.ACCESS_TOKEN_TTL_SECONDS,
      issuer: ACCESS_TOKEN_ISSUER,
      audience: ACCESS_TOKEN_AUDIENCE,
    },
  );
  return {
    user: serializeUser(user),
    tokens: { accessToken, refreshToken: nextRefreshToken },
  };
}

export async function logout(request) {
  const cookieNames = getAuthCookieNames(request.get("origin"));
  const refreshToken = request.cookies?.[cookieNames.refresh];
  let sessionId;
  if (refreshToken) {
    const tokenHash = hashOpaqueToken(refreshToken);
    const session = await Session.findOne({
      $or: [{ tokenHash }, { usedTokenHashes: tokenHash }],
      revokedAt: null,
    }).select("_id");
    sessionId = session?._id;
    await Session.updateOne(
      { tokenHash, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    await Session.updateOne(
      { usedTokenHashes: tokenHash, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
  }

  const accessToken = request.cookies?.[cookieNames.access];
  let payload;
  if (accessToken) {
    try {
      payload = jwt.verify(accessToken, getJwtSecret(), {
        issuer: ACCESS_TOKEN_ISSUER,
        audience: ACCESS_TOKEN_AUDIENCE,
      });
    } catch {
      payload = null;
    }
  }
  if (payload?.sid) {
    sessionId ??= payload.sid;
    await Session.updateOne(
      { _id: payload.sid, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
  }
  if (sessionId) disconnectSessionSockets(sessionId);
}

export async function revokeUserSessions(userId) {
  await Session.updateMany(
    { user: userId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
  disconnectUserSockets(userId);
}

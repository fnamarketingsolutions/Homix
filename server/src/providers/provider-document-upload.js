import { randomUUID } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { fileTypeFromBuffer } from "file-type";
import multer from "multer";
import { config } from "../config/env.js";
import { HttpError } from "../utils/http-error.js";

const allowedTypes = new Map([
  ["application/pdf", "pdf"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
]);
const allowedImageTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 3 },
});
let s3Client;

export function receiveProviderDocument(request, response, next) {
  upload.single("document")(request, response, (error) => {
    if (error) {
      if (error.code === "LIMIT_FILE_SIZE") {
        next(new HttpError(413, "Documents must be 15 MB or smaller"));
        return;
      }
      if (error.code?.startsWith("LIMIT_")) {
        next(new HttpError(400, "Provide one document file only"));
        return;
      }
      next(error);
      return;
    }
    if (!request.file) {
      next(new HttpError(400, "A document file is required"));
      return;
    }
    next();
  });
}

export function receiveProviderWorkPhoto(request, response, next) {
  upload.single("image")(request, response, (error) => {
    if (error) {
      if (error.code === "LIMIT_FILE_SIZE") {
        next(new HttpError(413, "Work photos must be 15 MB or smaller"));
        return;
      }
      if (error.code?.startsWith("LIMIT_")) {
        next(new HttpError(400, "Provide one image file only"));
        return;
      }
      next(error);
      return;
    }
    if (!request.file) {
      next(new HttpError(400, "A work photo is required"));
      return;
    }
    next();
  });
}

function getClient() {
  if (!config.AWS_REGION || !config.AWS_S3_BUCKET) {
    throw new HttpError(503, "Private document storage is not configured");
  }
  s3Client ??= new S3Client({ region: config.AWS_REGION });
  return s3Client;
}

export async function uploadProviderDocument(file, providerId) {
  const detectedType = await fileTypeFromBuffer(file.buffer);
  const extension = detectedType && allowedTypes.get(detectedType.mime);
  if (!extension) {
    throw new HttpError(400, "Only valid PDF, JPEG or PNG documents are supported");
  }

  const key = `provider-documents/${providerId}/${randomUUID()}.${extension}`;
  await getClient().send(
    new PutObjectCommand({
      Bucket: config.AWS_S3_BUCKET,
      Key: key,
      Body: file.buffer,
      ContentLength: file.size,
      ContentType: detectedType.mime,
      Metadata: { uploadedby: providerId },
    }),
  );
  return { key, contentType: detectedType.mime, size: file.size };
}

export async function createProviderDocumentDownloadUrl(key) {
  const command = new GetObjectCommand({ Bucket: config.AWS_S3_BUCKET, Key: key });
  return getSignedUrl(getClient(), command, { expiresIn: 300 });
}

export async function uploadProviderWorkPhoto(file, providerId, bookingId) {
  const detectedType = await fileTypeFromBuffer(file.buffer);
  const extension = detectedType && allowedImageTypes.get(detectedType.mime);
  if (!extension) throw new HttpError(400, "Only valid JPEG, PNG or WebP work photos are supported");
  const key = `provider-work/${providerId}/${bookingId}/${randomUUID()}.${extension}`;
  await getClient().send(
    new PutObjectCommand({
      Bucket: config.AWS_S3_BUCKET,
      Key: key,
      Body: file.buffer,
      ContentLength: file.size,
      ContentType: detectedType.mime,
      Metadata: { uploadedby: providerId },
    }),
  );
  return key;
}

export async function createProviderWorkPhotoDownloadUrl(key) {
  return getSignedUrl(
    getClient(),
    new GetObjectCommand({ Bucket: config.AWS_S3_BUCKET, Key: key }),
    { expiresIn: 300 },
  );
}

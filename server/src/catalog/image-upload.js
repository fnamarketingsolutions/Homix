import { randomUUID } from "node:crypto";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { fileTypeFromBuffer } from "file-type";
import multer from "multer";
import { config } from "../config/env.js";
import { HttpError } from "../utils/http-error.js";

const allowedTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 },
});
let s3Client;

export function receiveImage(request, response, next) {
  upload.single("image")(request, response, (error) => {
    if (error) {
      if (error.code === "LIMIT_FILE_SIZE") {
        next(new HttpError(413, "Images must be 10 MB or smaller"));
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
      next(new HttpError(400, "An image file is required"));
      return;
    }
    next();
  });
}

export async function uploadCatalogImage(file, userId, purpose) {
  if (!config.AWS_REGION || !config.AWS_S3_BUCKET) {
    throw new HttpError(503, "Image storage is not configured");
  }
  const detectedType = await fileTypeFromBuffer(file.buffer);
  const extension = detectedType && allowedTypes.get(detectedType.mime);
  if (!extension) {
    throw new HttpError(400, "Only valid JPEG, PNG or WebP images are supported");
  }

  s3Client ??= new S3Client({ region: config.AWS_REGION });
  const prefix = purpose === "service-image" ? "service-images" : "service-uploads";
  const key = `${prefix}/${userId}/${randomUUID()}.${extension}`;
  await s3Client.send(
    new PutObjectCommand({
      Bucket: config.AWS_S3_BUCKET,
      Key: key,
      Body: file.buffer,
      ContentLength: file.size,
      ContentType: detectedType.mime,
      CacheControl: "public, max-age=31536000, immutable",
      Metadata: { uploadedby: userId },
    }),
  );

  const publicBase = config.AWS_S3_PUBLIC_BASE_URL?.replace(/\/+$/, "");
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  const imageUrl = publicBase
    ? `${publicBase}/${encodedKey}`
    : `https://${config.AWS_S3_BUCKET}.s3.${config.AWS_REGION}.amazonaws.com/${encodedKey}`;
  return { key, imageUrl, contentType: detectedType.mime, size: file.size };
}

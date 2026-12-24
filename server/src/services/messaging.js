import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import twilio from "twilio";
import { config } from "../config/env.js";

const testDeliveries = [];
let sesClient;
let twilioClient;

export function getTestDeliveries() {
  return [...testDeliveries];
}

export function clearTestDeliveries() {
  testDeliveries.length = 0;
}

export async function sendEmail({ to, subject, text }) {
  if (config.NODE_ENV === "test") {
    testDeliveries.push({ channel: "email", to, subject, text });
    return;
  }

  if (config.NODE_ENV !== "production") {
    console.info(`[development email] to=${to} subject=${subject}\n${text}`);
    return;
  }

  if (!config.AWS_REGION || !config.AWS_SES_FROM_EMAIL) {
    console.warn("AWS SES is not configured; email delivery was skipped.");
    return;
  }

  sesClient ??= new SESv2Client({ region: config.AWS_REGION });
  await sesClient.send(
    new SendEmailCommand({
      FromEmailAddress: config.AWS_SES_FROM_EMAIL,
      Destination: { ToAddresses: [to] },
      Content: {
        Simple: {
          Subject: { Data: subject },
          Body: { Text: { Data: text } },
        },
      },
    }),
  );
}

export async function sendSms({ to, text }) {
  if (config.NODE_ENV === "test") {
    testDeliveries.push({ channel: "sms", to, text });
    return;
  }

  if (config.NODE_ENV !== "production") {
    console.info(`[development SMS] to=${to}\n${text}`);
    return;
  }

  if (!config.TWILIO_ACCOUNT_SID || !config.TWILIO_AUTH_TOKEN || !config.TWILIO_FROM_NUMBER) {
    console.warn("Twilio is not configured; SMS delivery was skipped.");
    return;
  }

  twilioClient ??= twilio(config.TWILIO_ACCOUNT_SID, config.TWILIO_AUTH_TOKEN);
  await twilioClient.messages.create({
    to,
    from: config.TWILIO_FROM_NUMBER,
    body: text,
  });
}

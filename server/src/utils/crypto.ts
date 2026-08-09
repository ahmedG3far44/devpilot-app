import crypto from "crypto";

import env from "../config/env";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

const getSecretKey = (): Buffer => {
  const secret = env.MACHINE_SECRET;
  if (!secret) {
    throw new Error(
      "MACHINE_SECRET is not configured. Set it to encrypt stored machine credentials.",
    );
  }

  if (secret.length < 32) {
    return crypto.createHash("sha256").update(secret).digest();
  }

  return Buffer.from(secret, "utf8").subarray(0, 32);
};

export const encryptSecret = (value: string): string => {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getSecretKey(), iv);

  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return Buffer.concat([iv, tag, encrypted]).toString("base64");
};

export const decryptSecret = (value: string): string => {
  const buffer = Buffer.from(value, "base64");

  if (buffer.length < IV_LENGTH + TAG_LENGTH) {
    throw new Error("Invalid encrypted credential payload");
  }

  const iv = buffer.subarray(0, IV_LENGTH);
  const tag = buffer.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = buffer.subarray(IV_LENGTH + TAG_LENGTH);

  const decipher = crypto.createDecipheriv(ALGORITHM, getSecretKey(), iv);
  decipher.setAuthTag(tag);

  return Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]).toString("utf8");
};
import crypto from "crypto";
import env from "../config/env";

const algorithm = "aes-256-gcm";

function getKey(): Buffer {
  const secret = env.MACHINE_ENCRYPTION_KEY || env.JWT_SECRET || "devpilot-local-key";
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptSecret(plain?: string): string {
  if (!plain) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(algorithm, getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("base64"), tag.toString("base64"), encrypted.toString("base64")].join(":");
}

export function decryptSecret(value?: string): string {
  if (!value) return "";
  const parts = value.split(":");
  if (parts.length !== 3) {
    // Support values stored before encryption was introduced.
    return value;
  }
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const decipher = crypto.createDecipheriv(
      algorithm,
      getKey(),
      Buffer.from(ivB64, "base64"),
    );
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return "";
  }
}

export function maskSecret(value?: string): string {
  if (!value) return "";
  if (value.length <= 8) return "********";
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

import dotenv from "dotenv";

dotenv.config();

const nodeEnv = process.env.NODE_ENV || "development";

const env = {
  PORT: process.env.PORT || "5000",
  NODE_ENV: nodeEnv,
  DATABASE_URL:
    process.env.DATABASE_URL || "mongodb://localhost:27017/devpilot",
  JWT_SECRET: process.env.JWT_SECRET,
  DOMAIN: process.env.DOMAIN,
  CF_ZONE_ID: process.env.CF_ZONE_ID || "",
  CF_API_TOKEN: process.env.CF_API_TOKEN || "",
  EMAIL: process.env.EMAIL,
  AUTH_GITHUB_CLIENT_ID: process.env.AUTH_GITHUB_CLIENT_ID || "",
  AUTH_GITHUB_CLIENT_SECRET: process.env.AUTH_GITHUB_CLIENT_SECRET || "",
  CLIENT_URL: process.env.CLIENT_URL || "http://localhost:5173",
  MACHINE_ENCRYPTION_KEY:
    process.env.MACHINE_ENCRYPTION_KEY || process.env.JWT_SECRET || "",
  SEED_ADMIN_USERNAME: process.env.SEED_ADMIN_USERNAME ?? "",
  SEED_ADMIN_PASSWORD: process.env.SEED_ADMIN_PASSWORD ?? "",
};

export default env;

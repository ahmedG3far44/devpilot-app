import mongoose from "mongoose";
import env from "../config/env";
import { seedAdmin, SeedAdminError } from "../utils/seed";

async function main() {
  const username = env.SEED_ADMIN_USERNAME.trim();
  const password = env.SEED_ADMIN_PASSWORD;
  if (!username || !password.trim()) {
    throw new SeedAdminError("Set SEED_ADMIN_USERNAME and SEED_ADMIN_PASSWORD in server/.env.");
  }

  try {
    await mongoose.connect(env.DATABASE_URL, { serverSelectionTimeoutMS: 8000 });
    console.log(await seedAdmin(username, password));
  } finally {
    await mongoose.disconnect();
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof SeedAdminError
    ? error.message
    : "Database seeding failed. Check the MongoDB connection and seed account settings.";
  console.error(message);
  process.exitCode = 1;
});

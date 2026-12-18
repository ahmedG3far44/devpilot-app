import mongoose from "mongoose";
import env from "./env";
import { seedDatabase } from "../utils/seed";

export const connectDatabase = async (): Promise<void> => {
  try {
    const mongoUri = env.DATABASE_URL;

    await mongoose.connect(mongoUri);

    console.log("✅ MongoDB connected successfully");

    await seedDatabase();

    mongoose.connection.on("error", (error) => {
      console.error("❌ MongoDB connection error:", error);
    });

    mongoose.connection.on("disconnected", () => {
      console.warn("⚠️  MongoDB disconnected");
    });
  } catch (error) {
    console.error("❌ Failed to connect to MongoDB:", error);
    process.exit(1);
  }
};

import env from "../config/env";
import Plan from "../models/Plan";
import User from "../models/User";
import { hashPassword } from "./password";

const DEFAULT_PLANS = [
  {
    name: "Free",
    slug: "free",
    description: "For personal projects and experiments.",
    price: 0,
    interval: "month" as const,
    limits: {
      projects: 3,
      deploymentsPerMonth: 50,
      machines: 0,
      customDomains: 0,
    },
    features: [
      "3 projects",
      "50 deployments / month",
      "Shared build machine",
      "Community support",
    ],
    isDefault: true,
  },
  {
    name: "Starter",
    slug: "starter",
    description: "For indie makers shipping side projects.",
    price: 9,
    interval: "month" as const,
    limits: {
      projects: 10,
      deploymentsPerMonth: 300,
      machines: 1,
      customDomains: 3,
    },
    features: [
      "10 projects",
      "300 deployments / month",
      "1 custom machine",
      "Custom domains",
      "Email support",
    ],
    isDefault: false,
  },
  {
    name: "Pro",
    slug: "pro",
    description: "For teams running production workloads.",
    price: 29,
    interval: "month" as const,
    limits: {
      projects: 50,
      deploymentsPerMonth: 2000,
      machines: 5,
      customDomains: 20,
    },
    features: [
      "50 projects",
      "2,000 deployments / month",
      "5 custom machines",
      "Auto deploy from GitHub",
      "Priority support",
    ],
    isDefault: false,
  },
  {
    name: "Enterprise",
    slug: "enterprise",
    description: "Unlimited scale with dedicated infrastructure.",
    price: 199,
    interval: "month" as const,
    limits: {
      projects: 1000,
      deploymentsPerMonth: 100000,
      machines: 100,
      customDomains: 1000,
    },
    features: [
      "Unlimited projects",
      "Unlimited deployments",
      "Unlimited machines",
      "Dedicated support",
    ],
    isDefault: false,
  },
];

export async function seedDatabase(): Promise<void> {
  try {
    for (const plan of DEFAULT_PLANS) {
      await Plan.updateOne(
        { slug: plan.slug },
        { $setOnInsert: plan },
        { upsert: true, setDefaultsOnInsert: true },
      );
    }

    const defaultPlan = await Plan.findOne({ isDefault: true }).sort({
      price: 1,
    });
    if (defaultPlan) {
      await User.updateMany(
        { $or: [{ plan: { $exists: false } }, { plan: null }] },
        { $set: { plan: defaultPlan._id } },
      );
    }

    const seedUsername = env.SEED_ADMIN_USERNAME.trim();
    const seedPassword = env.SEED_ADMIN_PASSWORD;
    if (seedUsername && seedPassword) {
      const existingSeed = await User.findOne({ username: seedUsername });
      if (!existingSeed) {
        await User.create({
          githubId: `local:${seedUsername}`,
          name: "ProdPilot Admin",
          username: seedUsername,
          email: `${seedUsername}@prodpilot.local`,
          avatar_url: "https://github.com/ghost.png",
          repos_url: "https://api.github.com/user/repos",
          location: "",
          bio: "Platform administrator",
          isAdmin: true,
          authProvider: "local",
          passwordHash: hashPassword(seedPassword),
          plan: defaultPlan?._id,
        });
        console.log(
          `✅ Seeded local admin account "${seedUsername}" (sign in from /login)`,
        );
      } else if (existingSeed.authProvider !== "local") {
        console.warn(
          `⚠️  Seed admin username "${seedUsername}" is already used by a GitHub account; skipping local admin seed.`,
        );
      } else {
        const brandUpdates: Record<string, string> = {};
        if (existingSeed.name === "DevPilot Admin") {
          brandUpdates.name = "ProdPilot Admin";
        }
        if (existingSeed.email === `${seedUsername}@devpilot.local`) {
          brandUpdates.email = `${seedUsername}@prodpilot.local`;
        }
        if (Object.keys(brandUpdates).length > 0) {
          await User.updateOne(
            { _id: existingSeed._id },
            { $set: brandUpdates },
          );
        }
      }
    }

    const adminCount = await User.countDocuments({ isAdmin: true });
    if (adminCount === 0) {
      console.warn(
        "⚠️  No admin account found. Set SEED_ADMIN_USERNAME and SEED_ADMIN_PASSWORD in server/.env to create one.",
      );
    }
  } catch (error) {
    console.error("❌ Failed to seed database:", error);
  }
}

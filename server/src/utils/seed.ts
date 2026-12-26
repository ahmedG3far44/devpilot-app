import Plan from "../models/Plan";
import User from "../models/User";
import { hashPassword, verifyPassword } from "./password";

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

export async function seedPlans() {
  for (const plan of DEFAULT_PLANS) {
    await Plan.updateOne(
      { slug: plan.slug },
      { $setOnInsert: plan },
      { upsert: true, setDefaultsOnInsert: true },
    );
  }

  const defaultPlan = await Plan.findOne({ isDefault: true });
  if (defaultPlan) {
    await User.updateMany(
      { $or: [{ plan: { $exists: false } }, { plan: null }] },
      { $set: { plan: defaultPlan._id } },
    );
  }
  return defaultPlan;
}

export class SeedAdminError extends Error {}

export async function seedAdmin(username: string, password: string) {
  const githubId = `local:${username}`;
  const existing = await User.findOne({ username }).select("+passwordHash");
  const passwordMatches = Boolean(existing?.passwordHash && verifyPassword(password, existing.passwordHash));

  if (existing && (
    existing.githubId !== githubId || existing.authProvider !== "local" ||
    existing.blocked || (!existing.isAdmin && !passwordMatches)
  )) {
    throw new SeedAdminError("The seed username is already assigned to another or suspended account.");
  }

  const defaultPlan = await seedPlans();
  if (!existing) {
    await User.create({
      githubId,
      name: "ProdPilot Admin",
      username,
      email: `${username}@prodpilot.local`,
      avatar_url: "https://github.com/ghost.png",
      repos_url: "https://api.github.com/user/repos",
      location: "",
      bio: "Platform administrator",
      isAdmin: true,
      authProvider: "local",
      passwordHash: hashPassword(password),
      plan: defaultPlan?._id,
    });
    return "Seeded admin account.";
  }

  if (existing.isAdmin && passwordMatches) {
    return "Admin account already matches the seed configuration.";
  }

  const restoringAdmin = !existing.isAdmin;
  existing.isAdmin = true;
  if (!passwordMatches) existing.passwordHash = hashPassword(password);
  existing.updatedAt = new Date();
  await existing.save();
  return restoringAdmin ? "Restored the seeded admin role." : "Updated the seeded admin password.";
}

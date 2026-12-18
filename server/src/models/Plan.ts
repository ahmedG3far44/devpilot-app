import mongoose, { Schema, Document } from "mongoose";

export interface IPlanLimits {
  projects: number;
  deploymentsPerMonth: number;
  machines: number;
  customDomains: number;
}

export interface IPlan extends Document<mongoose.Types.ObjectId> {
  name: string;
  slug: string;
  description: string;
  price: number;
  currency: string;
  interval: "month" | "year";
  limits: IPlanLimits;
  features: string[];
  isActive: boolean;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const LimitsSchema = new Schema<IPlanLimits>(
  {
    projects: { type: Number, default: 3, min: 0 },
    deploymentsPerMonth: { type: Number, default: 100, min: 0 },
    machines: { type: Number, default: 1, min: 0 },
    customDomains: { type: Number, default: 1, min: 0 },
  },
  { _id: false },
);

const PlanSchema = new Schema<IPlan>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, default: "", trim: true },
    price: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: "USD", uppercase: true, trim: true },
    interval: { type: String, enum: ["month", "year"], default: "month" },
    limits: { type: LimitsSchema, default: () => ({}) },
    features: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const Plan = mongoose.model<IPlan>("Plan", PlanSchema);

export default Plan;

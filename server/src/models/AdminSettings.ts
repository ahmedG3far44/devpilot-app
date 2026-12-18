import mongoose, { Schema, Document } from "mongoose";

export interface IAdminSettings extends Document {
  user: mongoose.Types.ObjectId;
  username: string;
  emailNotifications: boolean;
  deploymentAlerts: boolean;
  securityAlerts: boolean;
  maintenanceMode: boolean;
  allowSignups: boolean;
  requireEmailVerification: boolean;
  platformName: string;
  platformUrl: string;
  createdAt: Date;
  updatedAt: Date;
}

const AdminSettingsSchema = new Schema<IAdminSettings>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    username: { type: String, required: true, trim: true },
    emailNotifications: { type: Boolean, default: true },
    deploymentAlerts: { type: Boolean, default: true },
    securityAlerts: { type: Boolean, default: true },
    maintenanceMode: { type: Boolean, default: false },
    allowSignups: { type: Boolean, default: true },
    requireEmailVerification: { type: Boolean, default: true },
    platformName: { type: String, default: "ProdPilot", trim: true },
    platformUrl: { type: String, default: "", trim: true },
  },
  { timestamps: true },
);

const AdminSettings = mongoose.model<IAdminSettings>(
  "AdminSettings",
  AdminSettingsSchema,
);

export default AdminSettings;

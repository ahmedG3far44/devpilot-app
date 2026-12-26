import mongoose, { Schema, Document } from "mongoose";

export type MachineStatus = "pending" | "preparing" | "ready" | "failed";
export type MachineAuthType = "password" | "privateKey";

export interface IMachineSpecs {
  cpu_cores?: number;
  ram_mb?: number;
  storage_gb?: number;
  os?: string;
  arch?: string;
  hostname?: string;
  node_version?: string;
  npm_version?: string;
  nginx_version?: string;
  git_version?: string;
  pm2_version?: string;
  tools?: string[];
}

export interface IMachine extends Document {
  name: string;
  host: string;
  port: number;
  username: string;
  authType: MachineAuthType;
  password_enc?: string;
  private_key_enc?: string;
  scripts_path: string;
  status: MachineStatus;
  specs?: IMachineSpecs;
  installed_tools?: string[];
  last_error?: string;
  prepared_at?: Date;
  owner: mongoose.Types.ObjectId;
  owner_username: string;
  createdAt: Date;
  updatedAt: Date;
}

export const SpecsSchema = new Schema<IMachineSpecs>(
  {
    cpu_cores: Number,
    ram_mb: Number,
    storage_gb: Number,
    os: String,
    arch: String,
    hostname: String,
    node_version: String,
    npm_version: String,
    nginx_version: String,
    git_version: String,
    pm2_version: String,
    tools: [String],
  },
  { _id: false },
);

const MachineSchema = new Schema<IMachine>(
  {
    name: { type: String, required: true, trim: true },
    host: { type: String, required: true, trim: true },
    port: { type: Number, required: true, default: 22, min: 1, max: 65535 },
    username: { type: String, required: true, trim: true },
    authType: {
      type: String,
      enum: ["password", "privateKey"],
      required: true,
      default: "privateKey",
    },
    password_enc: { type: String, default: "" },
    private_key_enc: { type: String, default: "" },
    scripts_path: {
      type: String,
      default: "/opt/devpilot/scripts",
      trim: true,
    },
    status: {
      type: String,
      enum: ["pending", "preparing", "ready", "failed"],
      default: "pending",
      required: true,
    },
    specs: { type: SpecsSchema },
    installed_tools: { type: [String], default: [] },
    last_error: { type: String },
    prepared_at: { type: Date },
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true },
    owner_username: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

MachineSchema.index({ owner_username: 1, name: 1 }, { unique: true });

const Machine = mongoose.model<IMachine>("Machine", MachineSchema);

export default Machine;

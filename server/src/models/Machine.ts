import mongoose, { Schema, Document } from "mongoose";

export type MachineAuthMethod = "password" | "private_key";

export type MachineStatus = "not_prepared" | "preparing" | "ready" | "failed";

export interface IMachineResources {
  cpus?: number;
  ram_mb?: number;
  storage_mb?: number;
  info?: {
    hostname?: string;
    os?: string;
    cpu?: { model?: string; cores?: number };
    ram?: { total?: string; available?: string };
    storage?: { total?: string; available?: string };
    software?: { node?: string; npm?: string; pm2?: string; nginx?: string };
    checkedAt?: string;
  };
}

export interface IMachine extends Document {
  user?: mongoose.Types.ObjectId;
  name: string;
  host: string;
  ssh_user: string;
  ssh_port: number;
  auth_method: MachineAuthMethod;
  credential: string;
  status: MachineStatus;
  resources: IMachineResources;
  is_platform: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const MachineResourcesSchema = new Schema<IMachineResources>(
  {
    cpus: {
      type: Number,
    },
    ram_mb: {
      type: Number,
    },
    storage_mb: {
      type: Number,
    },
    info: {
      type: new Schema(
        {
          hostname: { type: String },
          os: { type: String },
          cpu: {
            model: { type: String },
            cores: { type: Number },
          },
          ram: {
            total: { type: String },
            available: { type: String },
          },
          storage: {
            total: { type: String },
            available: { type: String },
          },
          software: {
            node: { type: String },
            npm: { type: String },
            pm2: { type: String },
            nginx: { type: String },
          },
          checkedAt: { type: String },
        },
        { _id: false },
      ),
    },
  },
  { _id: false },
);

const MachineSchema = new Schema<IMachine>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    host: {
      type: String,
      required: true,
      trim: true,
    },
    ssh_user: {
      type: String,
      required: true,
      trim: true,
    },
    ssh_port: {
      type: Number,
      default: 22,
      min: 1,
      max: 65535,
      required: true,
    },
    auth_method: {
      type: String,
      enum: ["password", "private_key"],
      required: true,
    },
    credential: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: ["not_prepared", "preparing", "ready", "failed"],
      default: "not_prepared",
      required: true,
    },
    resources: {
      type: MachineResourcesSchema,
      default: {},
    },
    is_platform: {
      type: Boolean,
      default: false,
      required: true,
    },
  },
  { timestamps: true },
);

const Machine = mongoose.model<IMachine>("Machine", MachineSchema);

export default Machine;

import mongoose, { Schema, Document } from "mongoose";

import { SpecsSchema, type IMachineSpecs, type MachineAuthType } from "./Machine";

export interface IDefaultMachine extends Document {
  key: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: MachineAuthType;
  password_enc?: string;
  private_key_enc?: string;
  scripts_path: string;
  updated_by_username?: string;
  tested_at?: Date;
  prepared_at?: Date;
  specs?: IMachineSpecs;
  last_error?: string;
  createdAt: Date;
  updatedAt: Date;
}

const DefaultMachineSchema = new Schema<IDefaultMachine>(
  {
    key: { type: String, default: "default", unique: true, required: true },
    name: {
      type: String,
      default: "Default deployment server",
      trim: true,
      required: true,
    },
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
    updated_by_username: { type: String, trim: true },
    tested_at: { type: Date },
    prepared_at: { type: Date },
    specs: { type: SpecsSchema },
    last_error: { type: String },
  },
  { timestamps: true },
);

const DefaultMachine = mongoose.model<IDefaultMachine>(
  "DefaultMachine",
  DefaultMachineSchema,
);

export default DefaultMachine;

import Machine from "../models/Machine";

import env from "./env";

export const seedPlatformMachine = async (): Promise<void> => {
  try {
    if (!env.EC2_HOST_IP) {
      return;
    }

    const existing = await Machine.findOne({ is_platform: true });

    if (existing) {
      const updatedHost = existing.host !== env.EC2_HOST_IP;
      const updatedUser = existing.ssh_user !== env.EC2_USER;
      const updatedPort =
        existing.ssh_port !== (Number(env.EC2_SSH_PORT) || 22);

      if (updatedHost || updatedUser || updatedPort) {
        await Machine.updateOne(
          { _id: existing._id },
          {
            host: env.EC2_HOST_IP,
            ssh_user: env.EC2_USER,
            ssh_port: Number(env.EC2_SSH_PORT) || 22,
          },
        );
      }
      return;
    }

    await Machine.create({
      name: "Our VPS",
      host: env.EC2_HOST_IP,
      ssh_user: env.EC2_USER,
      ssh_port: Number(env.EC2_SSH_PORT) || 22,
      auth_method: "private_key",
      credential: "",
      status: "ready",
      resources: {},
      is_platform: true,
    });

    console.log("✅ Seeded platform machine");
  } catch (error) {
    console.error("Failed to seed platform machine:", error);
  }
};

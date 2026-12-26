import mongoose from "mongoose";
import { Response } from "express";
import { z } from "zod";

import AdminSettings from "../models/AdminSettings";
import DefaultMachine, { IDefaultMachine } from "../models/DefaultMachine";
import Deployment from "../models/Deployment";
import Machine from "../models/Machine";
import Plan from "../models/Plan";
import Project from "../models/Project";
import User from "../models/User";
import { AuthRequest } from "../types";
import { encryptSecret } from "../utils/crypto";
import { buildPrepareScript, parseSpecsOutput } from "../utils/prepareScript";
import {
  execRemote,
  openConnection,
  resolveDefaultConnection,
  runScriptRemote,
  waitForReady,
  withConnection,
} from "../utils/ssh";
import { checkMachineConnection, serializeMachine } from "./machine.controller";
import { deleteProjectCompletely, refreshProjectStats } from "../services/project.service";
import { streamProjectLogs } from "./deployment.controller";
import env from "../config/env";
import { domainInventory, normalizeHostname, readDomainZone } from "../services/domains.service";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pagination(query: AuthRequest["query"]) {
  const page = Math.max(parseInt(String(query.page ?? "1"), 10) || 1, 1);
  const limit = Math.min(
    Math.max(parseInt(String(query.limit ?? "20"), 10) || 20, 1),
    100,
  );
  return { page, limit, skip: (page - 1) * limit };
}

export const getOverview = async (_req: AuthRequest, res: Response) => {
  const [
    totalUsers,
    blockedUsers,
    totalProjects,
    liveProjects,
    totalDeployments,
    successfulDeployments,
    failedDeployments,
    totalMachines,
    readyMachines,
    trafficAgg,
    planCount,
  ] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ blocked: true }),
    Project.countDocuments({}),
    Project.countDocuments({ status: "active" }),
    Deployment.countDocuments({}),
    Deployment.countDocuments({ status: "success" }),
    Deployment.countDocuments({ status: "failed" }),
    Machine.countDocuments({}),
    Machine.countDocuments({ status: "ready" }),
    Project.aggregate<{
      _id: null;
      requests: number;
      bytes: number;
      size: number;
    }>([
      {
        $group: {
          _id: null,
          requests: { $sum: "$stats.requests" },
          bytes: { $sum: "$stats.bytes" },
          size: { $sum: "$stats.size_bytes" },
        },
      },
    ]),
    Plan.countDocuments({ isActive: true }),
  ]);

  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - 13);

  const [trend, trafficByProject, recentDeployments, recentUsers] =
    await Promise.all([
      Deployment.aggregate([
        { $match: { createdAt: { $gte: since } } },
        {
          $group: {
            _id: {
              $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
            },
            total: { $sum: 1 },
            success: {
              $sum: { $cond: [{ $eq: ["$status", "success"] }, 1, 0] },
            },
            failed: {
              $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Project.aggregate([
        {
          $group: {
            _id: "$name",
            username: { $first: "$username" },
            type: { $first: "$type" },
            url: { $first: "$production_url" },
            status: { $first: "$status" },
            requests: { $sum: "$stats.requests" },
            bytes: { $sum: "$stats.bytes" },
            size_bytes: { $sum: "$stats.size_bytes" },
          },
        },
        { $sort: { bytes: -1 } },
        { $limit: 20 },
      ]),
      Deployment.find({})
        .sort({ createdAt: -1 })
        .limit(10)
        .select(
          "project project_name version status trigger username commit_sha createdAt duration_ms",
        )
        .lean(),
      User.find({})
        .sort({ createdAt: -1 })
        .limit(5)
        .select("username name avatar_url isAdmin blocked createdAt")
        .lean(),
    ]);

  const traffic = trafficAgg[0] ?? { requests: 0, bytes: 0, size: 0 };

  res.json({
    success: true,
    data: {
      totals: {
        users: totalUsers,
        blockedUsers,
        projects: totalProjects,
        liveProjects,
        deployments: totalDeployments,
        successfulDeployments,
        failedDeployments,
        machines: totalMachines,
        readyMachines,
        activePlans: planCount,
        requests: traffic.requests ?? 0,
        trafficBytes: traffic.bytes ?? 0,
        storageBytes: traffic.size ?? 0,
      },
      deploymentsTrend: trend,
      trafficByProject,
      recentDeployments,
      recentUsers,
    },
  });
};

export const listUsers = async (req: AuthRequest, res: Response) => {
  const { page, limit, skip } = pagination(req.query);
  const search = String(req.query.search ?? "").trim();
  const status = String(req.query.status ?? "all");
  const role = String(req.query.role ?? "all");

  const filter: Record<string, unknown> = {};
  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ username: regex }, { email: regex }, { name: regex }];
  }
  if (status === "blocked") filter.blocked = true;
  if (status === "active") filter.blocked = false;
  if (role === "admin") filter.isAdmin = true;
  if (role === "user") filter.isAdmin = false;

  const [users, total] = await Promise.all([
    User.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .select("-__v")
      .lean(),
    User.countDocuments(filter),
  ]);

  const usernames = users.map((user) => user.username);
  const [projectCounts, planMap] = await Promise.all([
    Project.aggregate([
      { $match: { username: { $in: usernames } } },
      {
        $group: {
          _id: "$username",
          projects: { $sum: 1 },
          live: {
            $sum: { $cond: [{ $eq: ["$status", "active"] }, 1, 0] },
          },
          traffic: { $sum: "$stats.bytes" },
        },
      },
    ]),
    Plan.find({}).select("name slug price currency interval").lean(),
  ]);

  const countsByUser = new Map(
    projectCounts.map((entry) => [entry._id, entry]),
  );
  const plansById = new Map(
    planMap.map((plan) => [String(plan._id), plan]),
  );

  res.json({
    success: true,
    data: users.map((user) => {
      const counts = countsByUser.get(user.username);
      return {
        ...user,
        plan: user.plan ? plansById.get(String(user.plan)) ?? user.plan : null,
        projectCount: counts?.projects ?? 0,
        liveProjectCount: counts?.live ?? 0,
        trafficBytes: counts?.traffic ?? 0,
      };
    }),
    pagination: {
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
    },
  });
};

export const getUserDetail = async (req: AuthRequest, res: Response) => {
  const { user_id } = req.params;
  if (!mongoose.isValidObjectId(user_id)) {
    return res.status(400).json({ error: "Invalid user id" });
  }

  const user = await User.findById(user_id)
    .select("-__v")
    .populate("plan", "name slug price currency interval limits features")
    .lean();
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }

  const [projects, machines, deploymentCount, trafficAgg, recentDeployments] =
    await Promise.all([
      Project.find({ username: user.username }).sort({ updatedAt: -1 }).select("-environments -command -webhook_secret").lean(),
      Machine.find({ owner: user._id }).lean(),
      Deployment.countDocuments({ username: user.username }),
      Project.aggregate<{ _id: null; requests: number; bytes: number; size: number }>([
        { $match: { username: user.username } },
        {
          $group: {
            _id: null,
            requests: { $sum: "$stats.requests" },
            bytes: { $sum: "$stats.bytes" },
            size: { $sum: "$stats.size_bytes" },
          },
        },
      ]),
      Deployment.find({ username: user.username })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
    ]);

  const traffic = trafficAgg[0] ?? { requests: 0, bytes: 0, size: 0 };

  res.json({
    success: true,
    data: {
      user,
      projects,
      machines: machines.map(serializeMachine),
      insights: {
        projects: projects.length,
        liveProjects: projects.filter((project) => project.status === "active")
          .length,
        deployments: deploymentCount,
        trafficBytes: traffic.bytes ?? 0,
        requests: traffic.requests ?? 0,
        storageBytes: traffic.size ?? 0,
      },
      recentDeployments,
    },
  });
};

const updateUserSchema = z.object({
  blocked: z.boolean().optional(),
  isAdmin: z.boolean().optional(),
  planId: z.string().nullable().optional(),
});

export const updateUser = async (req: AuthRequest, res: Response) => {
  const { user_id } = req.params;
  if (!mongoose.isValidObjectId(user_id)) {
    return res.status(400).json({ error: "Invalid user id" });
  }

  const parsed = updateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid payload", details: parsed.error.flatten() });
  }

  const user = await User.findById(user_id);
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }

  if (req.dbUser && String(user._id) === String(req.dbUser._id)) {
    if (parsed.data.blocked === true) {
      return res.status(400).json({ error: "You cannot suspend your own account" });
    }
    if (parsed.data.isAdmin === false) {
      return res.status(400).json({ error: "You cannot remove your own admin role" });
    }
  }

  if (parsed.data.blocked !== undefined) user.blocked = parsed.data.blocked;
  if (parsed.data.isAdmin !== undefined) user.isAdmin = parsed.data.isAdmin;

  if (parsed.data.planId !== undefined) {
    if (parsed.data.planId === null) {
      user.plan = undefined;
    } else {
      if (!mongoose.isValidObjectId(parsed.data.planId)) {
        return res.status(400).json({ error: "Invalid plan id" });
      }
      const plan = await Plan.findById(parsed.data.planId);
      if (!plan) return res.status(404).json({ error: "Plan not found" });
      user.plan = plan._id;
    }
  }

  user.updatedAt = new Date();
  await user.save();

  res.json({ success: true, data: user });
};

export const listProjects = async (req: AuthRequest, res: Response) => {
  const { page, limit, skip } = pagination(req.query);
  const search = String(req.query.search ?? "").trim();
  const username = String(req.query.username ?? "").trim();
  const status = String(req.query.status ?? "all");

  const filter: Record<string, unknown> = {};
  if (username) filter.username = username;
  if (status !== "all") filter.status = status;
  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    filter.$or = [
      { name: regex },
      { username: regex },
      { production_url: regex },
      { clone_url: regex },
    ];
  }

  const [projects, total] = await Promise.all([
    Project.find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .select("-environments -command -webhook_secret")
      .lean(),
    Project.countDocuments(filter),
  ]);

  const ids = projects.map((project) => project._id);
  const legacyProjects = projects.map(({ name, username }) => ({ project_name: name, username }));
  const deploymentCounts = projects.length ? await Deployment.aggregate<{
    _id: { project?: mongoose.Types.ObjectId; name: string; username: string };
    total: number;
  }>([
    { $match: { $or: [
      { project: { $in: ids } },
      { project: null, $or: legacyProjects },
    ] } },
    { $group: {
      _id: { project: "$project", name: "$project_name", username: "$username" },
      total: { $sum: 1 },
    } },
  ]) : [];
  const countsByProject = new Map<string, number>();
  const legacyCounts = new Map<string, number>();
  for (const { _id, total } of deploymentCounts) {
    if (_id.project) {
      const id = String(_id.project);
      countsByProject.set(id, (countsByProject.get(id) ?? 0) + total);
    } else {
      legacyCounts.set(JSON.stringify([_id.username, _id.name]), total);
    }
  }

  res.json({
    success: true,
    data: projects.map((project) => ({
      ...project,
      deploymentCount: (countsByProject.get(String(project._id)) ?? 0) +
        (legacyCounts.get(JSON.stringify([project.username, project.name])) ?? 0),
    })),
    pagination: { total, page, limit, pages: Math.ceil(total / limit) },
  });
};

export const getProjectDetail = async (req: AuthRequest, res: Response) => {
  const { project_id } = req.params;
  if (!mongoose.isValidObjectId(project_id)) {
    return res.status(400).json({ error: "Invalid project id" });
  }

  const project = await Project.findById(project_id).select("-command -webhook_secret");
  if (!project) return res.status(404).json({ error: "Project not found" });

  const deploymentFilter = { $or: [
    { project: project._id },
    { project: null, project_name: project.name, username: project.username },
  ] };
  const [deployments, machine, stats, deploymentCount] = await Promise.all([
    Deployment.find(deploymentFilter)
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    project.machine ? Machine.findById(project.machine) : null,
    refreshProjectStats(project),
    Deployment.countDocuments(deploymentFilter),
  ]);

  const webhookUrl = `${req.protocol}://${req.get("host")}/api/webhooks/github/${project._id}`;

  res.json({
    success: true,
    data: {
      project: project.toObject(),
      deployments,
      machine: machine ? serializeMachine(machine) : null,
      stats,
      deploymentCount,
      webhook: {
        url: webhookUrl,
        auto_deploy: project.auto_deploy,
        branch: project.branch,
        verified: Boolean(project.webhook_verified_at),
        verified_at: project.webhook_verified_at ?? null,
      },
    },
  });
};

export const deleteProjectAsAdmin = async (
  req: AuthRequest,
  res: Response,
) => {
  const { project_id } = req.params;
  if (!mongoose.isValidObjectId(project_id)) {
    return res.status(400).json({ error: "Invalid project id" });
  }

  const project = await Project.findById(project_id);
  if (!project) return res.status(404).json({ error: "Project not found" });

  const result = await deleteProjectCompletely(project);
  res.json({
    success: true,
    message: `Project ${project.name} deleted`,
    deploymentsDeleted: result.deploymentsDeleted,
  });
};

export const streamProjectLogsAsAdmin = async (
  req: AuthRequest,
  res: Response,
) => {
  const { project_id } = req.params;
  if (!mongoose.isValidObjectId(project_id)) {
    res.write(`data: ${JSON.stringify({ error: "Invalid project id" })}\n\n`);
    res.end();
    return;
  }

  const project = await Project.findById(project_id);
  if (!project) {
    res.write(`data: ${JSON.stringify({ error: "Project not found" })}\n\n`);
    res.end();
    return;
  }

  await streamProjectLogs(project, res);
};

export const refreshAllProjectStats = async (_req: AuthRequest, res: Response) => {
  const projects = await Project.find({ status: "active" });
  const results = await Promise.allSettled(
    projects.map((project) => refreshProjectStats(project)),
  );

  const refreshed = results.filter((result) => result.status === "fulfilled").length;

  res.json({
    success: true,
    refreshed,
    failed: results.length - refreshed,
  });
};

export const updateProjectAsAdmin = async (req: AuthRequest, res: Response) => {
  const { project_id } = req.params;
  if (!mongoose.isValidObjectId(project_id)) {
    return res.status(400).json({ error: "Invalid project id" });
  }

  const schema = z.object({
    auto_deploy: z.boolean().optional(),
    branch: z.string().trim().min(1).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid payload" });
  }

  const project = await Project.findById(project_id);
  if (!project) return res.status(404).json({ error: "Project not found" });

  if (parsed.data.auto_deploy !== undefined) {
    project.auto_deploy = parsed.data.auto_deploy;
  }
  if (parsed.data.branch) project.branch = parsed.data.branch;
  await project.save();

  res.json({ success: true, data: { auto_deploy: project.auto_deploy, branch: project.branch } });
};

export const listAllMachines = async (req: AuthRequest, res: Response) => {
  const { page, limit, skip } = pagination(req.query);
  const ownerGroup = req.query.owner === "admin" || req.query.owner === "user" ? req.query.owner : "all";
  const adminIds = await User.distinct("_id", { isAdmin: true });
  const adminFilter = { owner: { $in: adminIds } };
  const userFilter = { owner: { $nin: adminIds } };
  const filter = ownerGroup === "admin" ? adminFilter
    : ownerGroup === "user" ? userFilter : {};
  const [machines, userMachines, adminMachines, ready, assignedProjects, defaultProjects] = await Promise.all([
    Machine.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Machine.countDocuments(userFilter),
    Machine.countDocuments(adminFilter),
    Machine.countDocuments({ status: "ready" }),
    Project.countDocuments({ machine: { $ne: null } }),
    Project.countDocuments({ machine: null }),
  ]);

  const ownerIds = [...new Set(machines.map((machine) => String(machine.owner)))];
  const [owners, projectCounts] = await Promise.all([
    User.find({ _id: { $in: ownerIds } })
      .select("username name email avatar_url blocked isAdmin")
      .lean(),
    Project.aggregate([
      { $match: { machine: { $in: machines.map((machine) => machine._id) } } },
      { $group: { _id: "$machine", total: { $sum: 1 } } },
    ]),
  ]);

  const ownerMap = new Map(owners.map((owner) => [String(owner._id), owner]));
  const countByMachine = new Map(
    projectCounts.map((entry) => [String(entry._id), entry.total]),
  );
  const total = ownerGroup === "admin" ? adminMachines : ownerGroup === "user" ? userMachines : adminMachines + userMachines;

  res.json({
    success: true,
    data: machines.map((machine) => ({
      ...serializeMachine(machine),
      owner: ownerMap.get(String(machine.owner)) ?? null,
      projectCount: countByMachine.get(String(machine._id)) ?? 0,
    })),
    ownerGroup,
    totals: { adminMachines, userMachines, ready, assignedProjects, defaultProjects },
    pagination: { total, page, limit, pages: Math.ceil(total / limit) },
  });
};

export const listDomains = async (req: AuthRequest, res: Response) => {
  const { page, limit, skip } = pagination(req.query);
  let dnsError: string | null = null;
  const [projects, zone] = await Promise.all([
    Project.find({ production_url: { $ne: "" } }).select("production_url").lean(),
    env.CF_ZONE_ID && env.CF_API_TOKEN
      ? readDomainZone().catch(() => {
          dnsError = "Cloudflare DNS could not be read. Check the zone ID and token permissions.";
          return null;
        })
      : Promise.resolve(null),
  ]);
  if (!zone && !dnsError) dnsError = "Cloudflare DNS is not configured.";
  const baseDomain = zone?.name ?? normalizeHostname(env.DOMAIN ?? "");
  const { rows, appCount } = baseDomain
    ? domainInventory(baseDomain, zone, projects)
    : { rows: [], appCount: 0 };

  res.json({
    data: rows.slice(skip, skip + limit),
    pagination: { total: rows.length, page, limit, pages: Math.ceil(rows.length / limit) },
    baseDomain,
    appCount,
    dnsError,
  });
};

export const getMachineDetail = async (req: AuthRequest, res: Response) => {
  const { machine_id } = req.params;
  if (!mongoose.isValidObjectId(machine_id)) {
    return res.status(400).json({ error: "Invalid machine id" });
  }

  const machine = await Machine.findById(machine_id);
  if (!machine) return res.status(404).json({ error: "Machine not found" });

  const [owner, projects] = await Promise.all([
    User.findById(machine.owner)
      .select("username name email avatar_url blocked isAdmin")
      .lean(),
    Project.find({ machine: machine._id })
      .select("name username type status production_url version")
      .lean(),
  ]);

  res.json({
    success: true,
    data: {
      ...serializeMachine(machine),
      owner,
      projects,
    },
  });
};

export const testMachineAsAdmin = async (req: AuthRequest, res: Response) => {
  if (!mongoose.isValidObjectId(req.params.machine_id)) {
    return res.status(400).json({ error: "Invalid machine id" });
  }
  const machine = await Machine.findById(req.params.machine_id);
  if (!machine) return res.status(404).json({ error: "Machine not found" });

  try {
    res.json({ success: true, ...(await checkMachineConnection(machine)) });
  } catch (error) {
    res.status(502).json({
      error: error instanceof Error ? error.message : "SSH connection failed",
    });
  }
};

function serializeDefaultMachine(machine: IDefaultMachine | null) {
  if (!machine) return { configured: false as const };

  return {
    configured: true as const,
    _id: String(machine._id),
    name: machine.name,
    host: machine.host,
    port: machine.port,
    username: machine.username,
    authType: machine.authType,
    scripts_path: machine.scripts_path,
    hasPassword: Boolean(machine.password_enc),
    hasPrivateKey: Boolean(machine.private_key_enc),
    updated_by_username: machine.updated_by_username,
    tested_at: machine.tested_at,
    prepared_at: machine.prepared_at,
    specs: machine.specs,
    last_error: machine.last_error,
    updatedAt: machine.updatedAt,
  };
}

const defaultMachineSchema = z.object({
  name: z.string().trim().min(1).optional(),
  host: z.string().trim().min(1, "Host is required"),
  port: z.coerce.number().int().min(1).max(65535).optional(),
  username: z.string().trim().min(1, "Username is required"),
  authType: z.enum(["password", "privateKey"]),
  password: z.string().optional(),
  privateKey: z.string().optional(),
  scriptsPath: z.string().trim().optional(),
});

export const getDefaultMachine = async (_req: AuthRequest, res: Response) => {
  const machine = await DefaultMachine.findOne({ key: "default" });
  res.json({ success: true, data: serializeDefaultMachine(machine) });
};

export const saveDefaultMachine = async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) return res.status(401).json({ error: "Unauthorized" });

  const parsed = defaultMachineSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid machine data",
      details: parsed.error.flatten(),
    });
  }
  const data = parsed.data;

  if (data.password && data.privateKey) {
    return res
      .status(400)
      .json({ error: "Provide either a password or a private key, not both" });
  }
  if (data.authType === "password" && data.privateKey) {
    return res
      .status(400)
      .json({ error: "authType is password but a private key was provided" });
  }
  if (data.authType === "privateKey" && data.password) {
    return res
      .status(400)
      .json({ error: "authType is privateKey but a password was provided" });
  }

  const machine =
    (await DefaultMachine.findOne({ key: "default" })) ??
    new DefaultMachine({ key: "default" });

  const newSecret =
    data.authType === "password" ? data.password : data.privateKey;
  const existingSecret =
    data.authType === "password"
      ? machine.password_enc
      : machine.private_key_enc;

  if (!newSecret && !existingSecret) {
    return res.status(400).json({
      error: `A ${
        data.authType === "password" ? "password" : "private key"
      } is required for ${data.authType} authentication`,
    });
  }

  const port = data.port ?? machine.port ?? 22;
  const scriptsPath = data.scriptsPath || machine.scripts_path;
  if (machine.host !== data.host || machine.port !== port ||
      machine.username !== data.username || machine.scripts_path !== scriptsPath) {
    machine.prepared_at = undefined;
    machine.specs = undefined;
    machine.tested_at = undefined;
  } else if (newSecret || data.authType !== machine.authType) {
    machine.tested_at = undefined;
  }
  machine.name = data.name || machine.name || "Default deployment server";
  machine.host = data.host;
  machine.port = port;
  machine.username = data.username;
  machine.authType = data.authType;
  machine.scripts_path = scriptsPath;

  if (data.authType === "password") {
    machine.password_enc = data.password
      ? encryptSecret(data.password)
      : machine.password_enc;
    machine.private_key_enc = "";
  } else {
    machine.private_key_enc = data.privateKey
      ? encryptSecret(data.privateKey)
      : machine.private_key_enc;
    machine.password_enc = "";
  }

  machine.updated_by_username = req.dbUser.username;
  machine.last_error = undefined;
  await machine.save();

  res.json({ success: true, data: serializeDefaultMachine(machine) });
};

export const testDefaultMachine = async (_req: AuthRequest, res: Response) => {
  const machine = await DefaultMachine.findOne({ key: "default" });
  if (!machine) {
    return res
      .status(404)
      .json({ error: "No default deployment machine is configured yet" });
  }

  const startedAt = Date.now();

  try {
    const connection = await resolveDefaultConnection();
    const result = await withConnection(connection, (client) =>
      execRemote(client, "echo DEVPILOT_OK && uname -a"),
    );

    if (!result.output.includes("DEVPILOT_OK")) {
      throw new Error(result.error || "Unexpected SSH response");
    }

    machine.tested_at = new Date();
    machine.last_error = undefined;
    await machine.save();

    res.json({
      success: true,
      latency_ms: Date.now() - startedAt,
      output: result.output.trim().split("\n").slice(-1)[0],
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "SSH connection failed";
    machine.last_error = message;
    await machine.save();
    res.status(502).json({ success: false, error: message });
  }
};

export const setMachineAsDefault = async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) return res.status(401).json({ error: "Unauthorized" });

  const { machine_id } = req.params;
  if (!mongoose.isValidObjectId(machine_id)) {
    return res.status(400).json({ error: "Invalid machine id" });
  }

  const source = await Machine.findById(machine_id);
  if (!source) {
    return res.status(404).json({ error: "Machine not found" });
  }

  const hasCredential =
    source.authType === "password"
      ? Boolean(source.password_enc)
      : Boolean(source.private_key_enc);

  if (!hasCredential) {
    return res.status(400).json({
      error: "Selected machine is missing stored SSH credentials",
    });
  }

  const defaultMachine =
    (await DefaultMachine.findOne({ key: "default" })) ??
    new DefaultMachine({ key: "default" });

  defaultMachine.name = source.name;
  defaultMachine.host = source.host;
  defaultMachine.port = source.port;
  defaultMachine.username = source.username;
  defaultMachine.authType = source.authType;
  defaultMachine.password_enc =
    source.authType === "password" ? source.password_enc || "" : "";
  defaultMachine.private_key_enc =
    source.authType === "privateKey" ? source.private_key_enc || "" : "";
  defaultMachine.scripts_path = source.scripts_path || "/opt/devpilot/scripts";
  defaultMachine.prepared_at = source.prepared_at;
  defaultMachine.specs = source.specs;
  defaultMachine.tested_at = undefined;
  defaultMachine.updated_by_username = req.dbUser.username;
  defaultMachine.last_error = undefined;
  await defaultMachine.save();

  res.json({ success: true, data: serializeDefaultMachine(defaultMachine) });
};

export const prepareDefaultMachine = async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) return res.status(401).json({ error: "Unauthorized" });

  const machine = await DefaultMachine.findOne({ key: "default" });
  if (!machine) {
    return res
      .status(404)
      .json({ error: "No default deployment machine is configured yet" });
  }

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Transfer-Encoding", "chunked");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("Cache-Control", "no-cache");
  res.flushHeaders();

  res.write(
    `Connecting to default machine ${machine.name} (${machine.username}@${machine.host}:${machine.port})...\n`,
  );

  let client: ReturnType<typeof openConnection> | undefined;
  try {
    const connection = await resolveDefaultConnection();
    client = openConnection(connection);
    await waitForReady(client);

    const script = buildPrepareScript({
      scriptsPath: connection.scriptsPath,
      sudoPassword: connection.password,
    });

    const result = await runScriptRemote(client, script, (chunk) =>
      res.write(chunk),
    );

    if (result.code !== 0) {
      const errorText =
        result.error.slice(-2000) || `Prepare exited with code ${result.code}`;
      machine.last_error = errorText;
      await machine.save();
      res.write(`\nMACHINE_STATUS:failed\n`);
      return;
    }

    machine.tested_at = new Date();
    machine.prepared_at = machine.tested_at;
    machine.specs = parseSpecsOutput(result.output) ?? undefined;
    machine.last_error = undefined;
    await machine.save();
    res.write(`\nMACHINE_STATUS:ready\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Prepare failed";
    machine.last_error = message;
    await machine.save();
    res.write(`\nERROR: ${message}\n`);
    res.write(`MACHINE_STATUS:failed\n`);
  } finally {
    client?.end();
    res.end();
  }
};

const planSchema = z.object({
  name: z.string().trim().min(1),
  slug: z.string().trim().min(1),
  description: z.string().optional(),
  price: z.number().min(0).optional(),
  currency: z.string().trim().optional(),
  interval: z.enum(["month", "year"]).optional(),
  limits: z
    .object({
      projects: z.number().min(0),
      deploymentsPerMonth: z.number().min(0),
      machines: z.number().min(0),
      customDomains: z.number().min(0),
    })
    .partial()
    .optional(),
  features: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});

export const listPlans = async (_req: AuthRequest, res: Response) => {
  const plans = await Plan.find({}).sort({ price: 1 }).lean();

  const counts = await User.aggregate([
    { $match: { plan: { $ne: null } } },
    { $group: { _id: "$plan", users: { $sum: 1 } } },
  ]);
  const countsByPlan = new Map(
    counts.map((entry) => [String(entry._id), entry.users]),
  );

  res.json({
    success: true,
    data: plans.map((plan) => ({
      ...plan,
      subscriberCount: countsByPlan.get(String(plan._id)) ?? 0,
    })),
  });
};

export const createPlan = async (req: AuthRequest, res: Response) => {
  const parsed = planSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid plan", details: parsed.error.flatten() });
  }

  const slug = parsed.data.slug.toLowerCase();
  const exists = await Plan.findOne({ slug });
  if (exists) return res.status(409).json({ error: "A plan with this slug already exists" });

  if (parsed.data.isDefault) {
    await Plan.updateMany({}, { $set: { isDefault: false } });
  }

  const plan = await Plan.create({ ...parsed.data, slug });
  res.status(201).json({ success: true, data: plan });
};

export const updatePlan = async (req: AuthRequest, res: Response) => {
  const { plan_id } = req.params;
  if (!mongoose.isValidObjectId(plan_id)) {
    return res.status(400).json({ error: "Invalid plan id" });
  }

  const parsed = planSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid plan", details: parsed.error.flatten() });
  }

  if (parsed.data.isDefault) {
    await Plan.updateMany({ _id: { $ne: plan_id } }, { $set: { isDefault: false } });
  }

  const plan = await Plan.findByIdAndUpdate(
    plan_id,
    {
      ...parsed.data,
      ...(parsed.data.slug ? { slug: parsed.data.slug.toLowerCase() } : {}),
    },
    { new: true, runValidators: true },
  );
  if (!plan) return res.status(404).json({ error: "Plan not found" });

  res.json({ success: true, data: plan });
};

export const deletePlan = async (req: AuthRequest, res: Response) => {
  const { plan_id } = req.params;
  if (!mongoose.isValidObjectId(plan_id)) {
    return res.status(400).json({ error: "Invalid plan id" });
  }

  const plan = await Plan.findById(plan_id);
  if (!plan) return res.status(404).json({ error: "Plan not found" });

  const subscribers = await User.countDocuments({ plan: plan._id });
  if (subscribers > 0) {
    return res.status(409).json({
      error: `${subscribers} user(s) are on this plan. Move them before deleting.`,
    });
  }
  if (plan.isDefault) {
    return res.status(400).json({ error: "The default plan cannot be deleted" });
  }

  await Plan.deleteOne({ _id: plan._id });
  res.json({ success: true, message: "Plan deleted" });
};

export const getSettings = async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) return res.status(401).json({ error: "Unauthorized" });

  const settings = await AdminSettings.findOneAndUpdate(
    { user: req.dbUser._id },
    {
      $setOnInsert: {
        user: req.dbUser._id,
        username: req.dbUser.username,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );

  res.json({ success: true, data: settings });
};

const settingsSchema = z.object({
  emailNotifications: z.boolean().optional(),
  deploymentAlerts: z.boolean().optional(),
  securityAlerts: z.boolean().optional(),
  maintenanceMode: z.boolean().optional(),
  allowSignups: z.boolean().optional(),
  requireEmailVerification: z.boolean().optional(),
  platformName: z.string().trim().min(1).optional(),
  platformUrl: z.string().trim().optional(),
});

export const updateSettings = async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) return res.status(401).json({ error: "Unauthorized" });

  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid settings", details: parsed.error.flatten() });
  }

  const settings = await AdminSettings.findOneAndUpdate(
    { user: req.dbUser._id },
    {
      $set: parsed.data,
      $setOnInsert: {
        user: req.dbUser._id,
        username: req.dbUser.username,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );

  res.json({ success: true, data: settings });
};

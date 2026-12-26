import { Response } from "express";
import { AuthRequest } from "../types";
import { AppError } from "../middlewares/errorHandler";

import Project from "../models/Project";
import {
  detectRepositoryApps,
  DetectionError,
} from "../utils/detectProject";

export const getProjectsList = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) {
    throw new AppError("Unauthorized: User not authenticated", 401);
  }
  const projectsList = await Project.find({ username: user.username });
  res
    .status(200)
    .json({ data: projectsList, message: "Getting projects list successfully", success: true });
};

export const detectProjectType = async (req: AuthRequest, res: Response) => {
  const token = req.cookies?.access_token as string | undefined;
  if (!req.user) {
    throw new AppError("Unauthorized: User not authenticated", 401);
  }
  if (!token) {
    throw new AppError(
      "GitHub access is missing. Sign in with GitHub again to scan repositories.",
      400,
    );
  }

  const repo = String(req.query.repo ?? "").trim();
  if (!repo) {
    throw new AppError("repo query parameter is required", 400);
  }
  const owner = String(req.query.owner ?? req.user.username).trim();
  const branch = String(req.query.branch ?? "").trim() || undefined;

  try {
    const result = await detectRepositoryApps({ token, owner, repo, branch });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error instanceof DetectionError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    throw error;
  }
};

export const getProjectById = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  if (!user) {
    throw new AppError("Unauthorized: User not authenticated", 401);
  }

  const projectId = req.params.project_id;
  if (!projectId) {
    throw new AppError("Project ID is required", 400);
  }

  const project = await Project.findOne({ _id: projectId, username: user.username });
  if (!project) {
    throw new AppError("Project not found", 404);
  }

  res
    .status(200)
    .json({ data: project, message: "Getting project by ID successfully", success: true });
};

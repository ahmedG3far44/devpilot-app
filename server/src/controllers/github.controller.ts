import { NextFunction, Request, Response } from "express";
import { AuthRequest } from "../types";

export const githubWebhookController = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const github_token = req.user?.github_token;
    

    console.log("GITHUB WEBHOOK TOKEN : ", github_token);
    res.status(200).json({ message: "webhook controller" });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: (error as Error).message,
      error: `${(error as Error).name} | Internal Server Error 500`,
    });
  }
};

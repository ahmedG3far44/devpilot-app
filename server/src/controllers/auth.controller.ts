import dotenv from "dotenv";
import { Request, Response, CookieOptions } from "express";
import { z } from "zod";

import env from "../config/env";
import jwt from "jsonwebtoken";
import User, { IUser } from "../models/User";
import Plan from "../models/Plan";
import { AuthRequest } from "../types";
import { verifyPassword } from "../utils/password";

dotenv.config();

const sessionCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "none",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};
const { httpOnly, secure, sameSite } = sessionCookieOptions;
const clearSessionCookieOptions = { httpOnly, secure, sameSite };

function publicUser(user: IUser) {
  const object = user.toObject() as Record<string, unknown>;
  delete object.passwordHash;
  delete object.__v;
  return object;
}

export const githubCallback = async (req: Request, res: Response) => {
  try {
    const code = req.query.code as string;

    if (!code) {
      return res.status(400).json({ error: "Missing GitHub code" });
    }

    const tokenResponse = await fetch(
      "https://github.com/login/oauth/access_token",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: env.AUTH_GITHUB_CLIENT_ID,
          client_secret: env.AUTH_GITHUB_CLIENT_SECRET,
          code,
        }),
      },
    );

    const tokenData = await tokenResponse.json();

    const access_token = tokenData.access_token;

    if (!access_token) {
      return res.status(400).json({
        error: `Failed to retrieve GitHub access token ${tokenData.error}`,
      });
    }

    const userResponse = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${access_token}`,
        "User-Agent": "node-fetch",
      },
    });
    const githubUser = await userResponse.json();

    const { id, name, login, avatar_url, repos_url, location, bio, email } =
      githubUser;

    if (!id || typeof login !== "string" || !login) {
      return res.status(502).json({ error: "GitHub user identity unavailable" });
    }

    // GitHub omits the email when the user keeps it private. Never store an
    // empty string: the unique+sparse index still indexes "", so the second
    // such account would fail with E11000 duplicate key.
    const normalizedEmail = typeof email === "string" ? email.trim() : "";

    const existingUser = await User.findOne({ githubId: id, authProvider: { $ne: "local" } });

    if (existingUser?.blocked) {
      return res.redirect(`${env.CLIENT_URL}/login?auth=blocked`);
    }

    let isAdmin = false;

    if (!existingUser) {
      const defaultPlan = await Plan.findOne({ isDefault: true });
      await User.create({
        githubId: id,
        name,
        username: login,
        ...(normalizedEmail ? { email: normalizedEmail } : {}),
        avatar_url,
        repos_url,
        location,
        bio,
        plan: defaultPlan?._id,
        lastLoginAt: new Date(),
      });
      console.log("New user created in the database!!");
    } else {
      existingUser.githubId = id;
      existingUser.username = login;
      existingUser.name = name || existingUser.name;
      if (normalizedEmail) {
        existingUser.email = normalizedEmail;
      }
      existingUser.avatar_url = avatar_url;
      existingUser.repos_url = repos_url;
      existingUser.location = location;
      existingUser.bio = bio;
      existingUser.lastLoginAt = new Date();
      await existingUser.save();
      isAdmin = existingUser.isAdmin;
    }

    const jwtToken = jwt.sign(
      {
        id,
        name,
        username: login,
        avatar_url,
        repos_url,
        location,
        bio,
      },
      env.JWT_SECRET!,
      { expiresIn: "7d" },
    );

    res.cookie("session", jwtToken, sessionCookieOptions);
    res.cookie("access_token", access_token, sessionCookieOptions);

    return res.redirect(
      `${env.CLIENT_URL}${isAdmin ? "/dashboard" : "/user"}`,
    );
  } catch (error) {
    console.error("GitHub auth error:", (error as Error).message);
    res
      .status(500)
      .json({ error: "GitHub authentication failed. Please try again" });
  }
};

const passwordLoginSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});

export const passwordLogin = async (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = passwordLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: "Username and password are required" });
  }

  const { username, password } = parsed.data;

  try {
    const user = await User.findOne({ username }).select("+passwordHash");

    if (!user || !user.passwordHash) {
      return res.status(401).json({ error: "Invalid username or password" });
    }

    if (!verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: "Invalid username or password" });
    }

    if (user.blocked) {
      return res
        .status(403)
        .json({ error: "Account suspended. Contact support." });
    }

    const lastLoginAt = new Date();
    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt } });
    user.lastLoginAt = lastLoginAt;

    const jwtToken = jwt.sign(
      {
        id: user.githubId,
        name: user.name,
        username: user.username,
        avatar_url: user.avatar_url,
        repos_url: user.repos_url,
        location: user.location,
        bio: user.bio,
      },
      env.JWT_SECRET!,
      { expiresIn: "7d" },
    );

    res.cookie("session", jwtToken, sessionCookieOptions);

    res.clearCookie("access_token", clearSessionCookieOptions);
    return res.json({ success: true, user: publicUser(user) });
  } catch (error) {
    console.error("Password login error:", (error as Error).message);
    return res.status(500).json({ error: "Login failed. Please try again" });
  }
};

export const getUserSessionData = async (req: AuthRequest, res: Response) => {
  try {
    const userFromToken = req.user;
    if (!userFromToken || !userFromToken.username) {
      return res.status(401).json({ authenticated: false });
    }

    const user = await User.findOne({ username: userFromToken.username });

    if (!user) {
      return res
        .status(404)
        .json({ authenticated: false, error: "User not found in database" });
    }

    return res.json({ authenticated: true, user });
  } catch (error) {
    console.error("Session data error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
};

export const logout = async (req: Request, res: Response) => {
  try {
    res.clearCookie("access_token", clearSessionCookieOptions);
    res.clearCookie("session", clearSessionCookieOptions);
    res.json({ success: true });
  } catch (error) {
    console.error("GitHub auth error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
};

import { Router } from "express";
import crypto from "node:crypto";
import bcrypt from "bcrypt";
import User from "../models/User.js";
import { authenticate, createToken } from "../middleware/authenticate.js";
import { authRateLimit } from "../middleware/rateLimit.js";
import { validateCredentials } from "../validators/authValidation.js";

const router = Router();
const dummyPasswordHashPromise = bcrypt.hash("not-a-real-password", 12);

function safeUser(user) {
  return { id: user.id, email: user.email, role: user.role };
}

function inviteCodeMatches(provided, configured) {
  if (!provided || !configured) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(configured, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

router.post("/register", authRateLimit, async (req, res, next) => {
  try {
    const { email, password, inviteCode, errors } = validateCredentials(req.body || {}, true);
    if (Object.keys(errors).length) {
      return res.status(400).json({ error: "Please correct the highlighted fields.", fields: errors });
    }

    let role = "reporter";
    const configuredInviteCode = (process.env.DEVELOPER_INVITE_CODE || "").trim();
    if (inviteCode) {
      if (!configuredInviteCode || !inviteCodeMatches(inviteCode, configuredInviteCode)) {
        return res.status(403).json({
          error: "Invalid developer invite code.",
          fields: { inviteCode: "The invite code is invalid." },
        });
      }
      role = "developer";
    }

    const existing = await User.exists({ email });
    if (existing) {
      return res.status(409).json({
        error: "An account with this email already exists.",
        fields: { email: "This email is already registered." },
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ email, passwordHash, role });
    const token = createToken({ id: user.id, email: user.email, role: user.role });
    return res.status(201).json({ token, user: safeUser(user) });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: "An account with this email already exists." });
    }
    return next(error);
  }
});

router.post("/login", authRateLimit, async (req, res, next) => {
  try {
    const { email, password, errors } = validateCredentials(req.body || {}, false);
    if (Object.keys(errors).length) {
      return res.status(400).json({ error: "Please correct the highlighted fields.", fields: errors });
    }

    const user = await User.findOne({ email }).select("+passwordHash");
    const passwordHash = user ? user.passwordHash : await dummyPasswordHashPromise;
    const passwordMatches = await bcrypt.compare(password, passwordHash);
    if (!user || !passwordMatches) {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }

    const token = createToken({ id: user.id, email: user.email, role: user.role });
    return res.status(200).json({ token, user: safeUser(user) });
  } catch (error) {
    return next(error);
  }
});

router.get("/me", authenticate, (req, res) => {
  res.json({ user: req.user });
});

export default router;

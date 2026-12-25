import jwt from "jsonwebtoken";

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET must be set to at least 32 characters");
  }
  return secret;
}

export function authenticate(req, res, next) {
  const authorization = req.get("authorization");
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);

  if (!match) {
    return res.status(401).json({ error: "A valid bearer token is required" });
  }

  try {
    const claims = jwt.verify(match[1], getJwtSecret(), { algorithms: ["HS256"] });
    if (
      typeof claims !== "object" ||
      typeof claims.sub !== "string" ||
      !["reporter", "developer"].includes(claims.role)
    ) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }

    req.user = { id: claims.sub, email: claims.email, role: claims.role };
    return next();
  } catch (error) {
    if (error.message.startsWith("JWT_SECRET")) {
      return next(error);
    }
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

export function requireRole(...roles) {
  return function roleMiddleware(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ error: "Authentication required" });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: "Insufficient permissions for this action" });
    }
    return next();
  };
}

export function createToken(user) {
  return jwt.sign(
    { email: user.email, role: user.role },
    getJwtSecret(),
    { algorithm: "HS256", subject: String(user.id), expiresIn: process.env.JWT_EXPIRES_IN || "1h" },
  );
}

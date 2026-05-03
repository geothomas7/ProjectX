import type { Request, Response, NextFunction } from "express";

/**
 * Internal service-to-service auth for Agent X. The api-server (and any
 * other internal caller) must present `x-agent-x-token` matching
 * AGENT_X_INTERNAL_TOKEN. In dev, an empty token is accepted to keep
 * local boot frictionless — production deployments MUST set the env var.
 */
export function getInternalToken(): string {
  const t = process.env.AGENT_X_INTERNAL_TOKEN ?? "";
  return t.trim();
}

export function requireInternalToken(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const expected = getInternalToken();
  // Dev-only escape hatch: if no token is configured, allow all callers.
  // Logged once at boot in app.ts so operators see the warning.
  if (expected === "" && process.env.NODE_ENV !== "production") {
    next();
    return;
  }
  const provided = (req.header("x-agent-x-token") ?? "").trim();
  if (!provided || provided !== expected) {
    res.status(401).json({ error: "unauthorized", message: "Invalid Agent X token" });
    return;
  }
  next();
}

 import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { handleDemo } from "./routes/demo";
import { handleResolveLogin } from "./routes/auth-lookup";

export function createServer() {
  const app = express();

  // Middleware
  // Only our own site may call the API from a browser. Set ALLOWED_ORIGINS
  // (comma separated) when deploying; same-origin requests always work.
  const allowed = (process.env.ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)),
    }),
  );
  app.disable("x-powered-by");
  app.use(express.json({ limit: "20kb" }));
  app.use(cookieParser());
  app.use(express.urlencoded({ extended: true }));

  // Example API routes
  app.get("/api/ping", (_req, res) => {
    const ping = process.env.PING_MESSAGE ?? "ping";
    res.json({ message: ping });
  });

  app.get("/api/demo", handleDemo);
  app.post("/api/auth/resolve-login", handleResolveLogin);

  return app;
}

// Note: dotenv is NOT needed in Vercel serverless - env vars are injected automatically
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "../server/routes.js";

// Create Express app
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// Logging middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  const path = req.path;
  res.on("finish", () => {
    if (path.startsWith("/api")) {
      console.log(req.method, path, res.statusCode, Date.now() - start, "ms");
    }
  });
  next();
});

// Register API routes
let setupPromise: Promise<unknown> | undefined;
async function setupRoutes() {
  setupPromise ??= registerRoutes(app).catch(error => {
    setupPromise = undefined;
    throw error;
  });
  await setupPromise;
}

// Simple diagnostic endpoint that doesn't require any dependencies
app.get("/api/ping", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Diagnostic route
app.get("/api/health", async (_req, res) => {
  const timestamp = new Date().toISOString();
  const databaseUrlSet = !!process.env.DATABASE_URL;

  if (!process.env.DATABASE_URL) {
    return res.status(500).json({
      status: "error",
      database: "disconnected",
      databaseUrlSet,
      message: "DATABASE_URL is not configured.",
      timestamp,
    });
  }

  try {
    const { pool: dbPool } = await import("../server/db.js");
    await dbPool!.query("SELECT 1 as connected");
    return res.json({
      status: "ok",
      database: "connected",
      databaseUrlSet,
      timestamp,
    });
  } catch (error: any) {
    console.error("Health check DB error:", error);
    return res.status(500).json({
      status: "error",
      database: "disconnected",
      databaseUrlSet,
      message: "Database connection failed.",
      timestamp,
    });
  }
});

// Error handler
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  const status = err.status || err.statusCode || 500;
  const message = err.message || "Internal Server Error";

  console.error('Error:', err);
  res.status(status).json({ message });
});

// Vercel serverless function handler
export default async function handler(req: Request, res: Response) {
  try {
    // Check critical environment variables before initialization
    if (!process.env.DATABASE_URL) {
      console.error('CRITICAL: DATABASE_URL is not set in Vercel environment variables');
      return res.status(500).json({
        error: 'Database configuration missing',
        message: 'DATABASE_URL environment variable is not configured. Please add it in Vercel Project Settings > Environment Variables',
        hint: 'Go to https://vercel.com/your-project/settings/environment-variables',
        timestamp: new Date().toISOString()
      });
    }

    if (!process.env.SESSION_SECRET) {
      console.error('WARNING: SESSION_SECRET is not set, using default (INSECURE)');
    }

    await setupRoutes();
    return app(req, res);
  } catch (error: any) {
    console.error('Serverless function initialization error:', error);
    console.error('Error stack:', error.stack);

    return res.status(500).json({
      error: 'Function initialization failed',
      message: error.message || 'Unknown error occurred',
      details: process.env.NODE_ENV === 'development' ? error.stack : undefined,
      timestamp: new Date().toISOString(),
      hint: 'Check Vercel Function Logs for detailed error information'
    });
  }
}

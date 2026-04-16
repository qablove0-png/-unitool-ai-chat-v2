import { Router, type Request, type Response } from "express";
import type { WebSocketServer } from "ws";
import {
  getAllAccounts,
  addChatMessage,
  getChatHistory,
  clearChatHistory,
  getActiveAccount,
} from "./db.js";
import { registerAccount, sendChatMessage } from "./accountManager.js";

export const logs: Array<{ time: string; msg: string }> = [];

export function log(msg: string, broadcast: (data: object) => void) {
  const entry = { time: new Date().toISOString(), msg };
  logs.push(entry);
  if (logs.length > 200) logs.shift();
  console.log(msg);
  broadcast({ type: "log", ...entry });
}

export function createUnitoolRouter(broadcast: (data: object) => void) {
  const router = Router();

  router.get("/api/accounts", (_req: Request, res: Response) => {
    res.json(getAllAccounts());
  });

  router.post("/api/accounts/register", async (_req: Request, res: Response) => {
    log("[API] Starting account registration...", broadcast);
    try {
      const result = await registerAccount((msg) => log(msg, broadcast));
      if (result) {
        broadcast({ type: "account_added", email: result.email, credits: result.credits });
        res.json({ success: true, account: result });
      } else {
        res.status(500).json({ success: false, error: "Registration failed" });
      }
    } catch (err) {
      log(`[API] Register error: ${(err as Error).message}`, broadcast);
      res.status(500).json({ success: false, error: (err as Error).message });
    }
  });

  router.post("/api/chat", async (req: Request, res: Response) => {
    const { model, message } = req.body as { model?: string; message?: string };
    if (!model || !message) {
      res.status(400).json({ error: "model and message required" });
      return;
    }

    const validModels = ["gemini", "claude"];
    if (!validModels.includes(model)) {
      res.status(400).json({ error: "Invalid model. Use gemini or claude" });
      return;
    }

    log(`[CHAT] Sending to ${model}: ${message.substring(0, 60)}...`, broadcast);

    try {
      const result = await sendChatMessage(model, message, (msg) => log(msg, broadcast));
      addChatMessage(null, model, "user", message);
      addChatMessage(null, model, "assistant", result.response);
      broadcast({ type: "chat_update", model, role: "assistant", content: result.response, credits: result.credits });
      res.json({ success: true, response: result.response, credits: result.credits, email: result.email });
    } catch (err) {
      log(`[CHAT] Error: ${(err as Error).message}`, broadcast);
      res.status(500).json({ success: false, error: (err as Error).message });
    }
  });

  router.get("/api/chat/history/:model", (req: Request, res: Response) => {
    res.json(getChatHistory(req.params.model, 100));
  });

  router.delete("/api/chat/history/:model", (req: Request, res: Response) => {
    clearChatHistory(req.params.model);
    res.json({ success: true });
  });

  router.get("/api/logs", (_req: Request, res: Response) => {
    res.json(logs.slice(-100));
  });

  router.get("/api/status", (_req: Request, res: Response) => {
    const active = getActiveAccount();
    res.json({
      activeAccount: active ? active.email : null,
      credits: active ? active.credits : 0,
      totalAccounts: getAllAccounts().length,
    });
  });

  router.get("/api/healthz", (_req: Request, res: Response) => {
    res.json({ status: "ok" });
  });

  return router;
}

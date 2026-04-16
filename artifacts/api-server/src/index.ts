import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import app from "./app.js";
import { logger } from "./lib/logger.js";
import { createUnitoolRouter, log as unitoolLog } from "./unitool/routes.js";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error("PORT environment variable is required but was not provided.");
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const server = createServer(app);
const wss = new WebSocketServer({ server });

function broadcast(data: object) {
  const str = JSON.stringify(data);
  wss.clients.forEach((client) => {
    if (client.readyState === 1) client.send(str);
  });
}

wss.on("connection", (ws) => {
  ws.send(JSON.stringify({ type: "connected", msg: "WebSocket connected" }));
});

app.use(createUnitoolRouter(broadcast));

server.listen(port, () => {
  logger.info({ port }, "Server listening");
  unitoolLog("[SERVER] Unitool AI Dashboard started", broadcast);
});

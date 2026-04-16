const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');
const http = require('http');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const {
  addAccount, getActiveAccount, getAllAccounts,
  markAccountDepleted, updateAccountToken, updateAccountCredits,
  addChatMessage, getChatHistory, clearChatHistory
} = require('./db');

const { registerAccount, sendChatMessage } = require('./automation/accountManager');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const logs = [];
function log(msg) {
  const entry = { time: new Date().toISOString(), msg };
  logs.push(entry);
  if (logs.length > 200) logs.shift();
  console.log(msg);
  broadcast({ type: 'log', ...entry });
}

function broadcast(data) {
  const str = JSON.stringify(data);
  wss.clients.forEach(client => {
    if (client.readyState === 1) client.send(str);
  });
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'connected', msg: 'WebSocket connected' }));
});

app.get('/api/accounts', (req, res) => {
  res.json(getAllAccounts());
});

app.post('/api/accounts/register', async (req, res) => {
  log('[API] Starting account registration...');
  try {
    const result = await registerAccount(log);
    if (result) {
      broadcast({ type: 'account_added', email: result.email, credits: result.credits });
      res.json({ success: true, account: result });
    } else {
      res.status(500).json({ success: false, error: 'Registration failed' });
    }
  } catch (err) {
    log(`[API] Register error: ${err.message}`);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/chat', async (req, res) => {
  const { model, message } = req.body;
  if (!model || !message) return res.status(400).json({ error: 'model and message required' });

  const validModels = ['gemini', 'claude'];
  if (!validModels.includes(model)) return res.status(400).json({ error: 'Invalid model. Use gemini or claude' });

  log(`[CHAT] Sending to ${model}: ${message.substring(0, 60)}...`);

  try {
    const result = await sendChatMessage(model, message, log);
    addChatMessage(null, model, 'user', message);
    addChatMessage(null, model, 'assistant', result.response);
    broadcast({ type: 'chat_update', model, role: 'assistant', content: result.response, credits: result.credits });
    res.json({ success: true, response: result.response, credits: result.credits, email: result.email });
  } catch (err) {
    log(`[CHAT] Error: ${err.message}`);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/chat/history/:model', (req, res) => {
  const { model } = req.params;
  res.json(getChatHistory(model, 100));
});

app.delete('/api/chat/history/:model', (req, res) => {
  clearChatHistory(req.params.model);
  res.json({ success: true });
});

app.get('/api/logs', (req, res) => {
  res.json(logs.slice(-100));
});

app.get('/api/status', (req, res) => {
  const active = getActiveAccount();
  res.json({
    activeAccount: active ? active.email : null,
    credits: active ? active.credits : 0,
    totalAccounts: getAllAccounts().length
  });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
  log('[SERVER] Unitool AI Dashboard started');
});

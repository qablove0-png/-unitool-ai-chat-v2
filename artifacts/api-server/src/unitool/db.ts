import Database from "better-sqlite3";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const db = new Database(path.join(__dirname, "..", "..", "unitool_accounts.db"));

db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    token TEXT,
    credits INTEGER DEFAULT 0,
    status TEXT DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_used DATETIME
  );

  CREATE TABLE IF NOT EXISTS chat_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER,
    model TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (account_id) REFERENCES accounts(id)
  );
`);

export function addAccount(email: string, password: string, token: string, credits: number) {
  const stmt = db.prepare(
    "INSERT OR REPLACE INTO accounts (email, password, token, credits, status) VALUES (?, ?, ?, ?, ?)"
  );
  return stmt.run(email, password, token, credits, "active");
}

export function getActiveAccount() {
  return db.prepare("SELECT * FROM accounts WHERE status = 'active' AND (credits IS NULL OR credits > 0) ORDER BY last_used ASC LIMIT 1").get() as Record<string, unknown> | undefined;
}

export function getAllAccounts() {
  return db.prepare("SELECT * FROM accounts ORDER BY created_at DESC").all();
}

export function updateAccountToken(id: number, token: string) {
  db.prepare("UPDATE accounts SET token = ?, last_used = CURRENT_TIMESTAMP WHERE id = ?").run(token, id);
}

export function updateAccountCredits(id: number, credits: number) {
  db.prepare("UPDATE accounts SET credits = ? WHERE id = ?").run(credits, id);
}

export function markAccountDepleted(id: number) {
  db.prepare("UPDATE accounts SET status = 'depleted' WHERE id = ?").run(id);
}

export function addChatMessage(accountId: number | null, model: string, role: string, content: string) {
  db.prepare("INSERT INTO chat_history (account_id, model, role, content) VALUES (?, ?, ?, ?)").run(accountId, model, role, content);
}

export function getChatHistory(model: string, limit = 50) {
  return (db.prepare("SELECT * FROM chat_history WHERE model = ? ORDER BY id DESC LIMIT ?").all(model, limit) as Record<string, unknown>[]).reverse();
}

export function clearChatHistory(model: string) {
  db.prepare("DELETE FROM chat_history WHERE model = ?").run(model);
}

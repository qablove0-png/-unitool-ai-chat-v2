const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'accounts.db'));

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

function addAccount(email, password, token, credits) {
  const stmt = db.prepare(
    'INSERT OR REPLACE INTO accounts (email, password, token, credits, status) VALUES (?, ?, ?, ?, ?)'
  );
  return stmt.run(email, password, token, credits, 'active');
}

function getActiveAccount() {
  return db.prepare("SELECT * FROM accounts WHERE status = 'active' AND (credits IS NULL OR credits > 0) ORDER BY last_used ASC LIMIT 1").get();
}

function getAllAccounts() {
  return db.prepare('SELECT * FROM accounts ORDER BY created_at DESC').all();
}

function updateAccountToken(id, token) {
  db.prepare('UPDATE accounts SET token = ?, last_used = CURRENT_TIMESTAMP WHERE id = ?').run(token, id);
}

function updateAccountCredits(id, credits) {
  db.prepare('UPDATE accounts SET credits = ? WHERE id = ?').run(credits, id);
}

function markAccountDepleted(id) {
  db.prepare("UPDATE accounts SET status = 'depleted' WHERE id = ?").run(id);
}

function addChatMessage(accountId, model, role, content) {
  db.prepare('INSERT INTO chat_history (account_id, model, role, content) VALUES (?, ?, ?, ?)').run(accountId, model, role, content);
}

function getChatHistory(model, limit = 50) {
  return db.prepare('SELECT * FROM chat_history WHERE model = ? ORDER BY id DESC LIMIT ?').all(model, limit).reverse();
}

function clearChatHistory(model) {
  db.prepare('DELETE FROM chat_history WHERE model = ?').run(model);
}

module.exports = {
  addAccount, getActiveAccount, getAllAccounts,
  updateAccountToken, updateAccountCredits, markAccountDepleted,
  addChatMessage, getChatHistory, clearChatHistory
};

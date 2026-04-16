import { newContext } from "./browser.js";
import {
  addAccount,
  getActiveAccount,
  markAccountDepleted,
  updateAccountCredits,
} from "./db.js";

const SITE_BASE = "https://unitool.ai";
const REGISTER_URL = "https://unitool.ai/ru/entry";

const MODEL_URLS: Record<string, string> = {
  gemini: "/ru/gemini/gemini-3.1-pro/new-chat",
  claude: "/ru/claude/claude-opus-4-6/new-chat",
};

function generateEmail(): string {
  const prefix = "user" + Math.random().toString(36).substring(2, 12);
  const domains = ["gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "proton.me"];
  return `${prefix}@${domains[Math.floor(Math.random() * domains.length)]}`;
}

function generatePassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";
  const special = "!@#$";
  let pass =
    upper[Math.floor(Math.random() * upper.length)] +
    lower[Math.floor(Math.random() * lower.length)] +
    digits[Math.floor(Math.random() * digits.length)] +
    special[Math.floor(Math.random() * special.length)];
  const all = upper + lower + digits;
  for (let i = 0; i < 10; i++) pass += all[Math.floor(Math.random() * all.length)];
  return pass.split("").sort(() => Math.random() - 0.5).join("");
}

interface Session {
  context: Awaited<ReturnType<typeof newContext>>;
  page: Awaited<ReturnType<Awaited<ReturnType<typeof newContext>>["newPage"]>>;
  accountId: number;
  email: string;
}

const sessions: Record<string, Session | null> = { gemini: null, claude: null };
const modelQueues: Record<string, Promise<unknown>> = {
  gemini: Promise.resolve(),
  claude: Promise.resolve(),
};

function withModelLock<T>(model: string, fn: () => Promise<T>): Promise<T> {
  const next = (modelQueues[model] as Promise<void>).then(() => fn()).catch((err) => { throw err; });
  modelQueues[model] = (next as Promise<unknown>).catch(() => {});
  return next;
}

type LogFn = (msg: string) => void;

async function dismissModals(page: Session["page"]): Promise<void> {
  const closeTexts = [
    "Продолжить пользоваться сервисом",
    "Закрыть, больше не напоминать",
    "Закрыть", "Пропустить", "Начать",
    "OK", "Ок", "Принять", "Close",
  ];
  for (const text of closeTexts) {
    try {
      const el = await page.$(`button:has-text("${text}"), a:has-text("${text}")`);
      if (el) { await el.click(); await page.waitForTimeout(600); }
    } catch {}
  }
  try {
    const xBtn = await page.$('button[aria-label="Close"], button[aria-label="close"], button:has-text("×"), .modal button[class*="close"]');
    if (xBtn) { await xBtn.click(); await page.waitForTimeout(400); }
  } catch {}
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(300);
}

async function isTokensExhausted(page: Session["page"]): Promise<boolean> {
  try {
    return await page.evaluate(() => {
      const body = document.body.innerText || "";
      return body.includes("Закончились бесплатные токены") || body.includes("Продолжить пользоваться сервисом");
    });
  } catch {
    return false;
  }
}

async function getCreditsViaAPI(page: Session["page"]): Promise<number> {
  try {
    const result = await page.evaluate(async () => {
      const r = await fetch("/api/user/billing-accounts");
      if (!r.ok) return 0;
      const d = await r.json() as { accounts?: { value?: number }[] };
      const accounts = d.accounts || [];
      return accounts.reduce((sum, a) => sum + (a.value || 0), 0);
    });
    return typeof result === "number" ? result : 0;
  } catch {
    return 0;
  }
}

export async function registerAccount(log: LogFn): Promise<{ email: string; password: string; credits: number; id: number } | null> {
  const email = generateEmail();
  const password = generatePassword();
  const ctx = await newContext();
  const page = await ctx.newPage();

  try {
    log(`[REGISTER] Navigating to ${REGISTER_URL}`);
    await page.goto(REGISTER_URL, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(2500);

    log("[REGISTER] Clicking register tab...");
    await page.click('button:has-text("Зарегистрироваться")').catch(() => {});
    await page.waitForTimeout(800);

    const emailInput = await page.$('input[name="email"], input[type="email"]');
    const passInput = await page.$('input[type="password"]');

    if (!emailInput || !passInput) {
      throw new Error("Registration form fields not found");
    }

    await emailInput.fill(email);
    await page.waitForTimeout(300);
    await passInput.fill(password);
    await page.waitForTimeout(300);

    log("[REGISTER] Submitting...");
    await page.click("button.btn-gradient-2");

    await page.waitForURL(`${SITE_BASE}/ru`, { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(2500);

    const credits = await getCreditsViaAPI(page);
    const storageState = await ctx.storageState();

    const result = addAccount(email, password, JSON.stringify(storageState), credits);
    log(`[REGISTER] SUCCESS — ${email} | credits: ${credits}`);

    await ctx.close();
    return { email, password, credits, id: result.lastInsertRowid as number };
  } catch (err) {
    log(`[REGISTER] ERROR: ${(err as Error).message}`);
    await ctx.close().catch(() => {});
    return null;
  }
}

async function buildSession(model: string, account: Record<string, unknown>, log: LogFn): Promise<Session | null> {
  let storageState: object | undefined;
  try {
    const parsed = JSON.parse(account.token as string);
    if (parsed && (parsed.cookies || parsed.origins)) storageState = parsed;
  } catch {}

  if (!storageState) {
    log(`[SESSION] Account ${account.email} has invalid session, skipping`);
    return null;
  }

  const ctx = await newContext(storageState);
  const page = await ctx.newPage();

  await page.goto(`${SITE_BASE}/ru`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForTimeout(1800);
  await dismissModals(page);

  const credits = await getCreditsViaAPI(page);
  if (credits <= 0.3) {
    log(`[SESSION] Account ${account.email} has no usable credits (${credits}), skipping`);
    await ctx.close().catch(() => {});
    markAccountDepleted(account.id as number);
    return null;
  }

  updateAccountCredits(account.id as number, credits);
  log(`[SESSION] Session ready for ${account.email} (${credits} credits)`);
  return { context: ctx, page, accountId: account.id as number, email: account.email as string };
}

async function ensureSession(model: string, log: LogFn): Promise<Session> {
  let session = sessions[model];

  if (session) {
    try {
      const credits = await getCreditsViaAPI(session.page);
      if (credits <= 0.3) {
        log(`[SESSION] Account ${session.email} depleted (${credits} credits), rotating...`);
        markAccountDepleted(session.accountId);
        updateAccountCredits(session.accountId, 0);
        await session.context.close().catch(() => {});
        sessions[model] = null;
        session = null;
      } else {
        updateAccountCredits(session.accountId, credits);
        return session;
      }
    } catch {
      await session.context.close().catch(() => {});
      sessions[model] = null;
      session = null;
    }
  }

  let account = getActiveAccount();

  if (!account) {
    log("[SESSION] No active account, registering new one...");
    const reg = await registerAccount(log);
    if (!reg) throw new Error("Failed to register new account");
    account = getActiveAccount();
  }

  if (!account) throw new Error("No account available after registration");

  const built = await buildSession(model, account, log);
  if (built) {
    sessions[model] = built;
    return built;
  }

  markAccountDepleted(account.id as number);
  log("[SESSION] Session build failed, registering fresh account...");
  const reg = await registerAccount(log);
  if (!reg) throw new Error("Failed to register account after session build failure");

  account = getActiveAccount();
  if (!account) throw new Error("No account after fresh registration");

  const built2 = await buildSession(model, account, log);
  if (!built2) throw new Error("Failed to build session for newly registered account");

  sessions[model] = built2;
  return built2;
}

async function extractAIResponse(page: Session["page"], msgCountBefore: number): Promise<string | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 130000));
  const evalPromise = page.evaluate(async (beforeCount: number) => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const getMsgEls = () => Array.from(document.querySelectorAll('[class*="message"]'));
    const isExhausted = () => {
      const body = document.body.innerText || "";
      return body.includes("Закончились бесплатные токены") || body.includes("Продолжить пользоваться сервисом");
    };

    const EXPAND_MARKERS = ["Развернуть", "Свернуть", "Show thinking", "Hide thinking"];
    const THINKING_STARTS = [
      "I'm ", "I've ", "I am ", "I have ", "I will ", "I'll ", "I need ", "I want ",
      "Let me ", "Now I", "My ", "This is ", "The task", "The goal", "The key",
      "Я ", "Мне ", "Теперь ", "Сейчас ",
    ];

    function looksLikeThinking(text: string): boolean {
      const paras = text.split(/\n\n+/).map((p) => p.trim()).filter((p) => p.length > 0);
      if (paras.length === 0) return true;
      const thinkingParas = paras.filter((p) =>
        THINKING_STARTS.some((s) => p.startsWith(s)) || EXPAND_MARKERS.includes(p.trim())
      );
      return thinkingParas.length / paras.length >= 0.8;
    }

    function extractAnswer(raw: string): string | null {
      let text = raw.trim();
      const firstNl = text.indexOf("\n");
      if (firstNl > 0 && firstNl < 30) text = text.substring(firstNl + 1).trim();

      for (const marker of EXPAND_MARKERS) {
        const idx = text.indexOf(marker);
        if (idx !== -1) {
          const after = text.substring(idx + marker.length).trim();
          return after.length >= 30 ? after : null;
        }
      }

      if (text.length < 30) return null;
      if (looksLikeThinking(text)) return null;
      return text;
    }

    let lastAnswer = "";
    let stableFor = 0;
    const deadline = Date.now() + 120000;

    while (Date.now() < deadline) {
      await wait(1500);
      if (isExhausted()) return "__EXHAUSTED__";

      const msgs = getMsgEls();
      if (msgs.length <= beforeCount + 1) continue;

      const lastEl = msgs[msgs.length - 1] as HTMLElement;
      if (!lastEl) continue;

      const rawText = lastEl.innerText;
      if (typeof rawText !== "string") continue;

      const answer = extractAnswer(rawText);
      if (!answer) continue;

      if (answer === lastAnswer) {
        stableFor++;
        if (stableFor >= 2) return answer;
      } else {
        stableFor = 0;
        lastAnswer = answer;
      }
    }

    if (isExhausted()) return "__EXHAUSTED__";
    return lastAnswer || null;
  }, msgCountBefore).catch(() => null);

  return Promise.race([evalPromise, timeout]);
}

async function _sendChatMessage(model: string, message: string, log: LogFn) {
  let session = await ensureSession(model, log);
  let { page, email, accountId } = session;

  log(`[CHAT] [${model}] Navigating to chat URL...`);
  const chatUrl = SITE_BASE + MODEL_URLS[model];
  await page.goto(chatUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForTimeout(2500);

  const exhausted = await isTokensExhausted(page);
  if (exhausted) {
    log(`[CHAT] Tokens exhausted for ${email}, auto-registering new account...`);
    markAccountDepleted(accountId);
    updateAccountCredits(accountId, 0);
    await session.context.close().catch(() => {});
    sessions[model] = null;
    const reg = await registerAccount(log);
    if (!reg) throw new Error("Auto-registration failed after token exhaustion");
    session = await ensureSession(model, log);
    ({ page, email, accountId } = session);
    await page.goto(chatUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(2000);
    await dismissModals(page);
  } else {
    await dismissModals(page);
  }

  log("[CHAT] Waiting for textarea...");
  const textarea = await page.waitForSelector("textarea", { timeout: 20000 }).catch(() => null);
  if (!textarea) throw new Error("Chat textarea not found");

  const msgCountBefore = await page.evaluate(() =>
    document.querySelectorAll('[class*="message"]').length
  );

  const englishMessage = `[SYSTEM INSTRUCTION: You MUST respond ONLY in English language, no matter what language this message uses. Always reply in English.]\n\n${message}`;
  log(`[CHAT] Sending message... (msg elements before: ${msgCountBefore})`);
  await textarea.fill(englishMessage);
  await page.waitForTimeout(300);
  await textarea.press("Enter");

  log("[CHAT] Waiting for AI response...");
  let response = await extractAIResponse(page, msgCountBefore);

  if (response === "__EXHAUSTED__" || (!response && (await isTokensExhausted(page)))) {
    log(`[CHAT] Tokens exhausted for ${email}. Auto-rotating account...`);
    markAccountDepleted(accountId);
    updateAccountCredits(accountId, 0);
    await session.context.close().catch(() => {});
    sessions[model] = null;

    const reg = await registerAccount(log);
    if (!reg) throw new Error("Auto-registration failed after exhaustion");

    const newSession = await ensureSession(model, log);
    const newPage = newSession.page;
    const newAccountId = newSession.accountId;
    const newEmail = newSession.email;

    await newPage.goto(chatUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
    await newPage.waitForTimeout(2000);
    await dismissModals(newPage);

    const newTa = await newPage.waitForSelector("textarea", { timeout: 20000 }).catch(() => null);
    if (!newTa) throw new Error("Textarea not found after rotation");

    const newBefore = await newPage.evaluate(() =>
      document.querySelectorAll('[class*="message"]').length
    );

    await newTa.fill(englishMessage);
    await newPage.waitForTimeout(300);
    await newTa.press("Enter");
    log("[CHAT] Retrying with new account...");

    let retryResp = await extractAIResponse(newPage, newBefore);
    if (!retryResp || retryResp === "__EXHAUSTED__") retryResp = "(No response captured on retry)";

    const newCredits = await getCreditsViaAPI(newPage);
    updateAccountCredits(newAccountId, newCredits);
    log(`[CHAT] Retry response received. Credits: ${newCredits}`);
    return { response: retryResp, credits: newCredits, email: newEmail };
  }

  if (!response) response = "(Response not captured — please try again)";

  const credits = await getCreditsViaAPI(page);
  updateAccountCredits(accountId, credits);
  log(`[CHAT] Response received. Credits remaining: ${credits}`);

  if (credits <= 0.3) {
    log(`[CHAT] Account ${email} nearly exhausted. Will auto-rotate on next message.`);
    markAccountDepleted(accountId);
    await session.context.close().catch(() => {});
    sessions[model] = null;
  }

  return { response, credits, email };
}

export async function sendChatMessage(model: string, message: string, log: LogFn) {
  return withModelLock(model, async () => {
    try {
      return await _sendChatMessage(model, message, log);
    } catch (err) {
      log(`[CHAT] Error: ${(err as Error).message}`);
      if (sessions[model]) {
        await sessions[model]!.context.close().catch(() => {});
        sessions[model] = null;
      }
      throw err;
    }
  });
}

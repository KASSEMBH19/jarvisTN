import express from "express";
import { randomBytes, randomUUID } from "node:crypto";
import {
  decrypt,
  encrypt,
  hashPassword,
  pairingCode,
  publicUser,
  readDb,
  verifyPassword,
  writeDb,
} from "./store.mjs";

const PRICE_CENTS = 4900;
const TOKEN_PATTERN = /^\d{6,12}:[A-Za-z0-9_-]{20,}$/;
const CHAT_PATTERN = /^-?\d{5,20}$/;

const app = express();
app.use(express.json({ limit: "32kb" }));

function sendError(res, status, error) {
  res.status(status).json({ error });
}

function cookieValue(req) {
  const header = req.headers.cookie ?? "";
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === "jarvis_platform") return decodeURIComponent(rest.join("="));
  }
  return "";
}

function currentUser(req) {
  const token = cookieValue(req);
  if (!token) return null;
  const db = readDb();
  const session = db.sessions.find((item) => item.id === token && item.expires > Date.now());
  if (!session) return null;
  return db.users.find((user) => user.id === session.userId) ?? null;
}

function setSession(res, userId) {
  const db = readDb();
  const id = randomBytes(24).toString("hex");
  db.sessions = db.sessions.filter((item) => item.expires > Date.now());
  db.sessions.push({ id, userId, expires: Date.now() + 1000 * 60 * 60 * 24 * 30 });
  writeDb(db);
  res.setHeader(
    "Set-Cookie",
    `jarvis_platform=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`,
  );
}

function clearSession(res, token) {
  const db = readDb();
  db.sessions = db.sessions.filter((item) => item.id !== token);
  writeDb(db);
  res.setHeader("Set-Cookie", "jarvis_platform=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
}

function saveUser(user) {
  const db = readDb();
  const index = db.users.findIndex((item) => item.id === user.id);
  if (index >= 0) db.users[index] = user;
  writeDb(db);
}

function markPaid(user) {
  user.paid = true;
  user.paidAt = new Date().toISOString();
  if (!user.pairingCode) user.pairingCode = pairingCode();
  saveUser(user);
}

app.get("/api/config", (_req, res) => {
  res.json({
    priceLabel: "49 €",
    stripe: Boolean(process.env.STRIPE_SECRET_KEY),
  });
});

app.get("/api/me", (req, res) => {
  const user = currentUser(req);
  res.json({ user: user ? publicUser(user) : null });
});

app.post("/api/register", (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  if (name.length < 2 || name.length > 60) return sendError(res, 400, "Indiquez votre nom.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendError(res, 400, "Email invalide.");
  if (password.length < 8) return sendError(res, 400, "Le mot de passe doit contenir au moins 8 caractères.");
  const db = readDb();
  if (db.users.some((user) => user.email === email)) {
    return sendError(res, 409, "Un compte existe déjà avec cet email.");
  }
  const { salt, hash } = hashPassword(password);
  const user = {
    id: randomUUID(),
    name,
    email,
    passwordSalt: salt,
    passwordHash: hash,
    paid: false,
    paidAt: null,
    telegramToken: "",
    telegramChatId: "",
    pairingCode: "",
  };
  db.users.push(user);
  writeDb(db);
  setSession(res, user.id);
  res.status(201).json({ user: publicUser(user) });
});

app.post("/api/login", (req, res) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const db = readDb();
  const user = db.users.find((item) => item.email === email);
  if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
    return sendError(res, 401, "Email ou mot de passe incorrect.");
  }
  setSession(res, user.id);
  res.json({ user: publicUser(user) });
});

app.post("/api/logout", (req, res) => {
  clearSession(res, cookieValue(req));
  res.json({ ok: true });
});

app.post("/api/pay/test", (req, res) => {
  if (process.env.STRIPE_SECRET_KEY) {
    return sendError(res, 400, "Le paiement passe par Stripe.");
  }
  const user = currentUser(req);
  if (!user) return sendError(res, 401, "Connexion requise.");
  markPaid(user);
  res.json({ user: publicUser(user) });
});

app.post("/api/pay/stripe", async (req, res) => {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, "Connexion requise.");
  if (!process.env.STRIPE_SECRET_KEY) return sendError(res, 400, "Stripe n'est pas configuré.");
  const { default: Stripe } = await import("stripe");
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const origin = `${req.protocol}://${req.get("host")}`;
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: user.email,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "eur",
          unit_amount: PRICE_CENTS,
          product_data: { name: "Accès Jarvis" },
        },
      },
    ],
    success_url: `${origin}/#/paiement?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/#/paiement`,
    metadata: { userId: user.id },
  });
  res.json({ url: session.url });
});

app.post("/api/pay/confirm", async (req, res) => {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, "Connexion requise.");
  const sessionId = String(req.body?.sessionId ?? "");
  if (!sessionId.startsWith("cs_")) return sendError(res, 400, "Session de paiement invalide.");
  if (!process.env.STRIPE_SECRET_KEY) return sendError(res, 400, "Stripe n'est pas configuré.");
  const { default: Stripe } = await import("stripe");
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.metadata?.userId !== user.id || session.payment_status !== "paid") {
    return sendError(res, 402, "Paiement non confirmé.");
  }
  markPaid(user);
  res.json({ user: publicUser(user) });
});

app.post("/api/telegram", (req, res) => {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, "Connexion requise.");
  if (!user.paid) return sendError(res, 402, "Le paiement est requis avant la configuration.");
  const token = String(req.body?.token ?? "").trim();
  const chatId = String(req.body?.chatId ?? "").trim();
  if (!TOKEN_PATTERN.test(token)) {
    return sendError(res, 400, "Le jeton BotFather ne semble pas valide.");
  }
  if (!CHAT_PATTERN.test(chatId)) {
    return sendError(res, 400, "L'identifiant de chat doit être un nombre.");
  }
  user.telegramToken = encrypt(token);
  user.telegramChatId = chatId;
  if (!user.pairingCode) user.pairingCode = pairingCode();
  saveUser(user);
  res.json({ user: publicUser(user) });
});

app.post("/api/pairing/refresh", (req, res) => {
  const user = currentUser(req);
  if (!user) return sendError(res, 401, "Connexion requise.");
  if (!user.paid || !user.telegramToken) {
    return sendError(res, 402, "Terminez le paiement et la configuration Telegram.");
  }
  user.pairingCode = pairingCode();
  saveUser(user);
  res.json({ user: publicUser(user) });
});

app.post("/api/pair", (req, res) => {
  const code = String(req.body?.code ?? "").trim().toUpperCase();
  if (!/^[A-Z2-9]{8}$/.test(code)) return sendError(res, 400, "Code invalide.");
  const db = readDb();
  const user = db.users.find((item) => item.pairingCode === code);
  if (!user || !user.paid || !user.telegramToken) {
    return sendError(res, 404, "Code inconnu ou accès non payé.");
  }
  res.json({
    telegramToken: decrypt(user.telegramToken),
    telegramChatId: user.telegramChatId,
  });
});

export default app;

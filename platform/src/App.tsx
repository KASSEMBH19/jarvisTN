import { useEffect, useState, type FormEvent } from "react";
import { Field } from "./Field";

type User = {
  id: string;
  email: string;
  name: string;
  paid: boolean;
  hasTelegram: boolean;
  telegramChatId: string;
  pairingCode: string | null;
};

type View = "home" | "auth" | "pay" | "setup" | "install";

const signals = [
  "signal local",
  "écran de cette machine",
  "telegram après paiement",
  "aucun bureau distant",
];

function route(): View {
  const path = location.hash.replace(/^#\/?/, "").split("?")[0];
  if (path === "connexion" || path === "inscription") return "auth";
  if (path === "paiement") return "pay";
  if (path === "configuration") return "setup";
  if (path === "installation") return "install";
  return "home";
}

function go(path: string) {
  location.hash = path.startsWith("/") ? path : `/${path}`;
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? "La requête a échoué.");
  return payload;
}

export function App() {
  const [view, setView] = useState<View>(route);
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [stripe, setStripe] = useState(false);
  const [signal, setSignal] = useState(0);

  useEffect(() => {
    const sync = () => setView(route());
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  useEffect(() => {
    void Promise.all([api<{ user: User | null }>("/api/me"), api<{ stripe: boolean }>("/api/config")])
      .then(([me, config]) => {
        setUser(me.user);
        setStripe(config.stripe);
      })
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const timer = window.setInterval(() => setSignal((value) => (value + 1) % signals.length), 2400);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if ((view === "pay" || view === "setup" || view === "install") && !user) go("/connexion");
    if ((view === "setup" || view === "install") && user && !user.paid) go("/paiement");
    if (view === "install" && user?.paid && !user.hasTelegram) go("/configuration");
  }, [ready, view, user]);

  useEffect(() => {
    const params = new URLSearchParams(location.hash.split("?")[1] ?? "");
    const sessionId = params.get("session_id");
    if (!sessionId || !user || user.paid) return;
    void api<{ user: User }>("/api/pay/confirm", { sessionId }).then((result) => {
      setUser(result.user);
      go("/configuration");
    });
  }, [user]);

  function enter() {
    if (!user) go("/inscription");
    else if (!user.paid) go("/paiement");
    else if (!user.hasTelegram) go("/configuration");
    else go("/installation");
  }

  async function logout() {
    await api("/api/logout", {});
    setUser(null);
    go("/");
  }

  return (
    <>
      <Field />
      <div className="glow" />
      <div className="shell">
        <header className="nav">
          <button className="brand" onClick={() => go("/")}>
            <i />
            Jarvis
          </button>
          <div className="nav-actions">
            {user ? (
              <>
                <span className="quiet">{user.name}</span>
                <button className="text-button" onClick={() => void logout()}>
                  Sortir
                </button>
              </>
            ) : (
              <button className="text-button" onClick={() => go("/connexion")}>
                Connexion
              </button>
            )}
            <button className="primary" onClick={enter}>
              Obtenir l'accès
            </button>
          </div>
        </header>
        {view === "home" && <Home onEnter={enter} signal={signals[signal]} />}
        {view === "auth" && <Auth onUser={setUser} />}
        {view === "pay" && user && <Pay user={user} stripe={stripe} onUser={setUser} />}
        {view === "setup" && user && <Setup onUser={setUser} />}
        {view === "install" && user?.pairingCode && <Install code={user.pairingCode} onRefresh={setUser} />}
        <footer className="footer">Jarvis s'exécute sur l'ordinateur de la personne qui l'installe.</footer>
      </div>
    </>
  );
}

function Home({ onEnter, signal }: { onEnter: () => void; signal: string }) {
  return (
    <>
      <section className="hero">
        <div>
          <p className="kicker">Assistant sur votre machine</p>
          <h1>Le bureau reste chez vous.</h1>
          <p className="lead">
            Le paiement ouvre Jarvis. Vous reliez votre bot Telegram. Le programme s'installe ensuite
            sur votre ordinateur et agit sur votre écran.
          </p>
          <div className="hero-actions">
            <button className="primary" onClick={onEnter}>
              Commencer
            </button>
            <button className="ghost" onClick={() => document.getElementById("acces")?.scrollIntoView({ behavior: "smooth" })}>
              Voir l'accès
            </button>
          </div>
          <p className="signal">{signal}</p>
        </div>
        <div className="core" aria-hidden="true">
          <span className="ring" />
          <span className="ring b" />
          <span className="ring c" />
          <span className="nucleus" />
          <span className="orbiter" />
        </div>
      </section>
      <section className="steps">
        <article className="card">
          <span>01</span>
          <h3>Payer</h3>
          <p>L'accès au programme s'ouvre après le paiement. Sans cela, l'installation reste fermée.</p>
        </article>
        <article className="card">
          <span>02</span>
          <h3>Relier Telegram</h3>
          <p>Vous indiquez le jeton BotFather et le chat autorisé. Ils restent chiffrés sur la plateforme.</p>
        </article>
        <article className="card">
          <span>03</span>
          <h3>Installer ici</h3>
          <p>Un code associe cet ordinateur. Jarvis écrit sa configuration localement et travaille sur cet écran.</p>
        </article>
      </section>
      <section className="price-band" id="acces">
        <div>
          <h2>Un accès, une machine.</h2>
          <p className="lead">Chaque personne paie, connecte son propre bot, puis lance Jarvis chez elle.</p>
        </div>
        <div className="price">
          <span className="kicker">Accès Jarvis</span>
          <strong>49 € <small>une fois</small></strong>
          <button className="primary" onClick={onEnter}>
            Payer et continuer
          </button>
        </div>
      </section>
    </>
  );
}

function Auth({ onUser }: { onUser: (user: User) => void }) {
  const registering = location.hash.includes("inscription");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const path = registering ? "/api/register" : "/api/login";
      const result = await api<{ user: User }>(path, registering ? { name, email, password } : { email, password });
      onUser(result.user);
      go(result.user.paid ? (result.user.hasTelegram ? "/installation" : "/configuration") : "/paiement");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Connexion impossible.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="panel-page">
      <form className="panel stack" onSubmit={(event) => void submit(event)}>
        <div className="tabs">
          <button type="button" className="ghost" aria-pressed={!registering} onClick={() => go("/connexion")}>
            Connexion
          </button>
          <button type="button" className="ghost" aria-pressed={registering} onClick={() => go("/inscription")}>
            Créer un compte
          </button>
        </div>
        <h2>{registering ? "Créer l'accès" : "Revenir"}</h2>
        {registering && (
          <label>
            Nom
            <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" required />
          </label>
        )}
        <label>
          Email
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
        </label>
        <label>
          Mot de passe
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={registering ? "new-password" : "current-password"}
            minLength={8}
            required
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary wide" disabled={pending}>
          {pending ? "Un instant…" : registering ? "Continuer vers le paiement" : "Entrer"}
        </button>
      </form>
    </main>
  );
}

function Pay({ user, stripe, onUser }: { user: User; stripe: boolean; onUser: (user: User) => void }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function pay() {
    setPending(true);
    setError("");
    try {
      if (stripe) {
        const result = await api<{ url: string }>("/api/pay/stripe", {});
        location.href = result.url;
        return;
      }
      const result = await api<{ user: User }>("/api/pay/test", {});
      onUser(result.user);
      go("/configuration");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Paiement impossible.");
      setPending(false);
    }
  }

  return (
    <main className="panel-page">
      <section className="panel stack">
        <p className="kicker">Paiement</p>
        <h2>49 €</h2>
        <p className="quiet">
          L'installation reste fermée tant que cet accès n'est pas payé.
          {stripe
            ? " Le règlement est encaissé par Stripe."
            : " Stripe n'est pas branché : ce bouton confirme un paiement test et ne débite aucune carte."}
        </p>
        {error && <p className="error">{error}</p>}
        <button className="primary wide" disabled={pending || user.paid} onClick={() => void pay()}>
          {user.paid ? "Déjà payé" : pending ? "Paiement…" : stripe ? "Payer 49 €" : "Confirmer le paiement test"}
        </button>
      </section>
    </main>
  );
}

function Setup({ onUser }: { onUser: (user: User) => void }) {
  const [token, setToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const result = await api<{ user: User }>("/api/telegram", { token, chatId });
      onUser(result.user);
      go("/installation");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Configuration refusée.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="panel-page">
      <form className="panel stack" onSubmit={(event) => void submit(event)}>
        <p className="kicker">Telegram</p>
        <h2>Votre bot</h2>
        <p className="quiet">
          Créez le bot avec BotFather. L'identifiant de chat est celui de @userinfobot après un /start.
          Le jeton est chiffré avant d'être enregistré.
        </p>
        <label>
          TELEGRAM_BOT_TOKEN
          <input value={token} onChange={(event) => setToken(event.target.value)} autoComplete="off" required />
        </label>
        <label>
          TELEGRAM_ALLOWED_CHAT_ID
          <input value={chatId} onChange={(event) => setChatId(event.target.value)} inputMode="numeric" required />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary wide" disabled={pending}>
          {pending ? "Enregistrement…" : "Enregistrer et obtenir le code"}
        </button>
      </form>
    </main>
  );
}

function Install({ code, onRefresh }: { code: string; onRefresh: (user: User) => void }) {
  const [copied, setCopied] = useState(false);
  const command = `node scripts/activer.mjs --code ${code} --out ..\\jarvis\\.env`;

  async function copy() {
    await navigator.clipboard.writeText(command);
    setCopied(true);
  }

  async function refresh() {
    const result = await api<{ user: User }>("/api/pairing/refresh", {});
    onRefresh(result.user);
  }

  return (
    <main className="panel-page">
      <section className="panel wide stack">
        <p className="kicker">Installation</p>
        <h2>Sur cet ordinateur</h2>
        <p className="quiet">
          Lancez cette commande dans le dossier platform. Elle écrit la configuration de Jarvis sans
          l'afficher. Si le fichier existe déjà, ajoutez --force.
        </p>
        <p className="code">{code}</p>
        <pre>{command}</pre>
        <div className="hero-actions">
          <button className="primary" onClick={() => void copy()}>
            {copied ? "Commande copiée" : "Copier la commande"}
          </button>
          <button className="ghost" onClick={() => void refresh()}>
            Nouveau code
          </button>
        </div>
        <p className="quiet">Ensuite, relancez Jarvis. Le playground local répond, et le bot aussi.</p>
      </section>
    </main>
  );
}

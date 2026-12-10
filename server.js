require("dotenv").config();

const express = require("express");
const path = require("path");
const crypto = require("crypto");

const app = express();

const { Pool } = require("pg");
const db = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false
}) : null;
const CUSTOMER_COOKIE = "px_customer";
const CUSTOMER_TTL = 7 * 24 * 60 * 60;
const customerLoginBuckets = new Map();
function customerConfigured(){ return Boolean(db && SESSION_SECRET.length >= 32); }
function customerToken(id){
  const payload=Buffer.from(JSON.stringify({id,exp:Math.floor(Date.now()/1000)+CUSTOMER_TTL})).toString("base64url");
  return payload+"."+sign(payload);
}
function customerSession(req){
  if(!customerConfigured())return null;
  const token=readCookie(req,CUSTOMER_COOKIE),split=token.lastIndexOf(".");
  if(split<1)return null;
  const payload=token.slice(0,split),signature=token.slice(split+1);
  if(!safeEqual(signature,sign(payload)))return null;
  try{const p=JSON.parse(Buffer.from(payload,"base64url").toString("utf8"));return p.exp>Math.floor(Date.now()/1000)?p.id:null;}catch(_){return null;}
}
function setCustomerCookie(res,id){
  res.cookie(CUSTOMER_COOKIE,customerToken(id),{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"strict",path:"/",maxAge:CUSTOMER_TTL*1000});
}
function hashPassword(password,salt){
  return new Promise((resolve,reject)=>crypto.scrypt(password,salt,64,(err,key)=>err?reject(err):resolve(key.toString("hex"))));
}
async function verifyPassword(password,stored){
  const parts=String(stored).split(":");if(parts.length!==2)return false;
  const hash=await hashPassword(password,parts[0]);return safeEqual(hash,parts[1]);
}
async function initCustomerTables(){
 if(!db)return;
 await db.query(`CREATE TABLE IF NOT EXISTS customers(
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 email TEXT NOT NULL,
 email_normalized TEXT GENERATED ALWAYS AS (lower(trim(email))) STORED,
 display_name VARCHAR(80) NOT NULL,
 password_hash TEXT NOT NULL,
 account_status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK(account_status IN ('active','suspended','closed')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 last_login_at TIMESTAMPTZ,
 CONSTRAINT customers_email_normalized_unique UNIQUE(email_normalized)
)`);
 await db.query(`CREATE TABLE IF NOT EXISTS customer_subscriptions(
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
 plan_code VARCHAR(24) NOT NULL CHECK(plan_code IN ('premium_monthly','premium_yearly')),
 status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','expired','cancelled','failed')),
 started_at TIMESTAMPTZ, expires_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CHECK((status='active' AND started_at IS NOT NULL AND expires_at IS NOT NULL AND expires_at>started_at) OR status<>'active')
)`);
 await db.query(`CREATE INDEX IF NOT EXISTS customer_subscriptions_customer_status_idx ON customer_subscriptions(customer_id,status,expires_at DESC)`);
 await db.query(`CREATE TABLE IF NOT EXISTS payment_transactions(
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
 subscription_id BIGINT REFERENCES customer_subscriptions(id) ON DELETE RESTRICT,
 provider VARCHAR(20) NOT NULL DEFAULT 'paystack' CHECK(provider IN ('paystack')),
 provider_reference VARCHAR(100) NOT NULL UNIQUE, amount_minor BIGINT NOT NULL CHECK(amount_minor>0),
 currency CHAR(3) NOT NULL DEFAULT 'NGN', status VARCHAR(16) NOT NULL DEFAULT 'initialized' CHECK(status IN ('initialized','verified','failed','refunded')),
 verified_at TIMESTAMPTZ, provider_payload JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`);
 await db.query(`CREATE INDEX IF NOT EXISTS payment_transactions_customer_created_idx ON payment_transactions(customer_id,created_at DESC)`);
}

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.TWELVE_DATA_API_KEY;
const ACCESS_PASSWORD = process.env.PIPORA_ACCESS_PASSWORD || "";
const SESSION_SECRET = process.env.PIPORA_SESSION_SECRET || "";
const SESSION_COOKIE = "pipora_session";
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const CACHE_TTL_MS = 15000;
const marketCache = new Map();
const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 45;
const requestBuckets = new Map();
const loginBuckets = new Map();

app.set("trust proxy", 1);
app.use(express.json({ limit: "10kb" }));

const SYMBOLS = { XAUUSD: "XAU/USD", GBPUSD: "GBP/USD", EURUSD: "EUR/USD", USDJPY: "USD/JPY", GBPJPY: "GBP/JPY" };
const INTERVALS = new Set(["5min", "15min", "1h", "4h"]);

function authConfigured() {
  return ACCESS_PASSWORD.length >= 12 && SESSION_SECRET.length >= 32;
}
function sign(value) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(value).digest("base64url");
}
function safeEqual(a, b) {
  const left = crypto.createHash("sha256").update(String(a)).digest();
  const right = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
}
function readCookie(req, name) {
  const raw = req.headers.cookie || "";
  for (const item of raw.split(";")) {
    const parts = item.trim().split("=");
    if (parts.shift() === name) return decodeURIComponent(parts.join("="));
  }
  return "";
}
function validSession(req) {
  if (!authConfigured()) return false;
  const token = readCookie(req, SESSION_COOKIE);
  const split = token.lastIndexOf(".");
  if (split < 1) return false;
  const payload = token.slice(0, split);
  const signature = token.slice(split + 1);
  if (!safeEqual(signature, sign(payload))) return false;
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return session.exp > Math.floor(Date.now() / 1000) && session.v === 1;
  } catch (_) { return false; }
}
function setSessionCookie(res) {
  const payload = Buffer.from(JSON.stringify({
    v: 1,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  })).toString("base64url");
  const token = payload + "." + sign(payload);
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_TTL_SECONDS * 1000
  });
}
function isSameOrigin(req) {
  const origin = req.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === req.get("host"); }
  catch (_) { return false; }
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, app: "PIPORA FX", accessConfigured: authConfigured() });
});
app.get("/api/auth/status", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ authenticated: validSession(req), setupRequired: !authConfigured() });
});
app.post("/api/auth/login", (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!isSameOrigin(req)) return res.status(403).json({ error: "Request origin rejected." });
  if (!authConfigured()) return res.status(503).json({ error: "Owner access is not configured yet. Add the two PIPORA access variables in Render." });
  const now = Date.now();
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  let bucket = loginBuckets.get(ip);
  if (!bucket || now - bucket.startedAt >= 15 * 60 * 1000) bucket = { startedAt: now, count: 0 };
  bucket.count++;
  loginBuckets.set(ip, bucket);
  if (bucket.count > 8) return res.status(429).json({ error: "Too many login attempts. Wait 15 minutes and try again." });
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!safeEqual(password, ACCESS_PASSWORD)) {
    return res.status(401).json({ error: "Password not recognised." });
  }
  loginBuckets.delete(ip);
  setSessionCookie(res);
  res.json({ ok: true });
});
app.post("/api/auth/logout", (req, res) => {
  if (!isSameOrigin(req)) return res.status(403).json({ error: "Request origin rejected." });
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "strict", path: "/"
  });
  res.set("Cache-Control", "no-store");
  res.json({ ok: true });
});


app.get("/customer",(_req,res)=>res.sendFile(path.join(__dirname,"public","customer.html")));
app.get("/api/customer/status",async(req,res)=>{
 res.set("Cache-Control","no-store");
 const id=customerSession(req);if(!id)return res.json({authenticated:false});
 try{const r=await db.query("SELECT id,display_name,email,account_status,created_at FROM customers WHERE id=$1",[id]);if(!r.rowCount||r.rows[0].account_status!=="active")return res.json({authenticated:false});res.json({authenticated:true,customer:r.rows[0]});}catch(e){res.status(503).json({error:"Customer account service unavailable."});}
});
app.post("/api/customer/register",async(req,res)=>{
 res.set("Cache-Control","no-store");if(!isSameOrigin(req))return res.status(403).json({error:"Request origin rejected."});
 if(!customerConfigured())return res.status(503).json({error:"Customer service is not configured."});
 const name=String(req.body?.name||"").trim(),email=String(req.body?.email||"").trim().toLowerCase(),password=typeof req.body?.password==="string"?req.body.password:"";
 if(name.length<2||name.length>80)return res.status(400).json({error:"Name must be 2 to 80 characters."});
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return res.status(400).json({error:"Enter a valid email address."});
 if(password.length<10||password.length>128)return res.status(400).json({error:"Password must be at least 10 characters."});
 try{
  const salt=crypto.randomBytes(16).toString("hex"),hash=await hashPassword(password,salt);
  const r=await db.query("INSERT INTO customers(email,display_name,password_hash) VALUES($1,$2,$3) RETURNING id,display_name,email,account_status",[email,name,salt+":"+hash]);
  setCustomerCookie(res,r.rows[0].id);res.status(201).json({ok:true,customer:r.rows[0]});
 }catch(e){if(e.code==="23505")return res.status(409).json({error:"An account with this email already exists."});console.error("Customer registration error",e.message);res.status(500).json({error:"Could not create account."});}
});
app.post("/api/customer/login",async(req,res)=>{
 res.set("Cache-Control","no-store");if(!isSameOrigin(req))return res.status(403).json({error:"Request origin rejected."});
 if(!customerConfigured())return res.status(503).json({error:"Customer service is not configured."});
 const ip=req.ip||"unknown",now=Date.now();let b=customerLoginBuckets.get(ip);if(!b||now-b.startedAt>15*60*1000)b={startedAt:now,count:0};b.count++;customerLoginBuckets.set(ip,b);if(b.count>8)return res.status(429).json({error:"Too many attempts. Try again in 15 minutes."});
 const email=String(req.body?.email||"").trim().toLowerCase(),password=typeof req.body?.password==="string"?req.body.password:"";
 try{const r=await db.query("SELECT id,password_hash,account_status FROM customers WHERE email_normalized=$1",[email]);if(!r.rowCount||r.rows[0].account_status!=="active"||!(await verifyPassword(password,r.rows[0].password_hash)))return res.status(401).json({error:"Email or password not recognised."});
 await db.query("UPDATE customers SET last_login_at=NOW(),updated_at=NOW() WHERE id=$1",[r.rows[0].id]);customerLoginBuckets.delete(ip);setCustomerCookie(res,r.rows[0].id);res.json({ok:true});
 }catch(e){console.error("Customer login error",e.message);res.status(500).json({error:"Could not sign in."});}
});
app.post("/api/customer/logout",(req,res)=>{if(!isSameOrigin(req))return res.status(403).json({error:"Request origin rejected."});res.clearCookie(CUSTOMER_COOKIE,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"strict",path:"/"});res.json({ok:true});});

// Only the standalone sign-in page and authentication endpoints are public.
// All app pages, static assets and market-data APIs require a valid signed session.
app.get("/login", (_req, res) => res.sendFile(path.join(__dirname, "public", "login.html")));
app.use((req, res, next) => {
  if (req.path.startsWith("/api/customer/") || req.path === "/customer" || req.path === "/api/auth/login" || req.path === "/api/auth/status" || req.path === "/api/auth/logout") return next();
  if (!authConfigured()) {
    return res.status(503).send("PIPORA GOLD owner access is not configured. Add PIPORA_ACCESS_PASSWORD and PIPORA_SESSION_SECRET in Render environment variables, then redeploy.");
  }
  if (!validSession(req)) {
    if (req.path.startsWith("/api/")) return res.status(401).json({ error: "Sign in to access PIPORA GOLD." });
    return res.redirect(302, "/login");
  }
  res.set("Cache-Control", "no-store");
  next();
});

app.use(express.static(path.join(__dirname, "public"), {
  etag: true,
  setHeaders(res) { res.setHeader("Cache-Control", "private, no-store"); }
}));
app.get("/api/markets", (_req, res) => res.json({ markets: SYMBOLS }));

app.get("/api/price", async (req, res) => {
  const market = String(req.query.market || "XAUUSD").toUpperCase();
  const interval = String(req.query.interval || "15min");
  const requestedOutputsize = Number.parseInt(String(req.query.outputsize || "100"), 10);
  const outputsize = Number.isInteger(requestedOutputsize) ? Math.max(50, Math.min(500, requestedOutputsize)) : 100;
  if (!SYMBOLS[market]) return res.status(400).json({ error: "Unsupported market." });
  if (!INTERVALS.has(interval)) return res.status(400).json({ error: "Unsupported timeframe." });

  const now = Date.now();
  const clientKey = req.ip || req.socket.remoteAddress || "unknown";
  let bucket = requestBuckets.get(clientKey);
  if (!bucket || now - bucket.startedAt >= RATE_WINDOW_MS) bucket = { startedAt: now, count: 0 };
  bucket.count++;
  requestBuckets.set(clientKey, bucket);
  if (bucket.count > RATE_LIMIT_MAX) {
    res.set("Retry-After", String(Math.ceil((RATE_WINDOW_MS - (now - bucket.startedAt)) / 1000)));
    return res.status(429).json({ error: "Too many market-data requests. Please wait a minute and try again." });
  }
  if (requestBuckets.size > 1000) {
    for (const [key, value] of requestBuckets) if (now - value.startedAt >= RATE_WINDOW_MS) requestBuckets.delete(key);
  }
  if (!API_KEY) return res.status(503).json({ error: "Twelve Data API key is not configured." });

  try {
    const cacheKey = market + ":" + interval;
    const cached = marketCache.get(cacheKey);
    if (cached && Date.now() - cached.savedAt < CACHE_TTL_MS) {
      res.set("X-PIPORA-Cache", "HIT");
      return res.json(cached.payload);
    }
    const url = new URL("https://api.twelvedata.com/time_series");
    url.searchParams.set("symbol", SYMBOLS[market]);
    url.searchParams.set("interval", interval);
    url.searchParams.set("outputsize", String(outputsize));
    url.searchParams.set("apikey", API_KEY);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    let response;
    try { response = await fetch(url, { signal: controller.signal }); }
    finally { clearTimeout(timeout); }
    const data = await response.json();
    if (!response.ok || data.status === "error" || !Array.isArray(data.values)) {
      return res.status(502).json({ error: data.message || data.status || "Market data provider returned an error." });
    }
    const values = data.values.map(row => ({
      datetime: row.datetime,
      open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close),
      volume: row.volume == null ? null : Number(row.volume)
    })).filter(row => [row.open,row.high,row.low,row.close].every(Number.isFinite));
    const payload = {
      market, providerSymbol: SYMBOLS[market], interval,
      currency: data.meta && data.meta.currency,
      exchange: data.meta && data.meta.exchange,
      exchangeTimezone: data.meta && (data.meta.exchange_timezone || data.meta.timezone) || null,
      values, fetchedAt: new Date().toISOString()
    };
    marketCache.set(cacheKey, { savedAt: Date.now(), payload });
    res.set("X-PIPORA-Cache", "MISS");
    res.json(payload);
  } catch (error) {
    console.error("Market data request failed:", error.message);
    res.status(502).json({
      error: error.name === "AbortError"
        ? "Market data provider timed out. Please try again shortly."
        : "Could not reach the market data provider."
    });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
initCustomerTables().catch(e=>{console.error("Customer database initialization failed:",e.message);});
app.listen(PORT, () => {
  console.log("PIPORA GOLD running on port " + PORT);
  console.log("Twelve Data key configured: " + Boolean(API_KEY));
  console.log("Owner access configured: " + authConfigured());
});

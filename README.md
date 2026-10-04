# Zizz 🌩️

**Lightning-fast currency exchange & trading platform**

> Trade DZD, EUR, USD, GBP, and CHF with real-time rates, live candlestick charts, and virtual wallets — all in one beautiful interface.

---

## Stack

| Layer    | Tech                                       |
|----------|--------------------------------------------|
| Frontend | React 19 + TypeScript + Vite               |
| Backend  | Node.js + Express + TypeScript             |
| Database | **MongoDB** (via official driver)          |
| Auth     | HS256 JWT + scrypt passwords               |
| Market   | Mean-reverting FX simulation + SSE stream  |
| Hosting  | Vercel (web) + your choice (API)           |

---

## Local Development

### Prerequisites
- Node.js 22+
- MongoDB running locally (`mongod`) **or** a MongoDB Atlas URI

### Setup

```bash
# 1. Clone
git clone https://github.com/<your-org>/zizz.git
cd zizz

# 2. Create env file
cp .env.example .env
# Edit .env → set MONGODB_URI if not using local MongoDB

# 3. Install all dependencies
npm run install:all

# 4. Start (API + Web in parallel)
npm run dev
```

- Web app: http://localhost:3000  
- API:     http://localhost:4000

---

## MongoDB Setup

**Local (default):**
```
MONGODB_URI=mongodb://localhost:27017
MONGODB_DB=zizz
```

**MongoDB Atlas:**
```
MONGODB_URI=mongodb+srv://<user>:<pass>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
MONGODB_DB=zizz
```

Collections are auto-created with indexes on first run.

---

## Deployment

### Vercel (Frontend)

```bash
vercel --prod
```

Or connect your GitHub repo in the Vercel dashboard — it auto-detects `vercel.json`.

Set the `VITE_API_URL` environment variable in Vercel to point to your backend API.

### Backend (Railway / Render / Fly.io)

```bash
# Example — Railway
railway up
```

Set `MONGODB_URI`, `MONGODB_DB`, `PORT`, and `ZIZZ_JWT_SECRET` in your hosting environment.

---

## API Endpoints

| Method | Endpoint              | Auth | Description             |
|--------|-----------------------|------|-------------------------|
| POST   | `/api/auth/register`  | —    | Create account          |
| POST   | `/api/auth/login`     | —    | Login → JWT             |
| GET    | `/api/me`             | ✓    | Current user            |
| GET    | `/api/wallets`        | ✓    | All wallets             |
| GET    | `/api/trades`         | ✓    | Trade history           |
| POST   | `/api/trades`         | ✓    | Execute a trade         |
| GET    | `/api/quotes`         | —    | Live market quotes      |
| GET    | `/api/candles`        | —    | OHLC candle data        |
| GET    | `/api/prices/stream`  | —    | SSE price stream        |
| GET    | `/api/currencies`     | —    | Currency metadata       |

---

## License

MIT

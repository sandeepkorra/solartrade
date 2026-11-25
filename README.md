# Peer-to-Peer Solar Energy Trading Platform

Sunshare is a full-stack local energy exchange for simulated rooftop solar. Prosumers publish spare generation, consumers discover and purchase nearby energy, and grid operators monitor meter activity, transactions and project-level carbon estimates.

This is a local simulation project. Payments are recorded in an application ledger only; no funds move. Carbon figures and certificates are project estimates, not verified offsets or legally recognized credits.

## Features

- Role-aware prosumer, consumer and admin workspaces
- Email/password registration and login, bcrypt password hashing, JWT sessions and role-protected routes
- MongoDB/Mongoose persistence for 15 domain models
- Smart-meter readings generated on a configurable interval, with manual admin simulation and Socket.IO updates
- Searchable local energy offers, weighted matching, purchase and simulated settlement workflow
- Grid load, meter, pricing and transaction dashboards with Recharts visualizations
- Notifications, dispute intake/review and project certificate generation/verification
- Responsive desktop, tablet and mobile layout

## Stack

- Frontend: React 18, Vite, React Router, Axios, Recharts, Socket.IO client, Lucide icons
- Backend: Node.js, Express, REST, Socket.IO, express-validator, bcryptjs, jsonwebtoken
- Database: MongoDB and Mongoose

## Project folders

```text
frontend/                 React/Vite application
backend/                  Express API and MongoDB models
backend/src/models.js     Domain models
backend/src/routes/api.js REST endpoints
backend/src/seed.js       Idempotent demo data seeder
API.md                    Endpoint reference and examples
```

## Requirements

- Node.js 20 or newer and npm
- MongoDB running locally on `mongodb://127.0.0.1:27017`, or a MongoDB connection URI

The backend requires a reachable MongoDB instance. Install MongoDB Community Server or use a MongoDB service, then set `MONGODB_URI` in `backend/.env`.

## Setup

Open two terminals at the workspace root.

1. Configure and seed the backend:

```powershell
Copy-Item backend/.env.example backend/.env
cd backend
npm install
npm run seed
npm run dev
```

2. Configure and run the frontend in a second terminal:

```powershell
Copy-Item frontend/.env.example frontend/.env
cd frontend
npm install
npm run dev
```

Open the Vite URL printed in the frontend terminal (normally `http://localhost:5173`). The API health check is `http://localhost:4000/api/health`.

To use separate PowerShell terminals, each `cd` starts from the workspace root. To run from the respective folders directly, use `npm run dev` in `backend/` and `frontend/`.

## Environment variables

`backend/.env.example`:

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | API port | `4000` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/solar_trade` |
| `JWT_SECRET` | JWT signing secret | Must be set locally |
| `CLIENT_URL` | Allowed browser origin(s), comma separated | `http://localhost:5173` |
| `SIMULATION_INTERVAL_MS` | Automatic meter interval | `10000` |

`frontend/.env.example`:

| Variable | Purpose | Default |
|---|---|---|
| `VITE_API_URL` | Backend API root | `http://localhost:4000/api` |

Use a long random `JWT_SECRET` outside a local demo. Never commit `.env` files.

## Demo users

All seeded accounts use the password `SolarDemo2026!`:

| Role | Email |
|---|---|
| Prosumer | `maya@sunshare.local` |
| Consumer | `noah@sunshare.local` |
| Admin | `admin@sunshare.local` |

Additional seeded prosumer and consumer accounts are `amir@sunshare.local`, `elena@sunshare.local`, and `grace@sunshare.local`.

## Smart-meter simulation

The API creates a reading for every active prosumer every `SIMULATION_INTERVAL_MS`. Each reading includes generated/consumed kWh, surplus or grid import/export, voltage, current, power and timestamp. Grid summaries and authenticated Socket.IO events are emitted from the same simulation cycle. Admins can also click **Simulate meter cycle** in the user management page or call `POST /api/meters/simulate`.

## API and authentication

See [API.md](API.md) for the endpoint list, example payloads and response envelope. Protected endpoints require:

```http
Authorization: Bearer <jwt>
```

Successful responses use `{ "success": true, "data": ... }`; errors use `{ "success": false, "message": "..." }` (validation failures include `errors`). The role is assigned at registration from the consumer/prosumer options; admin accounts should be provisioned by an operator or the seed script.

## Scripts

- Backend: `npm run dev`, `npm start`, `npm run seed`
- Frontend: `npm run dev`, `npm run build`, `npm run preview`

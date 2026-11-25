# Sunshare REST API reference

Base URL: `http://localhost:4000/api`

Protected routes require `Authorization: Bearer <JWT>`. Roles are `prosumer`, `consumer`, and `admin`. Success envelope: `{ "success": true, "data": ... }`. Error envelope: `{ "success": false, "message": "..." }`. JSON request bodies are required where shown. All payments and environmental certificates are simulated.

## Authentication

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/auth/register` | Public | Register `name`, `email`, `password` (8+ chars), optional `role` (consumer/prosumer), `zone` |
| POST | `/auth/login` | Public | Login with `email`, `password`; returns user and JWT |
| GET | `/auth/me` | Authenticated | Current user profile |

Example:

```json
{ "name": "Avery Green", "email": "avery@example.com", "password": "solar-demo-pass", "role": "prosumer", "zone": "North Loop" }
```

## Smart meter (6)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/meters/simulate` | Admin | Generate a simulation cycle for active prosumers |
| GET | `/meters/current` | Authenticated | Latest reading for current user |
| GET | `/meters/history?limit=100` | Authenticated; admin may pass `userId` | Historical readings |
| GET | `/meters/generated` | Authenticated | Aggregate generated energy |
| GET | `/meters/consumed` | Authenticated | Aggregate consumed energy |
| GET | `/meters/balance` | Authenticated | Latest surplus and deficit |

## Listings / marketplace (7)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/listings` | Prosumer | Create listing: `availableKwh`, `pricePerKwh`, optional `zone`, `expiresAt`, `energyType` |
| GET | `/listings` | Authenticated | Available, unexpired offers |
| GET | `/listings/search?zone=North%20Loop&maxPrice=0.18&minKwh=4` | Authenticated | Filter offers by zone, max price and min energy |
| GET | `/listings/mine` | Prosumer | Current user's listings |
| GET | `/listings/:id` | Authenticated | Listing details |
| PUT | `/listings/:id` | Owning prosumer | Update available quantity, price or expiry |
| DELETE | `/listings/:id` | Owning prosumer | Cancel an active listing |

## Matching (5)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/matching/sellers?kwh=5` | Consumer | Suitable available sellers, ordered by local zone and price |
| GET | `/matching/buyers/:listingId` | Listing owner | Consumers in the seller's zone |
| POST | `/matching/auto` | Consumer | Create a best-available match; body `{ "kwh": 5 }` |
| GET | `/matching/results` | Authenticated | Current user's match results; admin sees all |
| DELETE | `/matching/:id` | Match participant | Cancel a match |

## Transactions and settlement (6)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/transactions` | Consumer | Purchase: `{ "listingId": "<id>", "energyKwh": 5 }` |
| GET | `/transactions` | Authenticated | User transaction history; admin sees all |
| GET | `/transactions/:id` | Participant or admin | Transaction details |
| PATCH | `/transactions/:id/status` | Admin | Set one of `PENDING`, `MATCHED`, `CONFIRMED`, `ENERGY_DELIVERED`, `SETTLED`, `CANCELLED`, `DISPUTED` |
| POST | `/transactions/:id/settle` | Participant or admin | Complete simulated settlement and write ledger row |
| GET | `/transactions/ledger` | Authenticated | Settlement ledger; admin sees all |

Purchase response example:

```json
{ "success": true, "data": { "status": "CONFIRMED", "energyKwh": 5, "totalAmount": 0.8, "platformFee": 0.02, "settlementAmount": 0.78 } }
```

## Grid dashboard (5)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/grid/current` | Authenticated | Latest grid reading |
| GET | `/grid/history?limit=100` | Authenticated | Historical grid readings |
| GET | `/grid/generation` | Authenticated | Aggregated/current generation |
| GET | `/grid/consumption` | Authenticated | Aggregated/current consumption |
| GET | `/grid/health` | Authenticated | Grid status, current load, import and export |

## Dynamic pricing (5)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/pricing/current` | Authenticated | Current price estimate and supply/demand inputs |
| POST | `/pricing/calculate` | Authenticated | Calculate and record a price point |
| PUT | `/pricing/rules` | Admin | Add active rule: `basePrice`, `peakMultiplier`, optional weights |
| GET | `/pricing/history` | Authenticated | Recent price history |
| GET | `/pricing/forecast` | Authenticated | Simulated next-12-hour forecast |

## Notifications (5)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/notifications` | Authenticated | Create own notification: `title`, `message`, optional `type` |
| GET | `/notifications` | Authenticated | Current user's notifications |
| PATCH | `/notifications/:id/read` | Owner | Mark one read |
| PATCH | `/notifications/read-all` | Authenticated | Mark all own notifications read |
| DELETE | `/notifications/:id` | Owner | Delete one notification |

## Admin and grid management (5 resource operations)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/admin/users?role=prosumer` | Admin | List/filter users |
| PATCH | `/admin/users/:id/status` | Admin | Set `ACTIVE` or `SUSPENDED` |
| GET | `/admin/grid-stats` | Admin | Active user and current grid metrics |
| GET, POST | `/admin/zones` | Admin | List zones or create a zone (`name`, `capacityKw`, `status`) |
| GET | `/admin/analytics` | Admin | Users, transactions, traded energy, simulated fee revenue and estimated CO₂ |

## Disputes (5)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/disputes` | Transaction participant | Create with `transactionId`, `reason`, `description`, optional `evidence` |
| GET | `/disputes` | Authenticated | User cases; admin sees all |
| GET | `/disputes/:id` | Participant or admin | Case details |
| PATCH | `/disputes/:id/status` | Admin | Set `OPEN`, `UNDER_REVIEW`, `RESOLVED`, or `REJECTED`; optional `adminResponse` |
| POST | `/disputes/:id/resolve` | Admin | Resolve/reject with `resolution`, optional `adminResponse` |

## Carbon project certificates (5)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/carbon/savings` | Authenticated | Estimate avoided CO₂ for settled user's trades |
| POST | `/carbon/certificates` | Authenticated | Generate a simulated project certificate from settled energy |
| GET | `/carbon/certificates` | Authenticated | List own certificates; admin may filter by `userId` |
| GET | `/carbon/certificates/:id` | Owner or admin | Certificate details |
| GET | `/carbon/verify/:code` | Authenticated | Verify code and return limited public certificate details |

Certificate estimates use `0.82 kg CO₂ / kWh` as an illustrative factor. The response explicitly labels the record simulated; it is not a recognized carbon credit or offset.

## Admin analytics / platform operations

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | API and database health |

The route groups above provide 54 named API operations across the requested ten resource areas (the zones resource supports both `GET` and `POST`). The admin zones resource is exposed as two HTTP methods on one resource path.

## Socket.IO events

Connect to `http://localhost:4000` using Socket.IO client auth `{ "token": "<JWT>" }`. User notifications and meter events are sent to the authenticated user's room. Events include `connected`, `meter:reading`, `notification:new`, `grid:update`, `marketplace:update`, `transaction:update`, and `pricing:update`.

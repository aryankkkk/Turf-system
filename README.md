# PlaySlot — Turf Booking System

Full-stack turf booking application with a customer booking site (`customer.html`), an owner management dashboard (`owner.html`), a Node.js + Express backend (`server.js`), and a PostgreSQL database (`playslot`).

## Prerequisites

- [Node.js](https://nodejs.org/) v18+
- [PostgreSQL](https://www.postgresql.org/) 14+ running on `localhost:5432`

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Configure database credentials in `.env` (copy from `.env.example` if needed):

   ```env
   PORT=3000
   PGHOST=localhost
   PGPORT=5432
   PGUSER=postgres
   PGPASSWORD=root
   PGDATABASE=playslot
   ```

3. Initialize the database (also runs automatically on server startup):

   ```bash
   npm run db:init
   ```

4. Start the server:

   ```bash
   npm start
   ```

   - Customer page: http://localhost:3000/customer.html
   - Owner dashboard: http://localhost:3000/owner.html
   - Health check: http://localhost:3000/api/health

## Project Structure

- `customer.html` — Customer booking frontend
- `owner.html` — Owner dashboard frontend
- `server.js` — Express REST API and static file server
- `db.js` — PostgreSQL pool and automatic database/schema initialization
- `db/schema.sql` — PostgreSQL tables (`facilities`, `customers`, `bookings`, `settings`), sequence, and indexes
- `db/seed.sql` — Default facilities and venue settings
- `scripts/init-db.js` — Standalone database initialization script

## API Endpoints

| Method | Endpoint | Description |
| ------ | -------- | ----------- |
| GET | `/api/health` | Check database connection |
| GET | `/api/facilities` | List facilities (optional `?sport=`) |
| POST | `/api/facilities` | Create a new facility |
| PUT | `/api/facilities/pricing` | Batch update facility hourly prices |
| PUT | `/api/facilities/:id` | Update a single facility |
| DELETE | `/api/facilities/:id` | Delete a facility (if no bookings exist) |
| GET | `/api/bookings` | List bookings (`?date=`, `?month=`, `?facilityId=`, `?sport=`, `?payment=`, `?search=`) |
| GET | `/api/bookings/:id` | Get a single booking |
| POST | `/api/bookings` | Create a customer booking or owner walk-in (transactional overlap check & server-side pricing) |
| POST | `/api/bookings/owner` | Create owner slot-board booking(s) for one or more hours |
| PATCH | `/api/bookings/:id/pay` | Mark a pending booking paid (`cash` or `online`) |
| DELETE | `/api/bookings/:id` | Cancel/delete a booking |
| GET | `/api/customers` | Customer directory aggregated from bookings (`?search=`) |
| GET | `/api/settings` | Get venue settings |
| PUT | `/api/settings` | Update venue settings |
| GET | `/api/reports/summary` | Today and all-time summary metrics |
| GET | `/api/reports/monthly` | Monthly sales/customers/cash/online report (`?month=YYYY-MM`) |

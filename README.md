# TempleOS — Full-Stack React, Express, Node.js & PostgreSQL Application

Converted from the multi-screen `index.html` prototype into a complete, real-world Temple Management SaaS, Devotee Portal, and Effective Communication Hub backed by PostgreSQL.

## Architecture
- **Frontend (`client/`)**: React 18, Vite, React Router, Tailwind CSS (custom Saffron/Maroon/Gold/Warm Ivory design system), Material Symbols Outlined.
- **Backend (`server/`)**: Node.js, Express, JWT authentication (`bcryptjs` + `jsonwebtoken`), REST API.
- **Database (`server/src/db/`)**: PostgreSQL (`pg` Pool for external PostgreSQL via `DATABASE_URL`, with automatic `@electric-sql/pglite` local file-backed PostgreSQL fallback when `USE_PGLITE=true` or `DATABASE_URL` is unset).

## Portals & Features
1. **Temple Admin Portal** (`/admin/*`):
   - **Overview**: Live KPIs, today's poojas, upcoming festivals, staff availability, recent trust ledger.
   - **Fast Counter Booking** (`/admin/counter`): 3-step POS with devotee search/register, automatic Trust Ledger income entry, WhatsApp confirmation link, and printable receipt.
   - **Poojas & Services** (`/admin/services`): Category filtering, active/paused toggle, Add New Service drawer.
   - **Booking Calendar** (`/admin/bookings`): Status filtering, detail drawer, status updates, WhatsApp reminders.
   - **Devotees** (`/admin/devotees`): Directory with Gotra, Nakshatra, Rashi, and preferred language.
   - **Finance & Trust Ledger** (`/admin/finance`): 5 summary cards, income/expense filtering, CSV export, and new entry modal.
   - **Festivals & Events** (`/admin/festivals`): Schedule festivals with expected crowd and budget tracking.
   - **Roles & RBAC** (`/admin/roles`): Interactive module permission matrix and user role management.
2. **Effective Communication Hub** (`/admin/communications`):
   - **Live Darshan & Queue Status Board**: Broadcast real-time Darshan status, queue wait minutes, next Aarti time, and advisory notes to the Public Website and Mobile App.
   - **Multi-Lingual Broadcast Composer**: Send announcements in English, Tamil, Hindi, or Telugu with one-click templates.
   - **Two-Way Seva Helpdesk**: Reply to devotee Sankalpa & 80G queries with optional **Voice-to-Text** dictation (Web Speech API).
   - **Notification Delivery Logs**: Automatic audit trail for bookings, donations, broadcasts, and helpdesk replies.
3. **Super Admin Portal** (`/super/*`):
   - **Platform Overview**, **Temple Verification Queue** (approve/reject pending temples), and **Subscription Plans** (Starter, Standard, Professional, Enterprise).
4. **Public Temple Website** (`/website`) & **Devotee Mobile App** (`/mobile`):
   - Live Darshan banner, online Seva booking, 80G Annadhanam donations, and direct Seva Helpdesk messaging.

## Quick Start

1. **Install dependencies** (already installed if using this workspace):
   ```bash
   npm --prefix server install
   npm --prefix client install
   ```
2. **Configure PostgreSQL** (`server/.env`):
   - To use your own PostgreSQL server, set `DATABASE_URL=postgresql://user:pass@localhost:5432/templeos` and `USE_PGLITE=false`.
   - Or keep `USE_PGLITE=true` for zero-config local PostgreSQL persisted in `server/data/pgdata`.
3. **Seed database**:
   ```bash
   npm run seed
   ```
4. **Run Backend & Frontend**:
   ```bash
   # Terminal 1 (API on http://localhost:5000)
   npm run dev:server

   # Terminal 2 (React app on http://localhost:5173)
   npm run dev:client
   ```

## Demo Accounts (Password: `Temple@123`)
- **Temple Admin**: `admin@kapaleeshwarar.org`
- **Super Admin**: `superadmin@templeos.in`
- **Devotee**: `devotee@templeos.in`

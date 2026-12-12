# Zydus Work Order & GRN API (`zydus-workorder-api`)

Dedicated microservice API for **Work Order Management**, **GRN (Goods Receipt Note) Processing**, **HINAI Vendor/PO Lookup**, **PDF Generation**, **Attachments**, and **Reports**.

## Features
- **Centralized Configuration**: `src/config/workOrderConfig.js` and `src/config/grnConfig.js`
- **Feature-Folder Architecture**: `src/workorder/` and `src/grn/`
- **Dynamic ZydusApp Site Sync**: Fetches active units from `ZYDUS_API_URL` / `zydusapp.mst_sites` and maps/upserts cleanly into local `site` table (`src/workorder/siteAccess.js`)
- **Oracle HINAI Integration**: Live vendor master, site-scoped vendor lookup, and PO reference numbers (`src/services/oracleQueryService.js`)
- **ZydusApp SSO & Local Auth**: Supports central ZydusApp JWT SSO (`WORKORDER`, `SCM`, fallback `MATERIAL_GRN_GATEPASS`) and local login (`superadmin` / HIMS credentials)
- **Concurrency Safety**: PostgreSQL advisory locking + row-level `FOR UPDATE` locks for GRN numbering, quantity validation, and rollback on cancel

## Setup
1. Copy `.env.example` to `.env` and configure `DATABASE_URL`, `JWT_SECRET`, `ZYDUS_API_URL`, `ZYDUSAPP_DATABASE_URL`, and Oracle credentials.
2. Run:
   ```bash
   npm install
   npx prisma generate
   npx prisma db push
   npm run prisma:seed
   ```
3. Start development server:
   ```bash
   npm run dev
   ```
4. Run unit tests:
   ```bash
   npm test
   ```

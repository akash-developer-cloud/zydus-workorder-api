# Functional Requirements Document (FRD): Work Order & GRN Management System

> **Purpose:** Complete functional, workflow, database, validation, and API specification derived from the legacy PHP/MySQL + Oracle (HINAI) Work Order & GRN application (`workorder_list.php`, `work_order_form.php`, `document.php`, `grn_list.php`, `grn_doc.php`, and their supporting endpoints) to migrate cleanly into a **React + Node.js + PostgreSQL** application.

---

## Table of Contents

1. [System Scope & Module Mapping](#1-system-scope--module-mapping)
2. [Users, Authentication & Role-Based Access Control (RBAC)](#2-users-authentication--role-based-access-control-rbac)
3. [End-to-End Business Flow & State Machines](#3-end-to-end-business-flow--state-machines)
4. [Database Schema & Master Data Structures](#4-database-schema--master-data-structures)
5. [Detailed Functional Requirements by Screen](#5-detailed-functional-requirements-by-screen)
   - [5.1 Work Order List (`workorder_list.php`)](#51-work-order-list-workorder_listphp)
   - [5.2 Create / Edit / View Work Order (`work_order_form.php`, `_edit.php`, `_view.php`)](#52-create--edit--view-work-order-work_order_formphp-_editphp-_viewphp)
   - [5.3 Work Order Print PDF (`order_pdf.php`) & Excel Export (`ajax.php?type=excel`)](#53-work-order-print-pdf-order_pdfphp--excel-export)
   - [5.4 Work Order Documents (`document.php`)](#54-work-order-documents-documentphp)
   - [5.5 GRN List (`grn_list.php`)](#55-grn-list-grn_listphp)
   - [5.6 Create / Edit / View GRN (`grn_form.php`, `grn_edit.php`, `grn_view.php`) & PDF (`grn_pdf.php`)](#56-create--edit--view-grn-grn_formphp-grn_editphp-grn_viewphp--pdf-grn_pdfphp)
   - [5.7 GRN Documents (`grn_doc.php`)](#57-grn-documents-grn_docphp)
   - [5.8 Supporting Header Utilities (HINAI PO Print & Reports)](#58-supporting-header-utilities-hinai-po-print--reports)
6. [Calculations, Numbering & Validation Rules](#6-calculations-numbering--validation-rules)
7. [Recommended Node.js REST API Specification](#7-recommended-nodejs-rest-api-specification)
8. [Recommended React Frontend Architecture](#8-recommended-react-frontend-architecture)
9. [Legacy Quirks & Bugs to Fix During Migration](#9-legacy-quirks--bugs-to-fix-during-migration)
10. [PDF Templates, Billing Addresses & Currency-in-Words Specification](#10-pdf-templates-billing-addresses--currency-in-words-specification)
11. [Default Legal Clauses (Verbatim)](#11-default-legal-clauses-verbatim)
12. [Oracle HINAI Integration Queries](#12-oracle-hinai-integration-queries)
13. [Reports Module Specification (`report.php` & `getreport.php`)](#13-reports-module-specification-reportphp--getreportphp)
14. [API Request / Response Payload Examples](#14-api-request--response-payload-examples)
15. [Non-Functional Requirements & Acceptance Criteria](#15-non-functional-requirements--acceptance-criteria)

---

## 1. System Scope & Module Mapping

| Legacy PHP URL / File           | Supporting Backend Files                                                                                        | Target Module          | Description                                                                                                                |
| :------------------------------ | :-------------------------------------------------------------------------------------------------------------- | :--------------------- | :------------------------------------------------------------------------------------------------------------------------- |
| `workorder_list.php`            | `ajax.php`, `order_pdf.php`, `work_order_form_view.php`, `work_order_form_edit.php`, `newajax.php`, `popdf.php` | **Work Order List**    | Search, filter (site & date range), view, approve, edit, cancel, export CSV, print WO PDF, and launch GRN creation.        |
| `work_order_form.php`           | `work_order_form_save.php`, `ajax.php`, `hinaiconn.php`                                                         | **Create Work Order**  | Multi-tab form (Items, Freight, T&C, Documents) with HINAI vendor lookup, auto WO numbering, and tax/discount calculation. |
| `work_order_form_edit.php`      | `work_order_form_update.php`, `ajax.php`, `newajax.php`                                                         | **Edit Work Order**    | Edit Pending WOs (items add/update/delete, freight, T&C, attachments, vendor address override).                            |
| `work_order_form_view.php`      | `ajax.php` (`approve`)                                                                                          | **View & Approve WO**  | Read-only WO view with **Approve** action for `Pending` WOs.                                                               |
| `document.php`                  | `ajax.php` (`document_site_id`)                                                                                 | **Work Order Docs**    | Site-filterable repository of all attachments uploaded against Work Orders.                                                |
| `grn_list.php`                  | `grn_ajax.php`, `grn_pdf.php`, `grn_view.php`, `grn_edit.php`                                                   | **GRN List**           | Search, filter (site & date range), view, approve, edit, cancel (with qty rollback), and print GRN PDF.                    |
| `grn_form.php`                  | `grn_submit.php`, `grn_ajax.php`                                                                                | **Create GRN**         | Create Goods Receipt Note against an `Approved` (and not `Closed`) Work Order; auto-updates WO status.                     |
| `grn_edit.php` / `grn_view.php` | `grn_submit.php`, `grn_ajax.php`                                                                                | **Edit / Approve GRN** | Edit `Pending` GRNs, delete attachments, or **Approve** `Pending` GRNs.                                                    |
| `grn_doc.php`                   | `grn_ajax.php` (`site_wise_doc`)                                                                                | **GRN Docs**           | Site-filterable repository of all attachments uploaded against GRNs.                                                       |

---

## 2. Users, Authentication & Role-Based Access Control (RBAC)

### 2.1 Authentication Flow (`index.php` + `header.php`)

1. User enters `username` and `password`.
2. Password is MD5-hashed (`md5($pass)`) and verified against **Oracle HINAI DB** (`hisuser` joined with `employee`, `prefix_master`, `hisdepartment`, `usersitemap` where `h.isactive = 1`).
3. Once verified in HINAI, the system queries local MySQL `login` table by `username`:
   - If not found -> error: `"User don't have module rights"`.
   - If found -> session/JWT stores: `id`, `username`, `rights`, `department_id`, `department_role`, `name`, `mobile_no`.
4. **Site Privileges**: System queries `privilege_site` joined with `site` (`WHERE login_id = :userId AND site.status = 'Active'`) to get the user's allowed `site_id` list (`site_list`).
5. **Post-login landing**:
   - If `rights == '1'` -> redirect to **Work Order List** (`workorder_list.php`).
   - Otherwise -> redirect to **Gate Pass List** (`getpass_list.php`).

### 2.2 Permission Matrix

| Capability                                                                  | Condition                                                                                                                                                                                     |
| :-------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| View Work Order List, Create WO, WO Docs, Print PO (HINAI), Reports         | `rights === '1'`                                                                                                                                                                              |
| View, Edit, Print, Excel Export, Approve WO                                 | `rights === '1'` (and status rules below)                                                                                                                                                     |
| Cancel `Pending` WO (both `status='Pending'` & `approved_status='Pending'`) | `rights === '1'`                                                                                                                                                                              |
| Cancel `Approved` WO (`status='Pending'` & `approved_status='Approved'`)    | `rights === '1'` (row Action cell shows Cancel; GRN cell additionally shows Cancel for `username IN ('12212007', '12308014', '10000365')`)                                                    |
| Create GRN (`grn_form`), View GRN List, GRN Docs, Edit/Approve GRN          | `rights === '1'` AND user has department access in header (`id == '40'` or `department_id IN (11,44,60,61,62,63,64,70,71,72,79,82,84,91,110,111,121,125,146,147,17088678,19101117,55978093)`) |
| Cancel `Pending` GRN                                                        | `rights === '1'`                                                                                                                                                                              |
| Cancel `Approved` GRN                                                       | `rights === '1'` AND `username IN ('12212007', '12308014', '10000365')`                                                                                                                       |
| Data Scoping                                                                | All WO, GRN, and Doc queries filter by user's `privilege_site` (`site_id IN (site_list)`).                                                                                                    |
| Site Exclusion on WO Create                                                 | `work_order_form.php` excludes `site_id = 3` (Columbia Asia) from the Site dropdown.                                                                                                          |

> **Migration Recommendation (Node/React):** Replace hardcoded usernames (`12212007`, `12308014`, `10000365`) and hardcoded `department_id` lists with explicit permission flags or roles in the database (e.g., `can_cancel_approved_wo`, `can_cancel_approved_grn`, `can_access_grn`).

---

## 3. End-to-End Business Flow & State Machines

### 3.1 High-Level Process Flow

```mermaid
flowchart LR
    A[Login via HINAI + Local Rights] --> B[Work Order List]
    B --> C[Create Work Order]
    C -->|Save| D["WO Created (Status: Pending / Approved: Pending)"]
    D -->|Edit| E[Edit Work Order]
    D -->|View & Approve| F["WO Approved (Status: Pending / Approved: Approved)"]
    D -->|Cancel| X1["WO Cancelled (Status: Cancel / Approved: Cancel)"]
    F -->|Create GRN| G[GRN Form]
    G -->|Save GRN| H["GRN Created (Status: Pending)"]
    H -->|Update item.received_qty| I{All WO items fully received?}
    I -->|No| J["WO Status -> Partially Close"]
    I -->|Yes| K["WO Status -> Closed"]
    H -->|View & Approve| L["GRN Approved (Status: Approved)"]
    H -->|Edit| M[Edit GRN & Recalculate WO Status]
    H -->|Cancel| N["GRN Cancelled + Rollback item.received_qty"]
    F --> O[Work Order Docs]
    H --> P[GRN Docs]
```

### 3.2 Work Order Status State Machine

Work Orders maintain **two** status fields in `work_order_data`:

- `status`: `'Pending' | 'Partially Close' | 'Closed' | 'Cancel'`
- `approved_status`: `'Pending' | 'Approved' | 'Cancel' | ''`

| Current `status`              | Current `approved_status` | Trigger / Action                                       | Next `status`     | Next `approved_status` | Side Effects                                                                          |
| :---------------------------- | :------------------------ | :----------------------------------------------------- | :---------------- | :--------------------- | :------------------------------------------------------------------------------------ |
| _(New)_                       | _(New)_                   | Save WO                                                | `Pending`         | `Pending`              | Inserts `work_order_data`, `item`, `freight_charges`, `term_condition`, `attachment`. |
| `Pending`                     | `Pending`                 | Edit WO                                                | `Pending`         | `Pending`              | Updates header, items (insert/update/delete), freight, T&Cs, attachments.             |
| `Pending`                     | `Pending`                 | Approve WO                                             | `Pending`         | `Approved`             | Sets `approved_by_id` (recommended: also `approved_date`).                            |
| `Pending`                     | `Pending` or `Approved`   | Cancel WO                                              | `Cancel`          | `Cancel`               | Sets `cancel_by_id`, `cancel_date`.                                                   |
| `Pending` / `Partially Close` | `Approved`                | GRN Submitted/Edited (some items pending)              | `Partially Close` | `Approved`             | Sets `modified`.                                                                      |
| `Pending` / `Partially Close` | `Approved`                | GRN Submitted/Edited (all items `received_qty == qty`) | `Closed`          | `Approved`             | Sets `modified`.                                                                      |

> **UI Display Rule for `Approve Status` column (`workorder_list.php`):**
>
> - If `status == 'Cancel'` -> display `"Cancel"`
> - Else if `status == 'Closed'` -> display `"Closed"`
> - Else -> display `approved_status` (`"Pending"` or `"Approved"`).

### 3.3 GRN Status State Machine

GRNs maintain `status`: `'Pending' | 'Approved' | 'Cancel'` (default `'Pending'`).

| Current `status`                             | Trigger / Action | Next `status` | Side Effects                                                                                                                                                                                                                                     |
| :------------------------------------------- | :--------------- | :------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _(New)_                                      | Submit GRN       | `Pending`     | Inserts `grn`, `grn_item`, `grn_attachment`; increments `item.received_qty`; sets WO `status` to `Partially Close` or `Closed`.                                                                                                                  |
| `Pending`                                    | Edit GRN         | `Pending`     | Updates `grn`, `grn_item`, adjusts `item.received_qty` by delta `(new_received - old_received)`, recalculates WO `status` (`Partially Close` / `Closed`).                                                                                        |
| `Pending`                                    | Approve GRN      | `Approved`    | Sets `approved_by`, `approve_date`.                                                                                                                                                                                                              |
| `Pending` (or `Approved` by privileged user) | Cancel GRN       | `Cancel`      | Subtracts `grn_item.received_qty` from `item.received_qty`; sets `cancel_by`, `cancel_date`. _(Note: Legacy PHP does not revert WO `status` back from `Closed`/`Partially Close` on GRN cancel; consider recalculating WO `status` in Node.js!)_ |

---

## 4. Database Schema & Master Data Structures

### 4.1 Entity Relationship Diagram

```mermaid
erDiagram
    login ||--o{ privilege_site : "has"
    site ||--o{ privilege_site : "assigned"
    site ||--o{ work_order_data : "belongs_to"
    store ||--o{ work_order_data : "categorizes"
    login ||--o{ work_order_data : "creates/approves/cancels"
    work_order_data ||--|{ item : "contains"
    work_order_data ||--o| freight_charges : "has"
    work_order_data ||--o{ term_condition : "has"
    work_order_data ||--o{ attachment : "has"
    work_order_data ||--o{ grn : "fulfilled_by"
    grn ||--|{ grn_item : "receives"
    item ||--o{ grn_item : "mapped_to"
    grn ||--o{ grn_attachment : "has"
```

### 4.2 Legacy MySQL Table Definitions (Reference Only)

#### 1. `work_order_data` (WO Header)

```sql
CREATE TABLE `work_order_data` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `sr_no` int(11) NOT NULL,
  `site_id` int(11) NOT NULL,
  `work_order_no` varchar(255) NOT NULL,
  `work_order_date` varchar(255) NOT NULL,         -- Stored as 'YYYY-MM-DD'
  `sub` varchar(255) NOT NULL,                     -- Subject
  `reference` varchar(255) DEFAULT NULL,
  `ref_date` date DEFAULT NULL,
  `store_id` int(11) NOT NULL,
  `vendor_code` varchar(100) NOT NULL,             -- From Oracle HINAI vendor.vendorcode
  `vendorname` varchar(100) NOT NULL,
  `vendoraddress` varchar(500) NOT NULL,
  `vendorcontact` varchar(100) NOT NULL,
  `vendorphone` varchar(100) NOT NULL,
  `city` varchar(100) DEFAULT NULL,
  `state` varchar(100) DEFAULT NULL,
  `contact_person` varchar(255) DEFAULT NULL,      -- Hospital contact person & phone
  `created_by_id` int(11) NOT NULL,
  `updated_by_id` int(11) DEFAULT NULL,
  `approved_by_id` int(11) DEFAULT NULL,
  `cancel_by_id` int(11) DEFAULT NULL,
  `cancel_date` date DEFAULT NULL,
  `approved_date` datetime DEFAULT NULL,
  `work_order_amt` varchar(255) NOT NULL,          -- Total net amount incl. tax & freight
  `status` enum('Pending','Partially Close','Closed','Cancel') NOT NULL,
  `approved_status` enum('Pending','Approved','Cancel','') NOT NULL DEFAULT 'Pending',
  `created` datetime NOT NULL,
  `modified` datetime NOT NULL,
  `penalty` longtext,
  `indemnity` longtext,
  `termination` longtext,
  `governing` longtext,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
```

> _Note:_ In the target **Node.js + PostgreSQL** schema (see Section 4.5), `work_order_date` is typed as `DATE`, `work_order_amt` as `NUMERIC(14,2)`, and `safety_clause` is added as a persisted `TEXT` column.

#### 2. `item` (WO Line Items)

```sql
CREATE TABLE `item` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `work_order_data_id` int(11) NOT NULL,
  `description` text NOT NULL,
  `qty` decimal(11,2) NOT NULL,
  `um` varchar(100) NOT NULL,                      -- Unit of Measure
  `rate` varchar(50) NOT NULL,                     -- Unit rate (use DECIMAL(12,5) in new schema)
  `discount` decimal(11,2) NOT NULL,               -- Input discount value (% or flat rupee)
  `percent_rupee` varchar(255) NOT NULL,           -- '%' or 'rupee' or ''
  `discount_amt` varchar(255) NOT NULL,            -- Computed discount amount
  `tax` varchar(255) NOT NULL,                     -- Tax rate: '', '0', '5', '12', '18', '28'
  `tax_amt` decimal(11,2) NOT NULL,                -- Computed tax amount
  `net_amt` decimal(11,2) NOT NULL,                -- (qty * rate - discount_amt) + tax_amt
  `short_close` int(11) NOT NULL,                  -- Default 0
  `pre_close` int(11) NOT NULL,                    -- Default 0
  `received_qty` decimal(11,2) NOT NULL,           -- Cumulative GRN received qty
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
```

#### 3. `freight_charges` (WO Freight)

```sql
CREATE TABLE `freight_charges` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `work_order_data_id` int(11) NOT NULL,
  `freight_amt` decimal(11,2) NOT NULL,
  `freight_tax` int(11) NOT NULL,                  -- 0, 5, 12, 18
  `freight_tax_amt` decimal(11,2) NOT NULL,
  `net_freight_amt` decimal(11,2) NOT NULL,
  `freight_description` text NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
```

#### 4. `term_condition` (WO Custom Terms & Conditions)

```sql
CREATE TABLE `term_condition` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `work_order_data_id` int(11) NOT NULL,
  `code` varchar(255) NOT NULL,
  `term_condition` text,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
```

#### 5. `attachment` (WO Uploaded Documents)

```sql
CREATE TABLE `attachment` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `work_order_data_id` int(11) NOT NULL,
  `files` varchar(255) NOT NULL,                   -- Filename stored on disk
  `site_id` int(11) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
```

#### 6. `grn` (GRN Header)

```sql
CREATE TABLE `grn` (
  `grn_id` int(11) NOT NULL AUTO_INCREMENT,
  `grn_no` varchar(255) NOT NULL,
  `invoice_no` varchar(200) NOT NULL,
  `in_date` date NOT NULL,
  `work_order_data_id` int(11) NOT NULL,
  `freight_amt` decimal(11,2) NOT NULL,
  `freight_tax` int(11) NOT NULL,
  `freight_tax_amt` decimal(11,2) NOT NULL,
  `net_freight_amt` decimal(11,2) NOT NULL,
  `freight_description` text NOT NULL,
  `net_grn_amt` decimal(20,2) NOT NULL,
  `created_by` int(11) NOT NULL,
  `updated_by` int(11) DEFAULT NULL,
  `approved_by` int(11) DEFAULT NULL,
  `approve_date` datetime DEFAULT NULL,
  `cancel_by` int(11) DEFAULT NULL,
  `cancel_date` datetime DEFAULT NULL,
  `status` enum('Pending','Approved','Cancel') NOT NULL DEFAULT 'Pending',
  `remarks` text,
  `created` datetime NOT NULL,
  `updated` datetime NOT NULL,
  PRIMARY KEY (`grn_id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
```

#### 7. `grn_item` (GRN Line Items)

```sql
CREATE TABLE `grn_item` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `grn_id` int(11) NOT NULL,
  `item_id` int(11) NOT NULL,                      -- FK -> item.id
  `received_qty` decimal(11,2) NOT NULL,           -- Qty received in THIS GRN
  `um` varchar(20) NOT NULL,
  `grn_amt` varchar(255) NOT NULL,                 -- Pro-rata item amount incl. discount & tax
  `created` datetime NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
```

#### 8. `grn_attachment` (GRN Uploaded Documents)

```sql
CREATE TABLE `grn_attachment` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `grn_id` int(11) NOT NULL,
  `file` varchar(255) NOT NULL,
  `site_id` int(11) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
```

#### 9. Auth & Master Tables (`login`, `privilege_site`, `site`, `store`)

```sql
CREATE TABLE `login` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `username` varchar(255) NOT NULL,
  `password` varchar(255) NOT NULL,
  `rights` enum('0','1','2','3') NOT NULL,
  `department_id` int(11) DEFAULT NULL,
  `department_role` varchar(100) DEFAULT NULL,
  `name` varchar(100) DEFAULT NULL,
  `mobile_no` bigint(20) DEFAULT NULL,
  `email` varchar(150) DEFAULT NULL,
  `status` int(11) DEFAULT '1',
  `created_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;

CREATE TABLE `privilege_site` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `login_id` int(11) NOT NULL,
  `site_id` int(11) NOT NULL,                      -- Matches site.site_id (NOT site.id)
  `created` datetime NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;

CREATE TABLE `site` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `site_name` varchar(100) NOT NULL,
  `site_id` int(11) NOT NULL,                      -- Business Site ID used across all tables
  `site_code` varchar(11) NOT NULL,
  `status` varchar(10) NOT NULL DEFAULT 'Active',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;

CREATE TABLE `store` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `store_code` varchar(255) NOT NULL,
  `store_name` varchar(255) NOT NULL,
  `sequence` int(11) NOT NULL,
  `status` enum('Active','InActive') NOT NULL,
  `created` datetime NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
```

#### 4.3 Master Data Values (`site` & `store`)

**`site` Master:**
| `id` | `site_id` | `site_name` | `site_code` | `status` | PDF Header Image |
| :---: | :---: | :--- | :--- | :--- | :--- |
| 1 | `2` | Ahmedabad | `AHM` | Active | `ZAH_header.png` |
| 2 | `3` | Columbia Asia | `AHM/CA` | Active | `ZAH_header.png` _(excluded from WO Create)_ |
| 5 | `4` | Vadodara | `VAD` | Active | `ZVH_header.png` |
| 6 | `5` | Cancer Hospital | `AHM/ZCH` | Active | `ZCH_header.png` |
| 3 | `14` | Anand | `AND` | Active | `ZAN_header.png` |
| 7 | `100` | SURAT HOSPITAL | `ZHSU` | Active | `ZHSU_header.png` |
| 4 | `2567859` | Sitapur Hospital | `ZSH` | Active | `ZSH_header.png` |

**`store` Master:**
| `id` | `store_code` | `store_name` | `status` |
| :---: | :--- | :--- | :--- |
| 1 | `GEN` | General 1 | Active |
| 2 | `BIO` | Bio-Medical | Active |
| 3 | `MKT` | Marketing | Active |
| 4 | `ENG` | Engineering & Maintenance | Active |
| 5 | `IT` | Information & Technology | Active |
| 7 | `OT` | OT | Active |
| 8 | `mrd` | MRD | Active |
| 9 | `END` | Endoscopy | Active |
| 10 | `BBK` | Blood Bank | Active |
| 11 | `LAB` | Laboratory | Active |
| 12 | `PHY` | Pharmacy | Active |

#### 4.4 External Oracle HINAI Vendor Query (`hinaiconn.php`)

Vendors are fetched live from Oracle HINAI (`vendor`, `vendor_contact_map`, `contactdetails`, `prefix_master`, `citymaster`, `state`, `country` where `cd.contacttype = 3`):

- List returns: `VENDORCODE`, `VENDORNAME`, `ADDRESS`, `CITY_NAME`, `STATE_NAME`, `COUNTRY`, `ZIP`, `PHONE1`, `PHONE2`, `MOBILE1`, `STATUS`.
- Detail lookup by `VENDORCODE` returns: `vendorname`, `vendoraddress`, `vendorcontact` (`prefix firstname lastname`), `vendorphone` (`PHONE1`), `city`, `state`.

#### 4.5 Target Migration DDL (PostgreSQL 14+ Tables, Triggers, Indexes, FKs & Seed Data)

Use this clean **PostgreSQL** schema when creating tables in your new **React + Node.js + PostgreSQL** project. It preserves 100% compatibility with all Work Order & GRN features while upgrading legacy MyISAM/latin1 tables to proper `NUMERIC`, `DATE`, `TIMESTAMPTZ`, `BOOLEAN`, `CHECK` constraints, indexes, foreign keys, auto-updated timestamps, and `safety_clause` persistence:

```sql
-- Shared trigger function to auto-update `modified` / `updated` timestamps on row UPDATE
CREATE OR REPLACE FUNCTION set_row_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_TABLE_NAME = 'work_order_data' THEN
    NEW.modified = NOW();
  ELSIF TG_TABLE_NAME = 'grn' THEN
    NEW.updated = NOW();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. Master: Sites (includes PDF metadata so site config is data-driven)
CREATE TABLE site (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  site_id INTEGER NOT NULL,                        -- Business Site ID (2, 3, 4, 5, 14, 100, 2567859)
  site_name VARCHAR(100) NOT NULL,
  site_code VARCHAR(20) NOT NULL,
  header_image VARCHAR(100),                       -- e.g. 'ZAH_header.png'
  billing_address TEXT,
  signatory_name VARCHAR(255),
  status VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'InActive')),
  CONSTRAINT uq_site_business_id UNIQUE (site_id)
);

-- 2. Master: Stores
CREATE TABLE store (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  store_code VARCHAR(50) NOT NULL,
  store_name VARCHAR(255) NOT NULL,
  sequence INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'InActive')),
  created TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_store_code UNIQUE (store_code)
);

-- 3. Auth: Users & Site Privileges
CREATE TABLE login (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  username VARCHAR(100) NOT NULL,
  password VARCHAR(255) NOT NULL,
  rights VARCHAR(1) NOT NULL DEFAULT '0' CHECK (rights IN ('0', '1', '2', '3')),
  department_id INTEGER,
  department_role VARCHAR(100),
  name VARCHAR(100),
  mobile_no VARCHAR(20),
  email VARCHAR(150),
  can_cancel_approved BOOLEAN NOT NULL DEFAULT FALSE, -- Replaces hardcoded usernames 12212007/12308014/10000365
  status INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uq_login_username UNIQUE (username)
);

CREATE TABLE privilege_site (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  login_id INTEGER NOT NULL REFERENCES login(id) ON DELETE CASCADE,
  site_id INTEGER NOT NULL REFERENCES site(site_id) ON DELETE CASCADE,
  created TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_priv_login_site UNIQUE (login_id, site_id)
);
CREATE INDEX idx_priv_site ON privilege_site(site_id);

-- 4. Work Order Header
CREATE TABLE work_order_data (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  sr_no INTEGER NOT NULL,
  site_id INTEGER NOT NULL REFERENCES site(site_id),
  work_order_no VARCHAR(255) NOT NULL,
  work_order_date DATE NOT NULL,
  is_capex BOOLEAN NOT NULL DEFAULT FALSE,
  sub VARCHAR(255) NOT NULL,
  reference VARCHAR(255),
  ref_date DATE,
  store_id INTEGER NOT NULL REFERENCES store(id),
  vendor_code VARCHAR(100) NOT NULL,
  vendorname VARCHAR(150) NOT NULL,
  vendoraddress VARCHAR(500) NOT NULL,
  vendorcontact VARCHAR(100) NOT NULL DEFAULT '',
  vendorphone VARCHAR(100) NOT NULL DEFAULT '',
  city VARCHAR(100),
  state VARCHAR(100),
  contact_person VARCHAR(255),
  created_by_id INTEGER NOT NULL REFERENCES login(id),
  updated_by_id INTEGER REFERENCES login(id),
  approved_by_id INTEGER REFERENCES login(id),
  approved_date TIMESTAMPTZ,
  cancel_by_id INTEGER REFERENCES login(id),
  cancel_date TIMESTAMPTZ,
  work_order_amt NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Partially Close', 'Closed', 'Cancel')),
  approved_status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (approved_status IN ('Pending', 'Approved', 'Cancel')),
  penalty TEXT,
  indemnity TEXT,
  termination TEXT,
  governing TEXT,
  safety_clause TEXT,
  created TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  modified TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_wo_no UNIQUE (work_order_no)
);
CREATE INDEX idx_wo_site_date ON work_order_data(site_id, work_order_date DESC);
CREATE INDEX idx_wo_store ON work_order_data(store_id);
CREATE INDEX idx_wo_status ON work_order_data(status, approved_status);

CREATE TRIGGER trg_wo_modified
BEFORE UPDATE ON work_order_data
FOR EACH ROW EXECUTE FUNCTION set_row_timestamp();

-- 5. Work Order Line Items
CREATE TABLE item (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  work_order_data_id INTEGER NOT NULL REFERENCES work_order_data(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  qty NUMERIC(12,2) NOT NULL,
  um VARCHAR(100) NOT NULL DEFAULT '',
  rate NUMERIC(14,5) NOT NULL,
  discount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  percent_rupee VARCHAR(10) NOT NULL DEFAULT '' CHECK (percent_rupee IN ('', '%', 'rupee')),
  discount_amt NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  tax NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  tax_amt NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  net_amt NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  short_close BOOLEAN NOT NULL DEFAULT FALSE,
  pre_close BOOLEAN NOT NULL DEFAULT FALSE,
  received_qty NUMERIC(12,2) NOT NULL DEFAULT 0.00
);
CREATE INDEX idx_item_wo ON item(work_order_data_id);

-- 6. Work Order Freight Charges
CREATE TABLE freight_charges (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  work_order_data_id INTEGER NOT NULL REFERENCES work_order_data(id) ON DELETE CASCADE,
  freight_amt NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  freight_tax INTEGER NOT NULL DEFAULT 0,
  freight_tax_amt NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  net_freight_amt NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  freight_description TEXT,
  CONSTRAINT uq_freight_wo UNIQUE (work_order_data_id)
);

-- 7. Work Order Custom Terms & Conditions
CREATE TABLE term_condition (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  work_order_data_id INTEGER NOT NULL REFERENCES work_order_data(id) ON DELETE CASCADE,
  code VARCHAR(255) NOT NULL,
  term_condition TEXT NOT NULL
);
CREATE INDEX idx_tc_wo ON term_condition(work_order_data_id);
CREATE INDEX idx_tc_code ON term_condition(code);

-- 8. Work Order Attachments
CREATE TABLE attachment (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  work_order_data_id INTEGER NOT NULL REFERENCES work_order_data(id) ON DELETE CASCADE,
  files VARCHAR(255) NOT NULL,
  site_id INTEGER NOT NULL REFERENCES site(site_id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_att_wo ON attachment(work_order_data_id);
CREATE INDEX idx_att_site ON attachment(site_id);

-- 9. GRN Header
CREATE TABLE grn (
  grn_id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  grn_no VARCHAR(255) NOT NULL,
  invoice_no VARCHAR(200) NOT NULL,
  in_date DATE NOT NULL,
  work_order_data_id INTEGER NOT NULL REFERENCES work_order_data(id),
  freight_amt NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  freight_tax INTEGER NOT NULL DEFAULT 0,
  freight_tax_amt NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  net_freight_amt NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  freight_description TEXT,
  net_grn_amt NUMERIC(20,2) NOT NULL DEFAULT 0.00,
  created_by INTEGER NOT NULL REFERENCES login(id),
  updated_by INTEGER REFERENCES login(id),
  approved_by INTEGER REFERENCES login(id),
  approve_date TIMESTAMPTZ,
  cancel_by INTEGER REFERENCES login(id),
  cancel_date TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Cancel')),
  remarks TEXT,
  created TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_grn_no UNIQUE (grn_no)
);
CREATE INDEX idx_grn_wo ON grn(work_order_data_id);
CREATE INDEX idx_grn_created ON grn(created DESC);
CREATE INDEX idx_grn_invoice ON grn(invoice_no);

CREATE TRIGGER trg_grn_updated
BEFORE UPDATE ON grn
FOR EACH ROW EXECUTE FUNCTION set_row_timestamp();

-- 10. GRN Line Items
CREATE TABLE grn_item (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  grn_id INTEGER NOT NULL REFERENCES grn(grn_id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES item(id),
  received_qty NUMERIC(12,2) NOT NULL,
  um VARCHAR(20) NOT NULL DEFAULT '',
  grn_amt NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  created TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_grn_item_grn ON grn_item(grn_id);
CREATE INDEX idx_grn_item_item ON grn_item(item_id);

-- 11. GRN Attachments
CREATE TABLE grn_attachment (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  grn_id INTEGER NOT NULL REFERENCES grn(grn_id) ON DELETE CASCADE,
  file VARCHAR(255) NOT NULL,
  site_id INTEGER NOT NULL REFERENCES site(site_id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_grn_att_grn ON grn_attachment(grn_id);
CREATE INDEX idx_grn_att_site ON grn_attachment(site_id);
```

**Master Seed SQL (`site` & `store` — PostgreSQL):**

```sql
INSERT INTO site (id, site_id, site_name, site_code, header_image, billing_address, signatory_name, status) VALUES
(1, 2, 'Ahmedabad', 'AHM', 'ZAH_header.png', 'M/S. Zydus Hospitals & Healthcare Research Pvt.Ltd. Plot No.232, Zydus Hospitals Road(Hebatpur),Nr.Sola Bridge,S.G.Highway, Thaltej, Ahmedabad - 380054.', 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.', 'Active'),
(2, 3, 'Columbia Asia', 'AHM/CA', 'ZAH_header.png', 'M/S. Zydus Hospitals & Healthcare Research Pvt.Ltd. Plot No.221/222, Zydus Hospitals Road(Hebatpur), Thaltej, Ahmedabad - 380054.', 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.', 'Active'),
(3, 14, 'Anand', 'AND', 'ZAN_header.png', '', 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.', 'Active'),
(4, 2567859, 'Sitapur Hospital', 'ZSH', 'ZSH_header.png', 'Zydus Sitapur Hospital (Unit of Ramanbhai Foundation), Final Plot no. 715/1 (Original Plot No. 715) of Draft Town Planning Scheme No. 3 of Sitapur, Tal: Mandal, Dist. Ahmedabad', 'For, Zydus Sitapur Hospital (Unit of Ramanbhai Foundation).', 'Active'),
(5, 4, 'Vadodara', 'VAD', 'ZVH_header.png', 'M/S. Survey No. 432 & 436, Plot No. 79, TPS No.20, Shreeyukt, Nr.Akshar Chowk, Old Padra Road, Vadodara - 390020.', 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.', 'Active'),
(6, 5, 'Cancer Hospital', 'AHM/ZCH', 'ZCH_header.png', 'M/S. Zydus Hospitals & Healthcare Research Pvt.Ltd. Plot No.221/222, Zydus Hospitals Road(Hebatpur), Thaltej, Ahmedabad - 380054.', 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.', 'Active'),
(7, 100, 'SURAT HOSPITAL', 'ZHSU', 'ZHSU_header.png', 'Plot No.56/2, Survey No.379/2, TP Scheme No.28, Moje Vesu, Taluka Majura, Surat - 395007', 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.', 'Active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO store (id, store_code, store_name, sequence, status) VALUES
(1, 'GEN', 'General 1', 0, 'Active'),
(2, 'BIO', 'Bio-Medical', 0, 'Active'),
(3, 'MKT', 'Marketing', 0, 'Active'),
(4, 'ENG', 'Engineering & Maintenance', 0, 'Active'),
(5, 'IT', 'Information & Technology', 0, 'Active'),
(7, 'OT', 'OT', 0, 'Active'),
(8, 'mrd', 'MRD', 0, 'Active'),
(9, 'END', 'Endoscopy', 0, 'Active'),
(10, 'BBK', 'Blood Bank', 0, 'Active'),
(11, 'LAB', 'Laboratory', 0, 'Active'),
(12, 'PHY', 'Pharmacy', 0, 'Active')
ON CONFLICT (id) DO NOTHING;

-- Sync PostgreSQL identity sequences after seeding explicit IDs (run after data migration too)
SELECT setval(pg_get_serial_sequence('site', 'id'), COALESCE((SELECT MAX(id) FROM site), 1));
SELECT setval(pg_get_serial_sequence('store', 'id'), COALESCE((SELECT MAX(id) FROM store), 1));
```

#### 4.6 Feature-to-Table CRUD Matrix

| Feature / Action                            | Tables Read (`SELECT`)                                                                                              | Tables Modified (`INSERT` / `UPDATE` / `DELETE`)                                                                                             |
| :------------------------------------------ | :------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------- |
| **Login & Site Scope**                      | HINAI `hisuser`, `login`, `privilege_site`, `site`                                                                  | _(None)_                                                                                                                                     |
| **Work Order List & Filters**               | `work_order_data`, `site`, `store`                                                                                  | _(None)_                                                                                                                                     |
| **Create Work Order (Form Load & Lookups)** | `privilege_site`, `site`, `store`, `work_order_data` (`MAX(sr_no)`), `term_condition` (code search), HINAI `vendor` | _(None)_                                                                                                                                     |
| **Save Work Order**                         | `work_order_data` (`MAX(sr_no)`), `site`, `store`                                                                   | `INSERT` -> `work_order_data`, `item`, `freight_charges`, `term_condition`, `attachment`                                                     |
| **Edit Work Order (Load & Save)**           | `work_order_data`, `site`, `store`, `item`, `freight_charges`, `term_condition`, `attachment`, HINAI `vendor`       | `UPDATE` -> `work_order_data`, `item`, `freight_charges`, `term_condition`; `INSERT`/`DELETE` -> `item`, `term_condition`, `attachment`      |
| **View & Approve Work Order**               | `work_order_data`, `site`, `store`, `item`, `freight_charges`, `term_condition`, `attachment`                       | `UPDATE` -> `work_order_data` (`approved_status`, `approved_by_id`, `approved_date`)                                                         |
| **Cancel Work Order**                       | `work_order_data`                                                                                                   | `UPDATE` -> `work_order_data` (`status='Cancel'`, `approved_status='Cancel'`, `cancel_by_id`, `cancel_date`)                                 |
| **WO PDF & Excel CSV Export**               | `work_order_data`, `login`, `item`, `freight_charges`, `term_condition`, `attachment`                               | _(None)_                                                                                                                                     |
| **Work Order Docs (`document.php`)**        | `attachment`, `work_order_data`, `site`, `privilege_site`                                                           | _(Optional `DELETE` -> `attachment`)_                                                                                                        |
| **GRN List & Filters**                      | `grn`, `work_order_data`, `store`, `site`, `privilege_site`                                                         | _(None)_                                                                                                                                     |
| **Create GRN (Load & Invoice Check)**       | `work_order_data`, `site`, `store`, `item`, `freight_charges`, `grn` (`MAX(grn_id)`, duplicate invoice check)       | _(None)_                                                                                                                                     |
| **Submit GRN**                              | `grn` (`MAX(grn_id)`), `site`, `store`, `item`                                                                      | `INSERT` -> `grn`, `grn_item`, `grn_attachment`; `UPDATE` -> `item.received_qty`, `work_order_data.status`                                   |
| **Edit GRN**                                | `grn`, `work_order_data`, `site`, `store`, `grn_item`, `item`, `grn_attachment`                                     | `UPDATE` -> `grn`, `grn_item`, `item.received_qty`, `work_order_data.status`; `INSERT`/`DELETE` -> `grn_attachment`                          |
| **View & Approve GRN**                      | `grn`, `work_order_data`, `site`, `store`, `grn_item`, `item`, `grn_attachment`                                     | `UPDATE` -> `grn` (`status='Approved'`, `approved_by`, `approve_date`)                                                                       |
| **Cancel GRN**                              | `grn_item`, `item`                                                                                                  | `UPDATE` -> `item.received_qty` (rollback), `grn` (`status='Cancel'`, `cancel_by`, `cancel_date`), `work_order_data.status` _(in new build)_ |
| **GRN PDF (`grn_pdf.php`)**                 | `grn`, `work_order_data`, `store`, `site`, `grn_item`, `item`, `grn_attachment`                                     | _(None)_                                                                                                                                     |
| **GRN Docs (`grn_doc.php`)**                | `grn_attachment`, `grn`, `work_order_data`, `site`, `privilege_site`                                                | _(Optional `DELETE` -> `grn_attachment`)_                                                                                                    |
| **Reports (`report.php`)**                  | `work_order_data`, `item`, `grn`, `grn_item`, `store`, `site`, `login`, HINAI `vendor`                              | _(None)_                                                                                                                                     |

---

## 5. Detailed Functional Requirements by Screen

### 5.1 Work Order List (`workorder_list.php`)

**Initial Load:**

- Fetches Work Orders from `work_order_data` joined with `store` and `site` where:
  - `w.site_id IN (:user_site_list)`
  - `w.work_order_date > CURRENT_DATE - INTERVAL '6 months'` _(legacy MySQL: `DATE_SUB(NOW(), INTERVAL 6 MONTH)`)_
  - Ordered by `w.id DESC`.
- Clears any draft keys in `localStorage` (`hasOldDataArr`, `work_ordered_amt`, `rowvalue`).

**Filters & Navigation:**

- **Site Filter (`sitewise`)**: Options from user's `privilege_site` + `"All"` (`site_list`). Changing triggers server fetch (`site_id`) returning matching WOs (without the 6-month restriction).
- **Date Range Filter (`date1` From Date, `date2` To Date + `Get` button)**: Defaults to 6 months ago (1st of month) to today (`dd-mm-yyyy`). Fetches WOs where `work_order_date BETWEEN sdate AND edate` within `site_list`.
- **Inline Column Search**: Live client-side text filters on `Site`, `Vendor`, `Store`, `Status`, `Approve Status`.
- **Top Action**: `Work Order Docs` button -> navigates to Work Order Documents screen.

**Table Columns:**
`Sr.No` | `Site` | `Work Order No` | `Order Date (dd-mm-yyyy)` | `Vendor` | `Store` | `Work Order Amount` | `Status` | `Approve Status` | `Action` | `GRN`

**Row-Level Action Matrix (`rights === '1'`):**
| `status` | `approved_status` | `Action` Column Icons | `GRN` Column Icons |
| :--- | :--- | :--- | :--- |
| `Pending` | `Pending` | Excel (CSV), Print PDF, View, Edit, Cancel | _(Empty)_ |
| `Pending` | `Approved` | Excel (CSV), Print PDF, View, Cancel | Create GRN (`grn_form`) + _(Cancel icon for privileged usernames)_ |
| `Partially Close` | `Approved` | Excel (CSV), Print PDF, View | Create GRN (`grn_form`) + _(Cancel icon for privileged usernames)_ |
| `Closed` | `Approved` | Excel (CSV), Print PDF, View | Create GRN (`grn_form` opens read-only without Save button) + _(Cancel icon for privileged usernames)_ |
| `Cancel` | `Cancel` | Excel (CSV), View | _(Empty)_ |

**Cancel Work Order Behaviour:**

- Shows confirmation dialog: `"Sure you want to cancel"`.
- Calls backend cancel endpoint -> sets `status = 'Cancel'`, `approved_status = 'Cancel'`, `cancel_by_id = currentUser.id`, `cancel_date = now`.
- Updates row UI immediately (status -> `Cancel`, approve status -> `Cancel`, removes Edit/Cancel/Print actions).

---

### 5.2 Create / Edit / View Work Order (`work_order_form.php`, `_edit.php`, `_view.php`)

#### Header Section

- **Work Order No**: Auto-generated preview `ZHHRPL/{site_code}/WO/{FY}/{store_code}/{padded_sr_no}[C]` (finalized server-side on save).
- **Subject (`sub`)**: Required text input.
- **Capex (`capex`)**: Checkbox (Create only). When checked, appends `'C'` to `work_order_no`.
- **Add (`other`)**: Checkbox. When checked (requires Vendor selected first on Create), opens **"Change Address And Number"** modal allowing override of `vendoraddress`, `city`, `state`, `vendorcontact`, `vendorphone` for this WO.
  - On Create: updates hidden form inputs before Save.
  - On Edit: `Save changes` calls `newajax.php` to immediately update vendor contact/address in `work_order_data`.
- **Ref (`ref`)**: Optional reference string (e.g., quotation/PR number).
- **Date (`date`)**: Current date (`dd/mm/yyyy` display, `YYYY-MM-DD` stored). Immutable on Edit.
- **Ref Date (`refdate`)**: Datepicker (`dd/mm/yyyy`), defaults to today.
- **Site (`site`)**: Required dropdown (from `privilege_site` excluding `site_id = 3`). Read-only on Edit.
- **Store (`store`)**: Required dropdown (from `store`). Read-only on Edit.
- **Vendor (`vendor`)**: Required searchable dropdown from HINAI Oracle. Selecting auto-populates `vendorname`, `vendoraddress`, `vendorperson`, `vendorphone`, `city`, `state`.
- **Work Order Amount (`order_amount`)**: Read-only auto-calculated sum of all items' `amt_tax` + `freight_amount`.
- **Contact Person & Number (`contact_person`)**: Optional text (`Eg: XXXXXX (M) XXXXXXXXXX`).

#### Tab 1: Item

Repeatable item rows (`Add More` adds a row after validating existing rows; `Remove` deletes a row when `total_row > 0`; Edit mode tracks `deleted_item_id` for DB deletion):

- **Item Description** (`description`, required textarea)
- **Quantity** (`qty`, required decimal `> 0`)
- **Um** (`um`, optional text, e.g., Nos, Kg, Set)
- **Rate** (`rate`, required numeric `> 0`)
- **Discount** (`discount`, optional numeric `>= 0`) + **Type** (`count`: `"" | "%" | "rupee"`; required if `discount > 0`)
- **Discount Amount** (`amount`, read-only computed)
- **Tax** (`tax`: `"" | 28 | 18 | 12 | 5 | 0`)
- **Total Tax** (`taxamount`, read-only computed)
- **Amount With Tax** (`amt_tax`, read-only computed)

#### Tab 2: Freight Charges

- **Freight Charges** (`freight_charge`, numeric)
- **Tax** (`freight_tax`: `"" | 18 | 12 | 5 | 0`)
- **Freight Tax amount** (`freight_tax_amt`, read-only computed)
- **Total Freight Charges** (`freight_amount`, read-only computed)
- **Description** (`freight_description`, textarea)

#### Tab 3: Term & Condition

1. **5 Standard Clauses** (pre-filled editable textareas):
   - **Penalty**: Default 15-day delay / 2% penalty up to max 5% of AMC value text.
   - **Indemnity Clause**: Standard Zydus indemnification text.
   - **Termination Clause**: 24-hour notice if service failure continues 30+ days.
   - **Governing Law and Jurisdiction**: Laws of India, courts of Ahmedabad.
   - **Safety Clause**: Mandatory Fire Safety Work Permit compliance. _(Note: saved/shown in form, hardcoded in legacy `order_pdf.php`.)_
2. **Dynamic Custom Terms (`term_condition` table)** (`Add More` / `Remove`):

- **Code** (`code`): Text input with live autocomplete (`ajax.php?type=search_code` querying `SELECT DISTINCT code FROM term_condition WHERE code ILIKE '%val%'` in PostgreSQL).
- **Term & Condition** (`term_condition`): Textarea.
- Both `code` and `term_condition` must be non-empty to be saved. On Edit, removed rows are tracked via `delete_code_id[]`.

#### Tab 4: Upload Document

- Multi-file upload (`upload[]`).
- Allowed extensions (server-side): `pdf, csv, xls, doc, docx, png, jpg, jpeg` (client-side also checks `txt, xml`; max size 5MB/8MB).
- On Edit: displays existing attachments with download link and red `X` delete button (deletes DB record + file on disk immediately via AJAX).

#### View & Approve (`work_order_form_view.php`)

- Displays all header fields, items, freight, custom T&Cs, and attachments in read-only mode.
- If `rights === '1'` and `approved_status === 'Pending'`, displays an **Approve** button -> calls approve endpoint (`approved_status = 'Approved'`, `approved_by_id = currentUser.id`) and redirects to `workorder_list.php`.

---

### 5.3 Work Order Print PDF (`order_pdf.php`) & Excel Export

#### Excel / CSV Export (`ajax.php?id=:id&type=excel`)

- Downloads `Item-Detail.csv` containing columns:
  `Order_No`, `Description`, `quantity` (`qty + ' ' + um`), `Rate`, `Discount` (`discount + ' ' + percent_rupee`), `Discount_Amt`, `Tax`, `Tax_Amt`, `Net_Amt`, `Received_Qty`.

#### Work Order PDF (`order_pdf.php?id=:id&type=view`)

- Site-specific hospital header banner (`ZAH_header.png`, `ZVH_header.png`, `ZCH_header.png`, `ZAN_header.png`, `ZSH_header.png`, `ZHSU_header.png`).
- Title: **Work Order** (`(Subject to Ahmedabad Jurisdiction)`), `Ref.No` (`work_order_no`), `Date` (`dd-MMM-yyyy`).
- Vendor block: `To, M/S. {vendorname}`, address, city, state, `Kind Attn:- {vendorcontact} (M) {vendorphone}`.
- Subject & salutation (`In reference, we are pleased to issue {sub}`).
- Line items table: `SR | Description | Qty (+UM) | Rates | Amount (qty*rate) | Tax% | Tot. Amt.`
- Summary block: `Total` (gross), `Disc` (if > 0), `Tax`, `Net Total`, `Freight Charges + Tax%` (if `net_freight_amt != 0.00`), `Total Net Amount`, `Net Total in words` (Indian currency words: Lakhs/Crores).
- Terms & Conditions: custom `term_condition` rows (Code + text), followed by Penalty, Indemnity, Termination, Governing Law, Safety Clause.
- Billing Address (mapped by `site_id`), `Contact Person`, Signatory (`For, Zydus Sitapur Hospital...` for `site_id=2567859`, else `For, Zydus Hospitals & Healthcare Research Pvt. Ltd.`).
- Footer on every page: `Created By/Contact No.`, `Created Date Time`, `Generated By`, `Generated on`, `"This is a computer generated document. No sign is required"`, `Authorized Signatory`, `Page X / Y`.

---

### 5.4 Work Order Documents (`document.php`)

- Lists all records from `attachment` joined with `work_order_data` and `site`, ordered by `attachment.id DESC`.
- **Filter**: `Site Wise` dropdown (user's `privilege_site` + `All`). Selecting calls AJAX (`document_site_id`) to filter rows where `w.site_id IN (:siteIds)`.
- **Columns**: `Sr.No` | `Site` | `Work Order No.` | `Attachment` (clickable download link).
- **Navigation**: `Work Order List` button -> `workorder_list.php`.

---

### 5.5 GRN List (`grn_list.php`)

**Initial Load:**

- Fetches GRNs from `grn` joined with `work_order_data`, `store`, and `site` where:
  - `w.site_id IN (:user_site_list)`
  - `DATE_TRUNC('month', g.created) = DATE_TRUNC('month', CURRENT_DATE)` _(legacy MySQL: `DATE_FORMAT(g.created, '%Y-%m') = currentMonth`)_
  - Ordered by `g.grn_id DESC`.
- Clears GRN `localStorage` keys (`hasOldDataArr`, `invoice`, `invoice_date`, `rowvalue`).

**Filters & Navigation:**

- **Site Filter (`sitewise`)**: Defaults to `"All"` (`site_list`). Changing triggers AJAX (`site_id_table`) returning all GRNs for selected site(s).
- **Date Range Filter (`date1`, `date2` + `Get` button)**: Defaults to 1st of current month to today (`dd-mm-yyyy`). Fetches GRNs where `g.created BETWEEN sdate AND edate` within `site_list`.
- **Inline Column Search**: Live client-side text filters on `Vendor`, `Store`, `Status`.
- **Top Action**: `GRN Docs` button -> navigates to `grn_doc.php`.

**Table Columns:**
`Sr.No` | `Date (dd/mm/yyyy)` | `Grn No.` | `Work Order No.` | `Vendor` | `Store` | `Grn Amt` | `Status` | `Action`

**Row-Level Action Matrix (`rights === '1'`):**
| `status` | `Action` Column Icons |
| :--- | :--- |
| `Pending` | Print PDF (`grn_pdf`), View/Approve (`grn_view`), Edit (`grn_edit`), Cancel |
| `Approved` | Print PDF (`grn_pdf`), View (`grn_view`) + _(Cancel icon only if `username IN ('12212007', '12308014', '10000365')`)_ |
| `Cancel` | View (`grn_view`) |

**Cancel GRN Behaviour (`grn_ajax.php`):**

- Confirmation dialog: `"Are you sure you want to cancel this GRN?"`.
- Iterates all `grn_item` rows for the `grn_id`, fetches corresponding `item.received_qty`, and decrements:
  `item.received_qty = item.received_qty - grn_item.received_qty`.
- Updates `grn.status = 'Cancel'`, `cancel_by = currentUser.id`, `cancel_date = now`.

---

### 5.6 Create / Edit / View GRN (`grn_form.php`, `grn_edit.php`, `grn_view.php`) & PDF (`grn_pdf.php`)

#### Create GRN (`grn_form.php`)

- Opened from Work Order List (`id` = `work_order_data.id`).
- **Save button** is only rendered if `wo.status != 'Closed' && wo.approved_status == 'Approved' && rights == '1'`.
- **Header Fields**:
  - `Work Order No` (read-only), `GRN No` (previewed on load, finalized on save).
  - `Sub`, `Site`, `Store`, `Vendor`, `Contact Person & Number` (all read-only from WO).
  - `Date` (today `dd/mm/yyyy`).
  - `Invoice No` (`invoice`, required). On change, calls duplicate check (`grn_ajax.php` `type=checkinv`): checks if `grn.invoice_no` + `work_order_data.vendor_code` already exists and displays a non-blocking warning listing the existing WO(s).
  - `Invoice Date` (`invoice_date`, required, `dd/mm/yyyy`).
  - `Total grn Amount` (`grn_amount`, read-only auto-calculated).
- **Tab 1: Item**:
  - Lists every `item` of the Work Order showing: Description, Ordered `Qty + UM`, `Rate`, `Dis. Amount`, `Total Tax`, `Total R Qty` (`item.received_qty` already received across prior GRNs).
  - User inputs **Recv. Qty** (`received[]`, decimal) per item.
  - Validation: `entered_recv_qty + prior_received_qty <= wo_qty`.
  - Auto-calculates **Amt Against GRN** (`amt_agt_grn[]`) using pro-rata formula (see Section 6.3).
- **Tab 2: Freight Charges**:
  - Pre-filled with WO's `freight_charges` values (`freight_charge`, `freight_tax`, `freight_tax_amt`, `freight_amount`, `freight_description`), editable per GRN. Changing updates `grn_amount`.
- **Tab 3: Upload Document**:
  - Multi-file upload (`upload[]`), stored in `uploaded/` and `grn_attachment`.
- **On Save (`grn_submit.php`)**:
  1. Generates `grn_no`.
  2. Inserts `grn` (`status = 'Pending'`).
  3. For each item: inserts `grn_item`, updates `item.received_qty = prior_received_qty + new_received_qty`.
  4. Evaluates every WO item: if ANY item has `received_qty != qty`, updates `work_order_data.status = 'Partially Close'`; if ALL items have `received_qty == qty`, updates `work_order_data.status = 'Closed'`.
  5. Saves uploaded files to `grn_attachment`.

#### Edit GRN (`grn_edit.php`)

- Only for `Pending` GRNs. `Invoice No` and `Invoice Date` are read-only.
- Allows editing `Recv. Qty` per `grn_item` (validates `new_grn_item_qty + (item.received_qty - old_grn_item_qty)` or `new_grn_item_qty + item.received_qty <= wo_qty` — note: in React/Node, compute `other_grns_qty = item.received_qty - old_grn_item_qty` and validate `other_grns_qty + new_qty <= wo_qty`!).
- Allows editing Freight Charges and uploading/deleting GRN attachments.
- On Update: updates `grn` & `grn_item`, adjusts `item.received_qty` by `received_item + (new_received - old_received)`, and updates WO status (`Partially Close` if any `< qty`, else `Closed`).

#### View & Approve GRN (`grn_view.php`)

- Read-only view of GRN header, items, freight, and attachment.
- If `rights == 1 && status == 'Pending'`, renders **Approve** button -> sets `grn.status = 'Approved'`, `approved_by`, `approve_date`.

#### GRN PDF (`grn_pdf.php?id=:grn_id&type=view`)

- Site-specific hospital header banner, title **Goods Receipt Note**.
- Displays `GRN.No` (with WO suffix), `GRN Date`, `From` (Vendor details), `Invoice No` & `Invoice Date`, `Ref.Doc.No` (`work_order_no`) & `Ref Date` (`work_order_date`).
- Table: `SR | Item | Actual Qty | Pending Qty (qty - received_item) | Rec. Qty (+UM) | Grn Amt`.
- Totals: Item subtotal, Freight Charges + Tax%, `Total GRN Amount`, `Net Total in words`, Billing Address, Contact Person, Signatory, Computer-generated footer.

---

### 5.7 GRN Documents (`grn_doc.php`)

- Lists records from `grn_attachment` joined with `grn`, `site`, and `work_order_data`, scoped to `a.site_id IN (:user_site_list)`, ordered by `a.id DESC`.
- **Filter**: `Site Wise` dropdown (user's `privilege_site` + `All`). Changing calls `grn_ajax.php` (`site_wise_doc`).
- **Columns**: `Sr.No` | `Work Order No.` | `GRN No.` | `Attachment` (download link to `uploaded/{file}`).
- **Navigation**: `GRN List` button -> `grn_list.php`.

---

### 5.8 Supporting Header Utilities (HINAI PO Print & Reports)

- **Print PO (HINAI)** (`header.php` + `newajax.php` + `popdf.php`): Datepicker (`datepo`) fetches `DOCNUMBER` list from Oracle HINAI `purchaseorder` (`orgstructcode = '2567859'`) for that date; `Print PO (HINAI)` opens `popdf.php?docno=...`.
- **Get Reports** (`report.php` + `getreport.php`): Report types `All Work Order Reports (awo)`, `Pending Work Order Report (wo)`, `GRN Report (grn)` filtered by Site, Date Range, Vendor, Store, with DataTables Excel & Print export.

---

## 6. Calculations, Numbering & Validation Rules

### 6.1 Financial Year & Document Numbering

- **Financial Year (`FY`)**:
  ```js
  const month = date.getMonth() + 1; // 1..12
  const yy = date.getFullYear() % 100;
  const fy = month > 3 ? `${yy}-${yy + 1}` : `${yy - 1}-${yy}`;
  ```
- **Work Order Number**:
  - `nextSrNo = MAX(sr_no) + 1` (scoped per `site_id`; padded to at least 3 digits: `001`, `012`, `1234`).
  - Format: `ZHHRPL/${site_code}/WO/${fy}/${store_code}/${paddedSrNo}${isCapex ? 'C' : ''}`
- **GRN Number**:
  - `nextGrnSrNo = MAX(grn_id) + 1` (padded to at least 3 digits).
  - Format: `ZHHRPL/${site_code}/GRN/${fy}/${store_code}/${paddedGrnSrNo}`

### 6.2 Work Order Line Item & Total Formulas

For each item row `i`:

```text
gross_amount    = rate * qty
discount_amt    = (count === '%')     ? (gross_amount * discount / 100)
                : (count === 'rupee') ? discount
                : 0
discount_amt    = round(discount_amt, 2)

net_before_tax  = gross_amount - discount_amt
tax_amt         = round(net_before_tax * (tax / 100), 2)   // JS uses 4 decimals on create, DB stores decimal(11,2)
amt_with_tax    = round(net_before_tax + tax_amt, 2)
```

For Freight:

```text
freight_tax_amt = round(freight_charge * (freight_tax / 100), 2)
freight_amount  = round(freight_charge + freight_tax_amt, 2)
```

Grand Total:

```text
work_order_amt  = round(SUM(item.amt_with_tax) + freight_amount, 2)
```

### 6.3 GRN Pro-Rata Line Item & Total Formulas

For each WO item `i` when receiving `rqty` (`received[i]`):

```text
per_discount = (item.discount_amt / item.qty) * rqty
per_tax      = (item.tax_amt / item.qty) * rqty
amt_agt_grn  = round((rqty * item.rate) - per_discount + per_tax, 2)
```

GRN Freight & Grand Total:

```text
freight_tax_amt = round(freight_charge * (freight_tax / 100), 2)
freight_amount  = round(freight_charge + freight_tax_amt, 2)
net_grn_amt     = round(SUM(amt_agt_grn) + freight_amount, 2)
```

### 6.4 Validation Rules Summary

- **Work Order**: `sub`, `site`, `store`, `vendor` required. Every item row requires `description` (non-empty), `qty > 0`, `rate > 0` (numeric), `discount >= 0`; if `discount > 0`, `count` (`%` or `rupee`) is required.
- **GRN**: `invoice` (non-empty), `invoice_date` (non-empty). For each item: `prior_received_qty + new_received_qty <= wo_qty`. On duplicate `invoice_no` for the same `vendor_code`, display warning banner.
- **File Uploads**:
  - Allowed extensions: `pdf`, `doc`, `docx`, `xls`, `xlsx`, `csv`, `png`, `jpg`, `jpeg` (standardize across both WO and GRN).
  - Max file size: `5 MB` (or `8 MB` — standardize cleanly in Node `multer` config).

---

## 7. Recommended Node.js REST API Specification

Base prefix: `/api/v1` (all routes protected by JWT auth middleware resolving `user.id`, `rights`, `allowedSiteIds`).

### Auth & Masters

| Method | Endpoint                       | Purpose                                                                                             |
| :----- | :----------------------------- | :-------------------------------------------------------------------------------------------------- |
| `POST` | `/auth/login`                  | Authenticate against HINAI Oracle + local `login` table; return JWT + user + `privilege_site` list. |
| `GET`  | `/masters/sites`               | Active sites allowed for current user (query `?excludeSiteId=3` for WO create).                     |
| `GET`  | `/masters/stores`              | Active stores from `store`.                                                                         |
| `GET`  | `/masters/vendors`             | Vendor list from Oracle HINAI (`?search=`).                                                         |
| `GET`  | `/masters/vendors/:vendorCode` | Single vendor contact/address details from Oracle HINAI.                                            |
| `GET`  | `/terms/codes`                 | Distinct `code` autocomplete from `term_condition` (`?q=`).                                         |

### Work Orders & WO Documents

| Method   | Endpoint                          | Purpose                                                                                                                                      |
| :------- | :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/work-orders`                    | List WOs scoped to `allowedSiteIds`. Query params: `siteId`, `fromDate`, `toDate`, `search`. Default: last 6 months.                         |
| `GET`    | `/work-orders/next-number`        | Preview next WO number for `siteId`, `storeId`, `capex`.                                                                                     |
| `GET`    | `/work-orders/:id`                | Full WO detail (header + `items` + `freight` + `terms` + `attachments`).                                                                     |
| `POST`   | `/work-orders`                    | Create WO (`multipart/form-data`). Transactional insert across `work_order_data`, `item`, `freight_charges`, `term_condition`, `attachment`. |
| `PUT`    | `/work-orders/:id`                | Update `Pending` WO (including deleted item/T&C IDs and new file uploads).                                                                   |
| `PATCH`  | `/work-orders/:id/vendor-contact` | Update vendor address/city/state/contact/phone (Edit modal action).                                                                          |
| `PATCH`  | `/work-orders/:id/approve`        | Set `approved_status = 'Approved'`, `approved_by_id`, `approved_date`.                                                                       |
| `PATCH`  | `/work-orders/:id/cancel`         | Set `status = 'Cancel'`, `approved_status = 'Cancel'`, `cancel_by_id`, `cancel_date`.                                                        |
| `GET`    | `/work-orders/:id/export-csv`     | Stream CSV item export (`Item-Detail.csv`).                                                                                                  |
| `GET`    | `/work-orders/:id/pdf`            | Stream generated Work Order PDF.                                                                                                             |
| `GET`    | `/work-order-docs`                | List `attachment` rows scoped to `allowedSiteIds` (`?siteId=`).                                                                              |
| `DELETE` | `/work-order-docs/:attachmentId`  | Delete WO attachment record and file from disk.                                                                                              |

### GRNs & GRN Documents

| Method   | Endpoint                  | Purpose                                                                                                                                                                        |
| :------- | :------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/grns`                   | List GRNs scoped to `allowedSiteIds`. Query params: `siteId`, `fromDate`, `toDate`. Default: current month.                                                                    |
| `GET`    | `/grns/next-number`       | Preview next GRN number (`siteId`, `storeId`).                                                                                                                                 |
| `GET`    | `/grns/check-invoice`     | Duplicate check (`?invoiceNo=...&vendorCode=...`) returning matching WO numbers & vendor names.                                                                                |
| `GET`    | `/grns/:grnId`            | Full GRN detail (header + `grn_item` joined with `item` + `grn_attachment`).                                                                                                   |
| `POST`   | `/grns`                   | Create GRN (`multipart/form-data`): inserts `grn`, `grn_item`, `grn_attachment`; updates `item.received_qty`; updates `work_order_data.status` (`Partially Close` / `Closed`). |
| `PUT`    | `/grns/:grnId`            | Update `Pending` GRN: updates `grn`, `grn_item`, adjusts `item.received_qty`, recalculates WO `status`.                                                                        |
| `PATCH`  | `/grns/:grnId/approve`    | Set `grn.status = 'Approved'`, `approved_by`, `approve_date`.                                                                                                                  |
| `PATCH`  | `/grns/:grnId/cancel`     | Set `grn.status = 'Cancel'`, `cancel_by`, `cancel_date`; rolls back `item.received_qty` (and recalculates WO `status`).                                                        |
| `GET`    | `/grns/:grnId/pdf`        | Stream generated GRN PDF.                                                                                                                                                      |
| `GET`    | `/grn-docs`               | List `grn_attachment` rows scoped to `allowedSiteIds` (`?siteId=`).                                                                                                            |
| `DELETE` | `/grn-docs/:attachmentId` | Delete GRN attachment record and file from disk.                                                                                                                               |

---

## 8. Recommended React Frontend Architecture

### Routes

- `/work-orders` -> `WorkOrderListPage` (replaces `workorder_list.php`)
- `/work-orders/new` -> `WorkOrderFormPage` (mode: `create`, replaces `work_order_form.php`)
- `/work-orders/:id/edit` -> `WorkOrderFormPage` (mode: `edit`, replaces `work_order_form_edit.php`)
- `/work-orders/:id` -> `WorkOrderViewPage` (view + Approve button, replaces `work_order_form_view.php`)
- `/work-orders/documents` -> `WorkOrderDocsPage` (replaces `document.php`)
- `/grns` -> `GrnListPage` (replaces `grn_list.php`)
- `/work-orders/:woId/grn/new` -> `GrnFormPage` (mode: `create`, replaces `grn_form.php`)
- `/grns/:grnId/edit` -> `GrnFormPage` (mode: `edit`, replaces `grn_edit.php`)
- `/grns/:grnId` -> `GrnViewPage` (view + Approve button, replaces `grn_view.php`)
- `/grns/documents` -> `GrnDocsPage` (replaces `grn_doc.php`)

### Shared UI Components

- `SiteDateFilterBar`: Reusable filter bar (Site select, From Date, To Date, `Get` button, secondary Docs link).
- `DataTableWithColumnFilters`: Table supporting client-side column search (`Site`, `Vendor`, `Store`, `Status`, `Approve Status`), sorting, pagination.
- `WorkOrderItemsTab`: Dynamic line-item array with live discount & tax calculation.
- `FreightChargesTab`: Shared by both WO Form and GRN Form.
- `TermsAndConditionsTab`: 5 legal clause editors + dynamic Code autocomplete list.
- `VendorAddressOverrideModal`: Modal for `Add` (`other`) checkbox override.
- `AttachmentUploader`: Drag/drop multi-file uploader + existing file list with download/delete.

---

## 9. Legacy Quirks & Bugs to Fix During Migration

|  #  | Area                                     | Legacy PHP Behaviour / Bug                                                                                                                                                   | Recommended Fix in React + Node                                                                                                                         |
| :-: | :--------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
|  1  | **WO Attachment Folder Mismatch**        | `work_order_form_save.php` & `_update.php` upload to `data_uploaded/`, whereas `document.php`, `ajax.php`, & `work_order_form_view.php` link to `uploaded/`.                 | Store all files in one consistent directory (e.g. `uploads/workorders/` & `uploads/grns/`) and serve via `/api/v1/files/...`.                           |
|  2  | **WO Number Preview vs Save**            | `ajax.php` uses `COUNT(sr_no)` (+295 for `site_id=2`), whereas `work_order_form_save.php` uses `MAX(sr_no) + 1`.                                                             | Use a single atomic DB sequence / `MAX(sr_no) + 1` inside a transaction on Save; preview using `MAX(sr_no) + 1`.                                        |
|  3  | **WO Upload Input Name**                 | `work_order_form.php` uses `name="upload[0]"` instead of `upload[]`, limiting multi-file upload behavior.                                                                    | Use standard `FormData` array `files` in React + `multer`.                                                                                              |
|  4  | **`document.php` Site Scoping**          | Initial page query omits `WHERE w.site_id IN ($site_list)`, exposing attachments from all sites until filtered.                                                              | Always enforce `site_id IN (:allowedSiteIds)` on `GET /work-order-docs`.                                                                                |
|  5  | **`grn_pdf.php` Site Join Bug**          | `grn_pdf.php` joins `LEFT JOIN site st ON st.id = w.site_id` instead of `st.site_id = w.site_id`.                                                                            | Join on `site.site_id = work_order_data.site_id`.                                                                                                       |
|  6  | **`grn_edit.php` Hidden `site_id` Bug**  | Line 81 sets `site_id` hidden input to `$_REQUEST['id']` (`grn_id`), corrupting `grn_attachment.site_id` on edit upload.                                                     | Pass actual `work_order_data.site_id` (or derive it server-side from `grn -> work_order_data`).                                                         |
|  7  | **`grn_edit.php` Validation Bug**        | `grn_edit.php` validates `entered_qty + item.received_qty <= wo_qty` instead of subtracting the GRN's own previous `received_qty` first.                                     | Validate `(item.received_qty - old_grn_item_qty) + new_grn_item_qty <= wo_qty`.                                                                         |
|  8  | **GRN Cancel & WO Status**               | Cancelling a GRN rolls back `item.received_qty` but leaves `work_order_data.status` as `Closed`/`Partially Close`.                                                           | Re-evaluate `work_order_data.status` (`Pending` if all 0, `Partially Close` if partial, `Closed` if full) on GRN cancel.                                |
|  9  | **`safetyclause` Persistence**           | `safetyclause` is in the WO UI form, but not saved to `work_order_data` (hardcoded in `order_pdf.php`).                                                                      | Add `safety_clause` column to `work_order_data` or manage as a standard T&C clause.                                                                     |
| 10  | **Date Format & Concurrency**            | `work_order_form_save.php` expects `d/m/Y` for `refdate`; `work_order_form_edit.php` uses `<input type="date">` (`Y-m-d`). Also SQL queries are vulnerable to SQL injection. | Standardize on ISO `YYYY-MM-DD` in JSON APIs (`dd/MM/yyyy` in UI display) and use parameterized PostgreSQL queries (`$1, $2` via `pg` / Prisma / Knex). |
| 11  | **`grn_view.php` Single Attachment Bug** | `grn_view.php` uses `LEFT JOIN grn_attachment` and `mysqli_fetch_assoc()`, displaying only the first attachment.                                                             | Fetch and render all `grn_attachment` rows for `grn_id` as a list.                                                                                      |
| 12  | **`grn_pdf.php` Creator Fields Missing** | `grn_pdf.php` references `$name` & `$mobile_no` for footer `Created By`, but `$sql_view` omits `LEFT JOIN login l ON g.created_by = l.id`.                                   | Join `login` on `g.created_by = l.id` when generating GRN PDFs.                                                                                         |

---

## 10. PDF Templates, Billing Addresses & Currency-in-Words Specification

### 10.1 Site-Specific Billing Address, Signatory & Header Mapping

Used by both **Work Order PDF** (`order_pdf.php`) and **GRN PDF** (`grn_pdf.php`):

| `site_id`  | Header Banner (`image/`)                        | Billing Address (`Billing At:`)                                                                                                                                                    | Signatory (`For, ...`)                                        |
| :--------: | :---------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------ |
|    `2`     | `ZAH_header.png`                                | `M/S. Zydus Hospitals & Healthcare Research Pvt.Ltd. Plot No.232, Zydus Hospitals Road(Hebatpur),Nr.Sola Bridge,S.G.Highway, Thaltej, Ahmedabad - 380054.`                         | `For, Zydus Hospitals & Healthcare Research Pvt. Ltd.`        |
| `3` or `5` | `ZAH_header.png` (`3`) / `ZCH_header.png` (`5`) | `M/S. Zydus Hospitals & Healthcare Research Pvt.Ltd. Plot No.221/222, Zydus Hospitals Road(Hebatpur), Thaltej, Ahmedabad - 380054.`                                                | `For, Zydus Hospitals & Healthcare Research Pvt. Ltd.`        |
|    `4`     | `ZVH_header.png`                                | `M/S. Survey No. 432 & 436, Plot No. 79, TPS No.20, Shreeyukt, Nr.Akshar Chowk, Old Padra Road, Vadodara - 390020.`                                                                | `For, Zydus Hospitals & Healthcare Research Pvt. Ltd.`        |
|    `14`    | `ZAN_header.png`                                | _(Empty string in legacy PHP — confirm/populate Anand site address in Node config)_                                                                                                | `For, Zydus Hospitals & Healthcare Research Pvt. Ltd.`        |
|   `100`    | `ZHSU_header.png`                               | `Plot No.56/2, Survey No.379/2, TP Scheme No.28, Moje Vesu, Taluka Majura, Surat - 395007`                                                                                         | `For, Zydus Hospitals & Healthcare Research Pvt. Ltd.`        |
| `2567859`  | `ZSH_header.png`                                | `Zydus Sitapur Hospital (Unit of Ramanbhai Foundation), Final Plot no. 715/1 (Original Plot No. 715) of Draft Town Planning Scheme No. 3 of Sitapur, Tal: Mandal, Dist. Ahmedabad` | `For, Zydus Sitapur Hospital (Unit of Ramanbhai Foundation).` |

> **Recommendation:** Move `headerImage`, `billingAddress`, and `signatoryName` into columns on the `site` table (or a config table) instead of hardcoding `if/elseif` blocks on `site_id`.

### 10.2 Shared PDF Footer (`pdf_mc_table.php`)

Every page of both WO PDF and GRN PDF prints:

- `Created By/Contact No.`: `{creator.name}/+91{creator.mobile_no}`
- `Created Date Time`: `{created formatted as "MMM d, yyyy h:mm a"}`
- `Generated By`: `{currentUser.name}`
- `Generated on`: `{now formatted as "MMM d, yyyy h:mm a"}`
- Disclaimer: `"This is a computer generated document. No sign is required"` (left) and `"Authorized Signatory"` (right)
- Pagination: `Page {page} / {totalPages}`

### 10.3 Indian Currency in Words (`convertToIndianCurrency`)

- Uses Indian numbering system (`Hundred`, `Thousand`, `Lakh`, `Crore`).
- WO PDF outputs: `Rupees: <Words> [Rupees Paise <PaiseWords>] Only.`
- GRN PDF outputs: `Rupees: <Words> [And Paise <PaiseWords>] Only.`
- **Note on `order_pdf.php` Penalty Clause:** Legacy `order_pdf.php` line 368 prints a hardcoded Penalty string (_"5% if any work gets delayed beyond 15 days and would be limited to maximum 10% of order value"_) instead of the `work_order_data.penalty` column saved from the form. Decide explicitly whether the React/Node PDF should print the DB-stored `penalty` (recommended) or retain the hardcoded clause.

---

## 11. Default Legal Clauses (Verbatim)

Default text pre-populated in the **Term & Condition** tab of `work_order_form.php`:

1. **Penalty (`penalty`):**

   > Zydus Hospital and Service Provider recognize that time is of the essence here and Zydus Hospital will suffer financial loss if the Work is not complete within 15 days of raising of complaint or due date for preventive maintenance, plus any extensions thereof allowed. If the Service Provider fails to perform the Work within the specified time, Zydus Hospital and Service Provider agree that as liquidated damages, shall pay a penalty of 2% if any work gets delayed beyond 15 days (other than compressor overhauling, coil replacement or any major breakdown) and would be limited to maximum 5% of AMC value. This penalty will be in addition to the right of Zydus Hospital to cancel the Purchase Order/ Work Order.

2. **Indemnity Clause (`indemnity`):**

   > The Service Provider hereby irrevocably and unconditionally agrees to indemnify and hold Zydus Hospital and its respective officers, directors, employees and agents, harmless from and against any and all liabilities, losses, damages, expenses or the like which may be suffered by Company, from (a) any misrepresentation or breach of any obligation, representation or warranty made by the Service Provider for this order; or (b) non-fulfilment of or failure to perform any covenant or obligation under this order by the Service Provider.

3. **Termination Clause (`termination`):**

   > Zydus Hospital may terminate this order by providing a notice of 24 (twenty-four) hours if Service Provider fails to provide services and it has continued for a period of 30 (thirty) days or more.

4. **Governing Law and Jurisdiction (`governing`):**

   > This order and all questions of its interpretation shall be construed in accordance with the laws of India. The Parties hereby agree and submit to the exclusive jurisdiction of the courts located in Ahmedabad, India.

5. **Safety Clause (`safetyclause`):**
   > Contractors and Third Party Vendors will be allowed to work in Hospital Premises only if they Adhere to all the conditions mentioned in the mandatory Work Permit issued by the Fire Safety officer for height work, welding work, confined space work, Electrical work, Wooden work and civil work.

---

## 12. Oracle HINAI Integration Queries

If the Node.js backend connects to the HINAI Oracle DB (`oracledb` driver) or consumes a HINAI service, these are the exact queries used by the legacy app:

1. **Login Authentication (`index.php`):**

   ```sql
   SELECT DISTINCT h.username, h.PASSWORD, e.empno,
          pm.prefix || ' ' || e.employee_name AS Employee, ul.site
   FROM hisuser h
   LEFT JOIN employee e ON e.employee_id = h.employee_id
   LEFT JOIN prefix_master pm ON pm.id = e.emp_prefix
   LEFT JOIN hisdepartment hd ON hd.department_id = e.department_id
   LEFT JOIN usersitemap ul ON ul.hisuser = h.id
   WHERE h.isactive = 1 AND h.login = :username
   ```

   _(Password verification compares `md5(inputPassword)` with `PASSWORD`, then checks local MySQL `login` table.)_

2. **Vendor Dropdown List (`work_order_form.php`, `report.php`):**

   ```sql
   SELECT v.vendorcode, v.vendorname,
          cd.address, cm.city_name, st.state_name, cn.description AS COUNTRY, cd.zip,
          cd.phone1, cd.phone2, cd.mobile1,
          CASE WHEN v.isactive = 1 THEN 'Active' ELSE 'Inactive' END AS Status
   FROM vendor v
   LEFT JOIN vendor_contact_map vm ON vm.vendor_vendorid = v.vendorid
   LEFT JOIN contactdetails cd ON cd.id = vm.vendorcontact_id
   LEFT JOIN prefix_master p ON p.id = cd.prefix
   LEFT JOIN citymaster cm ON cm.city_id = cd.citycode
   LEFT JOIN state st ON st.state_id = cd.statecode
   LEFT JOIN country cn ON cn.id = cd.countrycode
   LEFT JOIN hisuser h ON h.id = v.createdby
   WHERE cd.contacttype = 3
   ORDER BY 1, 7
   ```

3. **Single Vendor Detail Lookup (`ajax.php`):**
   Same join as above filtered by `AND v.vendorcode = :vendorCode`, also selecting:
   `p.prefix || ' ' || cd.firstname || '' || cd.lastname AS vendorcontact`.

4. **HINAI PO Document List (`newajax.php`):**
   ```sql
   SELECT p.DOCNUMBER
   FROM purchaseorder p
   WHERE TO_CHAR(p.createddatetime, 'DD-MM-YYYY') = :dateStr
     AND p.orgstructcode = '2567859'
   ```

---

## 13. Reports Module Specification (`report.php` & `getreport.php`)

Although separate from the 5 URLs, the `Get Reports` button in the shared header links to `report.php`, which queries the same Work Order and GRN tables:

- **Filters**: `Report For` (`awo` | `wo` | `grn`, required), `Site` (required), `From Date` & `To Date` (default today), `Vendor` (optional), `Store` (optional).
- **Report Types**:
  1. **`awo` (All Work Order Reports)**: Joins `item` -> `work_order_data` -> `store` -> `login`, filtered by `DATE(w.work_order_date) BETWEEN :sdate AND :edate` (+ site/vendor/store). Computes `pending = qty - received_qty` and display `approved_status`.
  2. **`wo` (Pending Work Order Report)**: Same join where `i.qty != i.received_qty AND w.status NOT IN ('closed', 'cancel')` and date filter.
  3. **`grn` (GRN Report)**: Joins `grn_item` -> `grn` -> `item` -> `work_order_data` -> `store` -> `login` where `gi.grn_amt != 0` and `DATE(g.created) BETWEEN :sdate AND :edate`. Displays `net_freight_amt` once per `grn_id` (first item row of each GRN).
- **Exports**: Client-side DataTables Excel & Print export (`Work Order Data`).

---

## 14. API Request / Response Payload Examples

### 14.1 `POST /api/v1/work-orders` (`multipart/form-data`)

Form field `payload` (JSON string) + `files` (multiple binary files):

```json
{
  "sub": "Annual Maintenance Contract for HVAC",
  "capex": false,
  "reference": "QTN-2026-041",
  "refDate": "2026-12-02",
  "siteId": 2,
  "storeId": 4,
  "vendorCode": "V10234",
  "vendorName": "ABC Engineering Pvt Ltd",
  "vendorAddress": "Plot 12, GIDC",
  "vendorContact": "Mr. Ramesh Patel",
  "vendorPhone": "9876543210",
  "city": "Ahmedabad",
  "state": "Gujarat",
  "contactPerson": "Mr. Suresh (M) 9898012345",
  "items": [
    {
      "description": "Quarterly Chiller Maintenance",
      "qty": 4,
      "um": "Visits",
      "rate": 15000,
      "discount": 10,
      "discountType": "%",
      "tax": 18
    }
  ],
  "freight": {
    "freightAmt": 1000,
    "freightTax": 18,
    "freightDescription": "Site visit conveyance"
  },
  "clauses": {
    "penalty": "...",
    "indemnity": "...",
    "termination": "...",
    "governing": "...",
    "safetyClause": "..."
  },
  "customTerms": [
    { "code": "PAY", "termCondition": "100% within 30 days of invoice" }
  ]
}
```

> **Best Practice:** Recompute `discount_amt`, `tax_amt`, `net_amt`, `freight_tax_amt`, `net_freight_amt`, and `work_order_amt` on the Node.js server rather than trusting client-submitted totals.

### 14.2 `POST /api/v1/grns` (`multipart/form-data`)

```json
{
  "workOrderId": 11695,
  "invoiceNo": "INV-2026-889",
  "invoiceDate": "2026-12-02",
  "items": [{ "itemId": 32288, "receivedQty": 2 }],
  "freight": {
    "freightAmt": 500,
    "freightTax": 18,
    "freightDescription": "Partial freight"
  }
}
```

### 14.3 Standard Error Responses

- `400 Bad Request`: `{ "message": "Validation failed", "errors": [{ "field": "items[0].receivedQty", "message": "Received qty cannot exceed WO qty" }] }`
- `403 Forbidden`: `{ "message": "User does not have access to this site or action" }`
- `409 Conflict`: `{ "message": "Only Pending work orders can be edited" }`

---

## 15. Non-Functional Requirements & Acceptance Criteria

1. **Transactional Integrity & Concurrency (PostgreSQL)**:
   - Wrap WO creation (`work_order_data` + `item` + `freight_charges` + `term_condition` + `attachment`), GRN creation, GRN edit, and GRN cancel in PostgreSQL transactions (`BEGIN` / `COMMIT` / `ROLLBACK`).
   - **Numbering Lock**: PostgreSQL does not allow `FOR UPDATE` on aggregate queries like `MAX(sr_no)`. Lock the parent `site` row first (`SELECT site_code FROM site WHERE site_id = $1 FOR UPDATE`) before running `SELECT COALESCE(MAX(sr_no), 0) + 1 FROM work_order_data WHERE site_id = $1` (or use `pg_advisory_xact_lock`). Similarly, lock the parent `work_order_data` row (`FOR UPDATE`) before generating `grn_no`.
   - **Quantity Lock**: Lock WO items (`SELECT id, qty, received_qty FROM item WHERE work_order_data_id = $1 FOR UPDATE`) during GRN create/edit/cancel so concurrent GRN submissions cannot over-receive an item.
2. **Server-Side Calculation Authority**:
   - React displays live previews for immediate UX feedback; Node.js recalculates and persists all monetary totals from `qty`, `rate`, `discount`, `tax`, and `freight`.
3. **Timezone Consistency**:
   - Store timestamps in PostgreSQL `TIMESTAMPTZ` and format/evaluate all business dates (`work_order_date`, `created`, `approve_date`, `cancel_date`, financial year `Apr–Mar` cutoff) in `Asia/Kolkata` (`IST`, UTC+05:30).
4. **Security**:
   - Use parameterized PostgreSQL queries (`$1, $2, ...` with `pg` / Prisma / Knex) across all endpoints.
   - Validate MIME types + extensions via `multer`, enforce max file size (e.g., 8 MB), and sanitize filenames (UUID or timestamp prefix) to prevent path traversal.
   - Enforce `privilege_site` checks on **every** GET/PUT/PATCH/DELETE endpoint, not only list views.
5. **Audit Trail**:
   - Populate `created_by_id`, `updated_by_id`, `approved_by_id`, `approved_date`, `cancel_by_id`, `cancel_date` on `work_order_data`, and `created_by`, `updated_by`, `approved_by`, `approve_date`, `cancel_by`, `cancel_date` on `grn`.

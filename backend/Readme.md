# University Identity Management System — Backend API

## Table of Contents
- [Overview](#overview)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Setup & Installation](#setup--installation)
- [Architecture](#architecture)
- [Data Models](#data-models)
  - [Common Fields](#common-fields)
  - [Student Fields](#student-fields)
  - [Faculty Fields](#faculty-fields)
  - [Staff Fields](#staff-fields)
  - [External Fields](#external-fields)
- [Identity ID Format](#identity-id-format)
- [Identity Lifecycle](#identity-lifecycle)
- [Validation Rules](#validation-rules)
- [API Endpoints](#api-endpoints)
  - [Create Identity](#1-create-identity)
  - [Get Identity by ID](#2-get-identity-by-id)
  - [Search Identities](#3-search-identities)
  - [Update Identity](#4-update-identity)
  - [Change Status](#5-change-status)
  - [Delete Identity](#6-delete-identity)
  - [Get Field History](#7-get-field-history)
  - [Get Status History](#8-get-status-history)
- [Error Responses](#error-responses)

---

## Overview

A RESTful backend API for managing identities at a university. Handles the full lifecycle of student, faculty, staff, and external identities — creation, updates, status transitions, deletion, and audit history.

No authentication. No authorization. Pure identity management.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js |
| Language | TypeScript |
| Framework | Express |
| Database | PostgreSQL |
| DB Driver | `pg` (no ORM) |

---

## Project Structure

```
src/
├── db/
│   ├── pool.ts                 # PostgreSQL connection pool + date type parsers
│   └── idGenerator.ts          # Calls next_identity_id() DB function
├── types/
│   └── identity.types.ts       # All TypeScript interfaces and enums
├── validators/
│   └── identity.validator.ts   # Input validation (pure functions, no DB)
├── repositories/
│   └── identity.repository.ts  # All raw SQL queries
├── services/
│   └── identity.service.ts     # Business logic, transactions, orchestration
├── controllers/
│   └── identity.controller.ts  # HTTP request/response handling
├── routes/
│   └── identity.routes.ts      # URL to controller mapping
├── middleware/
│   └── error.middleware.ts     # Global error handler
├── app.ts                      # Express app setup
└── server.ts                   # Entry point
```

---

## Setup & Installation

### Prerequisites
- Node.js v18+
- PostgreSQL 14+

### Steps

```bash
# my_postgres container
docker compose up -d 

# Configure environment
touch .env
```

Edit `.env` with your values:
```env
PORT=3000
DB_HOST=localhost
DB_PORT=5432
DB_NAME=ims_db
DB_USER=postgres
DB_PASSWORD=your_password
```

```bash
# 5. Start the development server
npm run dev
```

Server starts at `http://localhost:3000`

**Health check:**
```
GET /health
Response: { "status": "ok", "timestamp": "2026-02-28T17:00:00.000Z" }
```

---

## Architecture

```
HTTP Request
    |
    v
 Router  -->  Controller  -->  Service  -->  Repository  -->  PostgreSQL
               HTTP only       Business       Raw SQL only
               (req/res)        logic
                             Transactions
```

Each layer has a single responsibility and never skips a layer.

---

## Data Models

### Common Fields
Returned on **every** identity regardless of type.

| Field | Type | Description |
|---|---|---|
| `identity_id` | `string` | Unique generated ID — e.g. `STU202400001` |
| `identity_type` | `string` | `student` / `faculty` / `staff` / `external` |
| `sub_category` | `string` | Sub-type within the main type (see tables below) |
| `status` | `string` | `pending` / `active` / `suspended` / `inactive` / `archived` |
| `first_name` | `string` | Min 2 characters |
| `last_name` | `string` | Min 2 characters |
| `date_of_birth` | `string` | Format `YYYY-MM-DD` |
| `place_of_birth` | `string` | |
| `nationality` | `string` | |
| `gender` | `string` | `male` / `female` |
| `personal_email` | `string` | Must be unique across all identities |
| `phone_number` | `string` | 10 digits, must start with `0` — e.g. `0555123456` |
| `created_at` | `string` | ISO timestamp |
| `updated_at` | `string` | ISO timestamp, auto-updated on every change |

---

### Student Fields
Returned when `identity_type = "student"`.

**Sub-categories:** `undergraduate` · `continuing_education` · `phd` · `international_exchange`

| Field | Type | Nullable | Description |
|---|---|---|---|
| `national_id_number` | `string` | yes | National ID card number |
| `hs_diploma_type` | `string` | yes | e.g. `Sciences`, `Maths`, `Lettres` |
| `hs_diploma_year` | `number` | yes | Year of high school graduation |
| `hs_diploma_honors` | `string` | yes | `NONE` / `FAIRLY_GOOD` / `GOOD` / `VERY_GOOD` / `EXCELLENT` |
| `program` | `string` | no | Chosen major/program — e.g. `Computer Science` |
| `entry_year` | `number` | no | Academic entry year — e.g. `2024` |
| `academic_status` | `string` | no | `active` / `suspended` / `graduated` / `expelled` |
| `faculty_name` | `string` | no | Faculty name — e.g. `Science and Technology` |
| `department` | `string` | no | Department name |
| `group_name` | `string` | yes | TD/TP group — e.g. `G1` |
| `scholarship` | `boolean` | no | Default: `false` |
| `supervisor_id` | `string` | yes | Required for `phd`. References a faculty `identity_id` |
| `phd_start_date` | `string` | yes | Format `YYYY-MM-DD`. PhD students only |
| `phd_expected_end` | `string` | yes | Format `YYYY-MM-DD`. PhD students only |

---

### Faculty Fields
Returned when `identity_type = "faculty"`.

**Sub-categories:** `tenured` · `adjunct_part_time` · `visiting_researcher`

| Field | Type | Nullable | Description |
|---|---|---|---|
| `rank` | `string` | no | `professor` / `associate_professor` / `assistant_professor` / `lecturer` / `researcher` |
| `employment_category` | `string` | no | Mut be same values as sub-category |
| `appointment_start_date` | `string` | no | Format `YYYY-MM-DD` |
| `primary_department` | `string` | no | Main department |
| `secondary_departments` | `string[]` | yes | Array of additional departments |
| `office_building` | `string` | yes | Building name |
| `office_floor` | `number` | yes | Floor number |
| `office_room` | `string` | yes | Room number |
| `phd_institution` | `string` | yes | Institution where PhD was obtained |
| `research_areas` | `string[]` | yes | e.g. `["AI", "Cybersecurity"]` |
| `habilitation` | `boolean` | yes | Authorized to supervise research. Default: `false` |
| `contract_type` | `string` | no | `permanent` / `fixed_term` / `hourly` / `visiting` |
| `contract_start_date` | `string` | no | Format `YYYY-MM-DD` |
| `contract_end_date` | `string` | yes | Format `YYYY-MM-DD`. `null` = open-ended |
| `teaching_hours_per_year` | `number` | yes | e.g. `180.00` |

---

### Staff Fields
Returned when `identity_type = "staff"`.

**Sub-categories:** `administrative` · `technical` · `temporary`

| Field | Type | Nullable | Description |
|---|---|---|---|
| `assigned_department` | `string` | no | Department or service |
| `job_title` | `string` | no | |
| `grade` | `string` | yes | Civil service grade |
| `entry_date` | `string` | no | Format `YYYY-MM-DD` |

---

### External Fields
Returned when `identity_type = "external"`.

**Sub-categories:** `contractor_vendor` · `alumni`

| Field | Type | Nullable | Description |
|---|---|---|---|
| `company_name` | `string` | yes | Contractor's company |
| `access_purpose` | `string` | yes | Reason for access |
| `access_start_date` | `string` | yes | Format `YYYY-MM-DD` |
| `access_end_date` | `string` | yes | Format `YYYY-MM-DD` |
| `graduation_year` | `number` | yes | Alumni only |
| `graduated_program` | `string` | yes | Alumni only |
| `alumni_network_opt_in` | `boolean` | yes | Alumni only. Default: `false` |

---

## Identity ID Format

```
[PREFIX][YEAR][SEQUENCE]

Examples:
  STU202400001   <- student #1 enrolled in 2024
  PHD202400042   <- PhD student #42 in 2024
  FAC202400005   <- faculty member #5 in 2024
```

| Identity Type | Sub-category | Prefix | Capacity |
|---|---|---|---|
| Student | non-PhD | `STU` | 15 000 |
| Student | `phd` | `PHD` | 1 000 |
| Faculty | all | `FAC` | 1 200 |
| Staff | `administrative`, `technical` | `STF` | 800 |
| Staff | `temporary` | `TMP` | 500 |
| External | `contractor_vendor` | `EXT` | 99 999 |
| External | `alumni` | `ALM` | 99 999 |

**Rules:**
- IDs are generated automatically — never provided by the client
- IDs never change, even if the person changes status
- If a person takes on a second role (e.g. a student becomes faculty), a new account with a new ID is created and the old one is kept

---

## Identity Lifecycle

```
  [ pending ]  <-- initial state on creation
       |
       | verified
       v
  [ active ]  <------>  [ suspended ]
       |                 (admin decision / resolved)
       | end of affiliation
       v
  [ inactive ]
       |
       | after 5 years
       v
  [ archived ]
```

| From | To | Trigger |
|---|---|---|
| `pending` | `active` | Documents verified |
| `active` | `suspended` | Administrative decision |
| `suspended` | `active` | Issue resolved |
| `active` | `inactive` | End of affiliation (graduated, resigned...) |
| `inactive` | `archived` | After 5-year legal retention period |

Any other transition is rejected by both the API validator and the database trigger.

---

## Validation Rules

| Rule | Details |
|---|---|
| `first_name`, `last_name` | Minimum 2 characters after trimming |
| `personal_email` | Must match email format and be unique across all identities |
| `phone_number` | Exactly 10 digits, must start with `0` — e.g. `0555123456` |
| `date_of_birth` | Cannot be today or in the future |
| Minimum age | Students must be at least 16 years old |
| Mandatory fields | All non-nullable fields must be present on creation |
| Duplicate detection | Creation is blocked if an identity with the same `first_name + last_name + date_of_birth` already exists |

---

## API Endpoints

Base URL: `http://localhost:3000/api`

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/identities` | Create a new identity |
| `GET` | `/api/identities` | Search / list identities |
| `GET` | `/api/identities/:id` | Get full profile |
| `PATCH` | `/api/identities/:id` | Update core or detail fields |
| `PATCH` | `/api/identities/:id/status` | Change lifecycle status |
| `DELETE` | `/api/identities/:id` | Permanently delete identity |
| `GET` | `/api/identities/:id/history` | Field-change audit log |
| `GET` | `/api/identities/:id/status-history` | Status transition log |

---

### 1. Create Identity

```
POST /api/identities
Content-Type: application/json
```

#### Request Body

All requests share the same top-level common fields. The `detail` object changes depending on `identity_type`.

**Example — Student (undergraduate):**
```json
{
  "identity_type":  "student",
  "sub_category":   "undergraduate",
  "first_name":     "Yasmine",
  "last_name":      "Bensalem",
  "date_of_birth":  "2002-03-15",
  "place_of_birth": "Batna",
  "nationality":    "Algerian",
  "gender":         "female",
  "personal_email": "yasmine.bensalem@gmail.com",
  "phone_number":   "0555123456",
  "detail": {
    "program":           "Computer Science",
    "entry_year":        2024,
    "faculty_name":      "Science and Technology",
    "department":        "Computer Science",
    "group_name":        "G1",
    "scholarship":       false,
    "hs_diploma_type":   "Sciences",
    "hs_diploma_year":   2022,
    "hs_diploma_honors": "VERY_GOOD"
  }
}
```

**Example — PhD Student:**
```json
{
  "identity_type":  "student",
  "sub_category":   "phd",
  "first_name":     "Karim",
  "last_name":      "Ziani",
  "date_of_birth":  "1998-07-20",
  "place_of_birth": "Algiers",
  "nationality":    "Algerian",
  "gender":         "male",
  "personal_email": "karim.ziani@gmail.com",
  "phone_number":   "0661234567",
  "detail": {
    "program":          "Computer Science",
    "entry_year":       2023,
    "faculty_name":     "Science and Technology",
    "department":       "Computer Science",
    "supervisor_id":    "FAC202400003",
    "phd_start_date":   "2023-09-01",
    "phd_expected_end": "2027-09-01",
    "scholarship":      true
  }
}
```

**Example — Faculty:**
```json
{
  "identity_type":  "faculty",
  "sub_category":   "tenured",
  "first_name":     "Mohamed",
  "last_name":      "Benali",
  "date_of_birth":  "1975-04-10",
  "place_of_birth": "Constantine",
  "nationality":    "Algerian",
  "gender":         "male",
  "personal_email": "m.benali@univ-batna2.dz",
  "phone_number":   "0771234567",
  "detail": {
    "rank":                     "associate_professor",
    "employment_category":      "tenured",
    "appointment_start_date":   "2010-09-01",
    "primary_department":       "Computer Science",
    "secondary_departments":    ["Mathematics"],
    "office_building":          "Block B",
    "office_floor":             2,
    "office_room":              "214",
    "phd_institution":          "University of Batna",
    "research_areas":           ["AI", "Machine Learning"],
    "habilitation":             true,
    "contract_type":            "permanent",
    "contract_start_date":      "2010-09-01",
    "teaching_hours_per_year":  180
  }
}
```

**Example — Staff:**
```json
{
  "identity_type":  "staff",
  "sub_category":   "administrative",
  "first_name":     "Fatima",
  "last_name":      "Hadjadj",
  "date_of_birth":  "1985-11-05",
  "place_of_birth": "Batna",
  "nationality":    "Algerian",
  "gender":         "female",
  "personal_email": "f.hadjadj@univ-batna2.dz",
  "phone_number":   "0551234567",
  "detail": {
    "assigned_department": "Registrar's Office",
    "job_title":           "Administrative Officer",
    "grade":               "Grade 10",
    "entry_date":          "2012-03-01"
  }
}
```

**Example — External (Contractor):**
```json
{
  "identity_type":  "external",
  "sub_category":   "contractor_vendor",
  "first_name":     "Amir",
  "last_name":      "Saadi",
  "date_of_birth":  "1990-06-15",
  "place_of_birth": "Setif",
  "nationality":    "Algerian",
  "gender":         "male",
  "personal_email": "amir.saadi@techcorp.dz",
  "phone_number":   "0691234567",
  "detail": {
    "company_name":      "TechCorp DZ",
    "access_purpose":    "Network infrastructure maintenance",
    "access_start_date": "2024-01-15",
    "access_end_date":   "2024-07-15"
  }
}
```

**Example — External (Alumni):**
```json
{
  "identity_type":  "external",
  "sub_category":   "alumni",
  "first_name":     "Sara",
  "last_name":      "Mansouri",
  "date_of_birth":  "1992-09-25",
  "place_of_birth": "Batna",
  "nationality":    "Algerian",
  "gender":         "female",
  "personal_email": "sara.mansouri@gmail.com",
  "phone_number":   "0781234567",
  "detail": {
    "graduation_year":       2015,
    "graduated_program":     "Computer Science",
    "alumni_network_opt_in": true
  }
}
```

#### Success Response `201`
```json
{
  "success": true,
  "message": "Identity created successfully. ID: STU202400001",
  "data": {
    "identity_id":       "STU202400001",
    "identity_type":     "student",
    "sub_category":      "undergraduate",
    "status":            "pending",
    "first_name":        "Yasmine",
    "last_name":         "Bensalem",
    "date_of_birth":     "2002-03-15",
    "place_of_birth":    "Batna",
    "nationality":       "Algerian",
    "gender":            "female",
    "personal_email":    "yasmine.bensalem@gmail.com",
    "phone_number":      "0555123456",
    "created_at":        "2026-02-28T17:00:43.612+01:00",
    "updated_at":        "2026-02-28T17:00:43.612+01:00",
    "program":           "Computer Science",
    "entry_year":        2024,
    "academic_status":   "active",
    "faculty_name":      "Science and Technology",
    "department":        "Computer Science",
    "group_name":        "G1",
    "scholarship":       false,
    "hs_diploma_type":   "Sciences",
    "hs_diploma_year":   2022,
    "hs_diploma_honors": "VERY_GOOD"
  }
}
```

#### Error Response `400` — Validation failed
```json
{
  "success": false,
  "errors": [
    "first_name must be at least 2 characters",
    "personal_email is not a valid email address"
  ]
}
```

#### Error Response `400` — Duplicate detected
```json
{
  "success": false,
  "errors": [
    "Possible duplicate: an identity with the same name and date of birth already exists (STU202400001)"
  ]
}
```

---

### 2. Get Identity by ID

```
GET /api/identities/:id
```

Returns core fields + only the detail fields for that identity's type. No cross-type null fields are included.

#### Success Response `200`
```json
{
  "success": true,
  "data": {
    "identity_id":             "FAC202400003",
    "identity_type":           "faculty",
    "sub_category":            "tenured",
    "status":                  "active",
    "first_name":              "Mohamed",
    "last_name":               "Benali",
    "date_of_birth":           "1975-04-10",
    "place_of_birth":          "Constantine",
    "nationality":             "Algerian",
    "gender":                  "male",
    "personal_email":          "m.benali@univ-batna2.dz",
    "phone_number":            "0771234567",
    "created_at":              "2026-02-28T17:00:43.612+01:00",
    "updated_at":              "2026-02-28T17:00:43.612+01:00",
    "rank":                    "associate_professor",
    "employment_category":     "tenured",
    "appointment_start_date":  "2010-09-01",
    "primary_department":      "Computer Science",
    "secondary_departments":   ["Mathematics"],
    "office_building":         "Block B",
    "office_floor":            2,
    "office_room":             "214",
    "habilitation":            true,
    "contract_type":           "permanent",
    "contract_start_date":     "2010-09-01",
    "contract_end_date":       null,
    "teaching_hours_per_year": 180
  }
}
```

#### Error Response `404`
```json
{
  "success": false,
  "message": "Identity not found"
}
```

---

### 3. Search Identities

```
GET /api/identities
```

#### Query Parameters

| Parameter | Type | Description |
|---|---|---|
| `name` | `string` | Partial, case-insensitive match on `first_name` OR `last_name` |
| `email` | `string` | Partial match on `personal_email` |
| `type` | `string` | Exact: `student` / `faculty` / `staff` / `external` |
| `sub_category` | `string` | Exact sub-category value |
| `status` | `string` | Exact: `pending` / `active` / `suspended` / `inactive` / `archived` |
| `department` | `string` | Partial match on department |
| `year` | `number` | Entry year (students) or appointment year (faculty) |
| `page` | `number` | Page number. Default: `1` |
| `limit` | `number` | Results per page. Default: `20`. Max: `100` |

#### Example Requests
```
GET /api/identities?type=student&status=active
GET /api/identities?name=benali&type=faculty
GET /api/identities?status=pending&page=2&limit=10
GET /api/identities?type=student&sub_category=phd
```

#### Success Response `200`
```json
{
  "success": true,
  "data": [
    {
      "identity_id":    "STU202400001",
      "identity_type":  "student",
      "sub_category":   "undergraduate",
      "status":         "active",
      "first_name":     "Yasmine",
      "last_name":      "Bensalem",
      "personal_email": "yasmine.bensalem@gmail.com",
      "created_at":     "2026-02-28T17:00:43.612+01:00",
      "updated_at":     "2026-02-28T17:00:43.612+01:00"
    }
  ],
  "meta": {
    "total": 1,
    "page":  1,
    "limit": 20,
    "pages": 1
  }
}
```

---

### 4. Update Identity

```
PATCH /api/identities/:id
Content-Type: application/json
```

All fields are optional. Send only what you want to change. Omitted fields stay untouched. Every changed field is automatically recorded in the audit history.

#### Updatable Core Fields

| Field | Validation |
|---|---|
| `first_name` | Min 2 characters |
| `last_name` | Min 2 characters |
| `place_of_birth` | — |
| `nationality` | — |
| `gender` | `male` / `female` |
| `personal_email` | Valid format, unique |
| `phone_number` | 10 digits starting with `0` |
| `date_of_birth`| YYYY-MM-DD |

> `identity_type`, `sub_category`, and `identity_id` cannot be changed.

**Update core fields only:**
```json
{
  "phone_number": "0661111111"
}
```

**Update detail fields only:**
```json
{
  "detail": {
    "rank": "professor"
  }
}
```

**Update both at once:**
```json
{
  "personal_email": "new.email@gmail.com",
  "detail": {
    "primary_department":      "Mathematics",
    "teaching_hours_per_year": 200
  }
}
```

#### Success Response `200`
```json
{
  "success": true,
  "message": "Identity updated successfully",
  "data": {
    "identity_id":             "FAC202400003",
    "identity_type":           "faculty",
    "rank":                    "professor",
    "primary_department":      "Mathematics",
    "teaching_hours_per_year": 200,
    "updated_at":              "2026-02-28T20:00:00.000+01:00"
  }
}
```

#### Error Response `400`
```json
{
  "success": false,
  "errors": ["phone_number must be 10 digits starting with 0"]
}
```

#### Error Response `404`
```json
{
  "success": false,
  "errors": ["Identity not found"]
}
```

---

### 5. Change Status

```
PATCH /api/identities/:id/status
Content-Type: application/json
```

#### Request Body

| Field | Type | Required | Description |
|---|---|---|---|
| `new_status` | `string` | yes | Target lifecycle status |
| `reason` | `string` | no | Human-readable reason for the change |
| `changed_by` | `string` | no | Username of the person making the change |

```json
{
  "new_status":  "active",
  "reason":      "Documents verified by registrar",
  "changed_by":  "admin_staff_01"
}
```

#### Allowed Transitions

| Current Status | Allowed `new_status` |
|---|---|
| `pending` | `active` |
| `active` | `suspended`, `inactive` |
| `suspended` | `active` |
| `inactive` | `archived` |
| `archived` | none — terminal state |

#### Success Response `200`
```json
{
  "success": true,
  "message": "Status updated successfully",
  "data": {
    "identity_id": "STU202400001",
    "status":      "active",
    "updated_at":  "2026-02-28T18:00:00.000+01:00"
  }
}
```

#### Error Response `400` — Invalid transition
```json
{
  "success": false,
  "errors": ["Status transition from \"archived\" to \"active\" is not allowed"]
}
```

#### Error Response `404`
```json
{
  "success": false,
  "errors": ["Identity not found"]
}
```

---

### 6. Delete Identity

```
DELETE /api/identities/:id
```

Permanently deletes the identity and all associated records (detail fields, audit history, status transitions) via database CASCADE.

> This is a **hard delete**. For soft deactivation use [Change Status](#5-change-status) to set `inactive` or `archived` instead.

#### Success Response `200`
```json
{
  "success": true,
  "message": "Identity STU202400001 deleted successfully"
}
```

#### Error Response `404`
```json
{
  "success": false,
  "errors": ["Identity not found"]
}
```

---

### 7. Get Field History

```
GET /api/identities/:id/history
```

Returns a log of every field change — both core and detail fields — ordered newest first. A row is recorded only when the value actually changes (sending the same value twice does not create a duplicate history entry).

#### Success Response `200`
```json
{
  "success": true,
  "data": [
    {
      "history_id":  3,
      "identity_id": "FAC202400003",
      "field_name":  "rank",
      "old_value":   "lecturer",
      "new_value":   "professor",
      "changed_at":  "2026-02-28T20:00:00.000+01:00",
      "changed_by":  null
    },
    {
      "history_id":  2,
      "identity_id": "FAC202400003",
      "field_name":  "phone_number",
      "old_value":   "0771234567",
      "new_value":   "0661111111",
      "changed_at":  "2026-02-28T19:00:00.000+01:00",
      "changed_by":  null
    }
  ]
}
```

#### Error Response `404`
```json
{
  "success": false,
  "message": "Identity not found"
}
```

---

### 8. Get Status History

```
GET /api/identities/:id/status-history
```

Returns a dedicated log of every lifecycle status change, ordered newest first.

#### Success Response `200`
```json
{
  "success": true,
  "data": [
    {
      "transition_id": 2,
      "identity_id":   "STU202400001",
      "old_status":    "pending",
      "new_status":    "active",
      "reason":        "Documents verified by registrar",
      "changed_at":    "2026-02-28T18:00:00.000+01:00",
      "changed_by":    "admin_staff_01"
    }
  ]
}
```

#### Error Response `404`
```json
{
  "success": false,
  "message": "Identity not found"
}
```

---

## Error Responses

All error responses follow the same shape:

```json
{
  "success": false,
  "errors": ["Descriptive error message"]
}
```

or for single-message errors:
```json
{
  "success": false,
  "message": "Route not found"
}
```

| HTTP Code | Meaning |
|---|---|
| `200` | Success |
| `201` | Created successfully |
| `400` | Validation error or invalid request body |
| `404` | Identity not found |
| `500` | Internal server error (check server logs) |
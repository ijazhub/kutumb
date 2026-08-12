# Kutumb Backend

Node + Express API. Takes a prescription upload, puts the file in S3, pushes a
job to SQS, and saves the extracted JSON to Postgres when the OCR service
reports back.

Runs on **port 5000**. The frontend is a separate project on port 3000 and
talks to this over HTTP.

---

## Flow

```
POST /api/prescriptions/upload
        │
        ├─ 1. file  ──────────────────►  S3
        ├─ 2. row   ──────────────────►  Postgres  (status: processing)
        └─ 3. job   ──────────────────►  SQS  prescription-jobs
                                              │
                                     Python OCR service
                                              │
                              SQS  prescription-results
                                              │
                                     npm run worker
                                              │
                                          Postgres
                     (medicines, tests, diet_items, doctor_notes, diagnoses)
                              prescription status → completed
```

The database row is written before the queue send, so a queue failure leaves a
recoverable record rather than an orphaned S3 object.

---

## Setup

```bash
npm install
cp .env.example .env     # fill in DATABASE_URL, S3_BUCKET, the two queue URLs
npm run migrate
npm run seed             # optional — creates the Rao family from the design
```

Two processes:

```bash
npm run dev              # API on port 5000
npm run worker           # SQS results consumer (separate terminal)
```

The worker is a background process with no HTTP port. It long-polls
`prescription-results` and writes to the database.

---

## Environment

| Variable | Purpose |
|---|---|
| `PORT` | Defaults to 5000 |
| `CORS_ORIGINS` | Comma-separated. Defaults to `http://localhost:3000` |
| `DATABASE_URL` | Postgres connection string |
| `DATABASE_PASSWORD` | Optional. Overrides only the password part of `DATABASE_URL` |
| `S3_BUCKET` | `terraform output s3_bucket_name` |
| `JOBS_QUEUE_URL` | `terraform output jobs_queue_url` |
| `RESULTS_QUEUE_URL` | `terraform output results_queue_url` |
| `AWS_REGION` | Defaults to `ap-south-1` |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | Leave unset on ECS/EC2 — the SDK uses the instance role |

---

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| GET | `/api/members` | Family tree and member picker |
| POST | `/api/members` | Add a family member |
| GET | `/api/members/:id/profile` | Profile slide-out panel |
| GET | `/api/members/:id/dashboard` | Stat cards, tab cards, timeline |
| POST | `/api/prescriptions/upload` | multipart: `prescription` (file) + `memberId` |
| GET | `/api/prescriptions/:id` | Poll status and extracted JSON |
| POST | `/api/prescriptions/:id/result` | Same as the worker, over HTTP |

`POST /api/prescriptions/:id/result` exists so the Python service can push
results directly instead of going through SQS. Both paths run the same
idempotent handler — **pick one**, don't use both.

Upload example:

```bash
curl -X POST http://localhost:5000/api/prescriptions/upload \
  -F "prescription=@/path/to/rx.jpg" \
  -F "memberId=<uuid>"
```

Returns immediately:

```json
{ "prescriptionId": "uuid", "status": "processing", "s3Key": "prescriptions/..." }
```

---

## SQS message contract

This is what the Python OCR service implements.

**Consumes `prescription-jobs`:**

```json
{
  "prescriptionId": "uuid",
  "memberId": "uuid",
  "s3Bucket": "kutumb-dev-prescriptions",
  "s3Key": "prescriptions/<memberId>/<timestamp>-<uuid>-<filename>",
  "mimeType": "image/jpeg",
  "enqueuedAt": "2026-08-07T09:00:00.000Z"
}
```

**Produces `prescription-results`:**

```json
{
  "prescriptionId": "uuid",
  "status": "completed",
  "extraction": {
    "visitDate": "2026-08-07",
    "doctorName": "Dr Kavita Iyer",
    "clinicName": "Manipal Hospital, Bengaluru",
    "medicines":   [{ "name": "", "dosage": "", "instructions": "", "duration": "", "confidence": 0.96 }],
    "tests":       [{ "name": "", "instructions": "", "dueDate": null, "confidence": 0.98 }],
    "dietItems":   [{ "title": "", "detail": "", "confidence": 0.89 }],
    "doctorNotes": [{ "title": "", "detail": "", "confidence": 0.95 }],
    "diagnoses":   [{ "title": "", "since": null, "doctor": null, "notes": null }]
  }
}
```

On failure:

```json
{ "prescriptionId": "uuid", "status": "failed", "failureReason": "Image too blurry to read" }
```

The handler is idempotent — a prescription already marked `completed` is
skipped, so an SQS redelivery cannot duplicate rows.

---

## Database

| Table | Holds |
|---|---|
| `members` | Everyone with health records |
| `prescriptions` | One row per upload, plus the raw `extracted_json` |
| `medicines` | Name, dosage, instructions, confidence |
| `tests` | Name, due date, status, result |
| `diet_items` | Title, detail |
| `doctor_notes` | Title, detail |
| `diagnoses` | Title, since date, doctor |

The raw JSON is kept on `prescriptions.extracted_json` alongside the parsed
rows, so a parsing change can be replayed without re-running OCR.

---

## Not built

- **No authentication.** Every endpoint is open. Deliberate — to be added later.
- **No stuck-job handling.** A prescription whose worker never reports back
  stays at `processing` indefinitely.
- **No tests.** `verify.js` is a scratch harness that checks the S3 → SQS and
  results → database paths with the AWS clients and Postgres stubbed.

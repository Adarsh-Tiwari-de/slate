# 04 — REST API Contract

## 1. Conventions

Base path: `/api/v1`

- JSON request/response bodies unless file streaming.
- UUID identifiers.
- ISO-8601 UTC timestamps.
- Pagination: `?cursor=<opaque>&limit=20`; cap limit (proposed max 100).
- Sorting and filters are allow-listed.
- All request bodies, query params and path params validated with Zod.
- Authentication via secure server-side session cookie.
- Same-origin deployment preferred. If cross-origin is unavoidable, use explicit allowed origins and credential-safe CORS.
- Standard response envelope:

Success:
```json
{
  "data": {},
  "meta": {
    "requestId": "uuid"
  }
}
```

Error:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request contains invalid fields.",
    "fields": {
      "title": "Title is required."
    },
    "requestId": "uuid"
  }
}
```

Never return stack traces, filesystem paths, secret values or raw provider errors to clients.

## 2. Authentication

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/auth/login` | Public | Sign in |
| POST | `/auth/logout` | Authenticated | Destroy session |
| GET | `/auth/me` | Authenticated | Current user and safe permissions |
| POST | `/auth/change-password` | Authenticated | Change own password |
| POST | `/auth/request-password-reset` | Public or internal-only | Follow institutional reset policy |
| POST | `/auth/complete-password-reset` | Reset token | Complete reset if enabled |

Admin reset:
`POST /admin/users/:userId/reset-password`
- Admin only.
- Creates one-time reset credential/token.
- Force password change at next login.
- Do not email a plaintext password unless institution explicitly requires that legacy behavior.

## 3. Academic administration

| Method | Endpoint | Access |
|---|---|---|
| GET/POST | `/admin/courses` | Admin |
| GET/PATCH | `/admin/courses/:id` | Admin |
| GET/POST | `/admin/courses/:courseId/semesters` | Admin |
| PATCH | `/admin/semesters/:id` | Admin |
| GET/POST | `/admin/semesters/:semesterId/subjects` | Admin |
| PATCH | `/admin/subjects/:id` | Admin |
| POST | `/admin/users` | Admin |
| GET | `/admin/users` | Admin |
| PATCH | `/admin/users/:id` | Admin |
| POST | `/admin/users/:id/assignments` | Admin |
| POST | `/admin/students/:id/enrollments` | Admin |

All list routes are paginated and filterable. Deactivation should be preferred over deleting users with historical content.

## 4. Teacher lecture APIs

### Create upload session
`POST /lectures`

Multipart is acceptable for small prototype files. For large files, use an upload-session flow:
1. `POST /lectures/uploads` creates a pending upload record and returns upload target.
2. Client uploads to private storage or API streaming endpoint.
3. `POST /lectures/uploads/:uploadId/complete` verifies checksum/size and creates the lecture/job.

Suggested metadata:
```json
{
  "title": "Introduction to Database Normalization",
  "description": "Functional dependencies and normal forms",
  "subjectId": "uuid",
  "lectureDate": "2026-11-12"
}
```

Semester is derived from `subjectId`; if UI asks teacher to select semester, server verifies the selected subject belongs to it. Never trust subject/semester combinations from client.

### Lecture endpoints
| Method | Endpoint | Access |
|---|---|---|
| GET | `/lectures` | Scoped authenticated |
| GET | `/lectures/:id` | Owner/assigned teacher, Admin, or authorized student if published |
| PATCH | `/lectures/:id` | Owner/assigned teacher, Admin policy |
| DELETE | `/lectures/:id` | Owner/assigned teacher, Admin |
| POST | `/lectures/:id/retry` | Owner/assigned teacher, Admin |
| GET | `/lectures/:id/processing` | Scoped |
| GET | `/lectures/:id/events` | Scoped SSE |
| POST | `/lectures/:id/publish` | Teacher owner/authorized teacher |
| POST | `/lectures/:id/unpublish` | Teacher owner/authorized teacher, Admin |
| GET | `/lectures/:id/preview` | Teacher/Admin |

List filters:
- `subjectId`
- `semesterId`
- `courseId`
- `processingStatus`
- `publicationStatus`
- `dateFrom`, `dateTo`
- `q`
- `includeTrashed` (teacher/Admin only)

Students must not be able to request `includeTrashed`, drafts or failed lectures.

## 5. Transcript APIs

| Method | Endpoint | Access |
|---|---|---|
| GET | `/lectures/:id/transcript` | Teacher/Admin; Student only if published |
| GET | `/lectures/:id/transcript/versions` | Teacher/Admin |
| POST | `/lectures/:id/transcript/versions` | Teacher/Admin |
| PATCH | `/lectures/:id/transcript/segments/:segmentId` | Teacher/Admin |
| PATCH | `/lectures/:id/transcript/speakers/:speakerId` | Teacher/Admin |

Version creation body:
```json
{
  "baseVersionId": "uuid",
  "changeSummary": "Corrected technical terms and speaker labels",
  "segments": [
    {
      "id": "uuid",
      "startMs": 12500,
      "endMs": 18300,
      "text": "A functional dependency describes...",
      "speakerId": "uuid"
    }
  ]
}
```

Use optimistic concurrency:
- Client sends `baseVersionId` or version number.
- If current version changed, return `409 VERSION_CONFLICT`.
- Validate segment timestamps and maximum segment payload.
- Server assigns sequence numbers and validates referenced speaker IDs belong to the same transcript version.

## 6. Notes APIs

| Method | Endpoint | Access |
|---|---|---|
| GET | `/lectures/:id/notes` | Teacher/Admin; Student if published |
| POST | `/lectures/:id/notes/generate` | Teacher/Admin |
| POST | `/lectures/:id/notes/versions` | Teacher/Admin |
| PATCH | `/lectures/:id/notes` | Teacher/Admin |

Generation request:
```json
{
  "transcriptVersionId": "uuid",
  "languagePolicy": "source_language",
  "template": "standard"
}
```

The API should enqueue note generation if it may exceed request latency. Return `202 Accepted` with a processing operation ID. Never silently replace a teacher-edited notes version.

## 7. Share links

| Method | Endpoint | Access |
|---|---|---|
| POST | `/lectures/:id/share-links` | Teacher owner/Admin |
| GET | `/lectures/:id/share-links` | Teacher owner/Admin |
| DELETE | `/lectures/:id/share-links/:shareLinkId` | Teacher owner/Admin |
| GET | `/shared/:token` | Public token, read-only |

Create response returns the raw token exactly once:
```json
{
  "data": {
    "id": "uuid",
    "url": "https://institution.example/shared/<opaque-token>",
    "createdAt": "2026-11-13T00:00:00Z"
  }
}
```

The API stores only a cryptographic hash of the token. Public route checks:
- token hash exists
- not revoked
- not expired if optional expiry configured
- lecture is currently published
- lecture is not trashed
- rate limit is not exceeded

Revoking a share link takes effect immediately.

## 8. Recycle bin

| Method | Endpoint | Access |
|---|---|---|
| GET | `/lectures/trash` | Admin; teacher sees own |
| POST | `/lectures/:id/restore` | Admin or original teacher |
| POST | `/admin/lectures/:id/purge` | Admin/system retention worker |

Normal DELETE is soft-delete only. Manual early permanent deletion is not part of the MVP.

## 9. Downloads and audio

- `GET /lectures/:id/exports/transcript?format=txt|pdf|docx`
- `GET /lectures/:id/exports/notes?format=pdf|docx`
- `GET /lectures/:id/audio` — only if playback is enabled and caller is authorized.

Exports must use the current published version for students. Teachers may explicitly export a draft version. File responses must use safe `Content-Disposition`, correct content type and authorization checks. Do not accept arbitrary storage keys from clients.

## 10. Admin operations

| Method | Endpoint | Access |
|---|---|---|
| GET | `/admin/dashboard` | Admin |
| GET | `/admin/jobs` | Admin |
| GET | `/admin/jobs/:id` | Admin |
| POST | `/admin/jobs/:id/retry` | Admin |
| GET | `/admin/providers` | Admin |
| POST | `/admin/providers` | Admin |
| PATCH | `/admin/providers/:id` | Admin |
| POST | `/admin/providers/:id/test` | Admin |
| GET | `/admin/audit-events` | Admin |
| GET | `/admin/system/health` | Admin |

Provider test response must return a sanitized success/failure result, not secret values or raw headers.

## 11. HTTP status codes

- `200` successful read/update.
- `201` resource created.
- `202` accepted asynchronous operation.
- `204` successful deletion/revocation with no body.
- `400` malformed request.
- `401` unauthenticated.
- `403` authenticated but forbidden.
- `404` resource absent or intentionally concealed to prevent enumeration.
- `409` state/version conflict.
- `413` file too large.
- `415` unsupported media type.
- `422` semantic validation failure.
- `429` rate limited.
- `500` unexpected internal failure.
- `503` dependency unavailable.

## 12. Authorization matrix (summary)

| Action | Student | Teacher owner | Other teacher | Admin |
|---|---:|---:|---:|---:|
| Upload audio | No | Yes | Assigned policy only | Optional support policy |
| View draft | No | Yes | No unless assigned | Yes |
| Edit transcript/notes | No | Yes | No unless assigned | Yes |
| Publish/unpublish | No | Yes | No unless delegated | Yes |
| View published enrolled lecture | Yes | Yes | If authorized | Yes |
| Create share link | No | Yes | No | Yes |
| Revoke own share link | No | Yes | No | Yes |
| Trash lecture | No | Yes | No | Yes |
| Restore lecture | No | Yes if original owner | No | Yes |
| Configure providers | No | No | No | Yes |
| View audit logs | No | Own relevant activity only if added | No | Yes |

Implement this matrix as centralized policy functions and test it. Do not scatter ad-hoc role string comparisons throughout controllers.

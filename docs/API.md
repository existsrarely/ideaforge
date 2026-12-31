# IdeaForge API

Base URL for local development: `http://127.0.0.1:3000`. Requests and responses are JSON.

## Authentication

Register or log in to receive a `token`, then send `Authorization: Bearer <token>`.
Tokens expire after `SESSION_TTL_HOURS` and are revoked by logout.

## Errors

```json
{ "error": { "code": "validation_error", "message": "...", "fields": { "title": "..." } } }
```

Status codes: 400 invalid input, 401 not signed in, 403 not allowed, 404 not found,
405 wrong method, 409 duplicate, 413 body over 64 KB, 415 not JSON, 429 rate limited.

A `PATCH` to a problem needs at least one field. Line breaks in titles and display names become
spaces. Text is stored as plain text. Clients must escape it when rendering HTML.

## General

| Endpoint                 | Auth | Description                     |
| ------------------------ | ---- | ------------------------------- |
| `GET /health`            | No   | Liveness check                  |
| `GET /api/v1/categories` | No   | Allowed categories and statuses |

## Accounts

| Endpoint                               | Auth | Description                                               |
| -------------------------------------- | ---- | --------------------------------------------------------- |
| `POST /api/v1/auth/register`           | No   | `email`, `username`, `password`, `displayName`            |
| `POST /api/v1/auth/login`              | No   | `email`, `password`                                       |
| `POST /api/v1/auth/logout`             | Yes  | Revoke the current token                                  |
| `GET /api/v1/me`                       | Yes  | Your account                                              |
| `PATCH /api/v1/me`                     | Yes  | `displayName`, `bio` (both optional)                      |
| `GET /api/v1/me/bookmarks`             | Yes  | Your bookmarked problems (same query options as the list) |
| `GET /api/v1/users/:username`          | No   | Public profile                                            |
| `GET /api/v1/users/:username/problems` | No   | Problems submitted by a user                              |

Field rules: `username` is 3 to 30 letters, numbers or underscores; `password` is 10 to 128
characters; `displayName` is 1 to 60; `bio` is up to 500.

## Problems

| Endpoint                      | Auth            | Description                                 |
| ----------------------------- | --------------- | ------------------------------------------- |
| `GET /api/v1/problems`        | No              | Search, filter, sort and paginate           |
| `POST /api/v1/problems`       | Yes             | Create a problem                            |
| `GET /api/v1/problems/:id`    | No              | One problem                                 |
| `PATCH /api/v1/problems/:id`  | Author or admin | Change any field, including `status`        |
| `DELETE /api/v1/problems/:id` | Author or admin | Delete with its comments, votes and reports |

List query options: `search` (title, description, tags), `category`, `tag`, `status`
(`open`, `in_progress`, `solved`), `sort` (`newest`, `popular`, `discussed`), `page`,
`pageSize` (default 20, maximum 100). The response is `{ items, page, pageSize, total }`.

| Field            | Required | Length                                            |
| ---------------- | -------- | ------------------------------------------------- |
| `title`          | Yes      | 10 to 150                                         |
| `description`    | Yes      | 30 to 5000                                        |
| `affectedPeople` | Yes      | 3 to 500                                          |
| `desiredOutcome` | Yes      | 10 to 2000                                        |
| `category`       | Yes      | One value from `/api/v1/categories`               |
| `context`        | No       | Up to 3000                                        |
| `tags`           | No       | Up to 8 tags, 2 to 30 letters, numbers or hyphens |

Example:

```bash
curl -X POST http://127.0.0.1:3000/api/v1/problems \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"Bus timings are unpredictable","description":"Students wait a long time because nobody knows when the bus arrives.","affectedPeople":"College students","desiredOutcome":"A reliable arrival estimate","category":"transport"}'
```

## Community

| Endpoint                               | Auth            | Description                                     |
| -------------------------------------- | --------------- | ----------------------------------------------- |
| `PUT /api/v1/problems/:id/vote`        | Yes             | `value`: `1` or `-1`; returns `score`, `myVote` |
| `DELETE /api/v1/problems/:id/vote`     | Yes             | Remove your vote                                |
| `PUT /api/v1/problems/:id/bookmark`    | Yes             | Bookmark                                        |
| `DELETE /api/v1/problems/:id/bookmark` | Yes             | Remove bookmark                                 |
| `GET /api/v1/problems/:id/comments`    | No              | `page`, `pageSize`; oldest first                |
| `POST /api/v1/problems/:id/comments`   | Yes             | `body`, 2 to 2000 characters                    |
| `DELETE /api/v1/comments/:id`          | Author or admin | Delete a comment                                |
| `POST /api/v1/problems/:id/reports`    | Yes             | `reason`, 5 to 500 characters                   |
| `POST /api/v1/comments/:id/reports`    | Yes             | `reason`, 5 to 500 characters                   |

## Account management

| Endpoint                  | Auth | Description                                                                                             |
| ------------------------- | ---- | ------------------------------------------------------------------------------------------------------- |
| `PUT /api/v1/me/password` | Yes  | `currentPassword`, `newPassword`; signs out other sessions                                              |
| `DELETE /api/v1/me`       | Yes  | `password`; deletes the account and everything it posted, including replies from others on its problems |

`PATCH /api/v1/me` also accepts `skills` (up to 8; letters, numbers, spaces and `+ # . -`) and `websiteUrl` (http or https, or
empty to clear).

## Collaboration

| Endpoint                                              | Auth            | Description                                             |
| ----------------------------------------------------- | --------------- | ------------------------------------------------------- |
| `GET /api/v1/tags`                                    | No              | The 20 most used tags with counts                       |
| `GET /api/v1/problems/:id/me`                         | Yes             | `myVote`, `bookmarked`, `collaborating`                 |
| `PATCH /api/v1/comments/:id`                          | Author          | `body`                                                  |
| `GET /api/v1/problems/:id/solutions`                  | No              | `page`, `pageSize`                                      |
| `POST /api/v1/problems/:id/solutions`                 | Yes             | `summary` (10 to 2000), `repositoryUrl` (http or https) |
| `DELETE /api/v1/solutions/:id`                        | Author or admin | Delete a solution                                       |
| `GET /api/v1/problems/:id/collaborators`              | No              | People interested in teaming up                         |
| `PUT /api/v1/problems/:id/collaborators`              | Yes             | `message` (optional, up to 300), public                 |
| `DELETE /api/v1/problems/:id/collaborators`           | Yes             | Leave                                                   |
| `DELETE /api/v1/problems/:id/collaborators/:username` | Admin           | Remove someone's message                                |
| `GET /api/v1/me/notifications`                        | Yes             | `page`, `pageSize`; includes `unread`                   |
| `POST /api/v1/me/notifications/read`                  | Yes             | Mark all as read                                        |

## Moderation

| Endpoint                          | Auth  | Description                                        |
| --------------------------------- | ----- | -------------------------------------------------- |
| `GET /api/v1/admin/reports`       | Admin | Reports with the reported `content`, pending first |
| `PATCH /api/v1/admin/reports/:id` | Admin | `status`: `resolved` or `dismissed`                |

Resolving a report only records the decision. Delete the content separately if needed.

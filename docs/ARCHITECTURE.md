# Architecture

## Layers

| Layer       | Responsibility                                           | Must not                      |
| ----------- | -------------------------------------------------------- | ----------------------------- |
| `http/`     | Parse requests, authenticate, rate limit, validate input | Contain business rules or SQL |
| `services/` | Business rules, permissions, queries                     | Know about HTTP requests      |
| `db/`       | Connection, migrations, query helpers                    | Know about features           |

Any client (web, mobile or admin) uses the same HTTP API.

## Data model

```text
users 1--* sessions
users 1--* problems 1--* problem_tags
problems 1--* comments
users *--* problems   (votes, bookmarks)
users 1--* reports    (each targets one problem or one comment)
problems 1--* solutions
users *--* problems   (collaborators)
users 1--* notifications
```

Deleting a row cascades to the rows that depend on it. Scores and comment counts are calculated
when read, so they cannot drift.

## Security decisions

- Passwords: scrypt with a random salt.
- Sessions: random bearer tokens; only SHA-256 hashes are stored. Bearer headers work for mobile
  clients and are not sent automatically by browsers, which avoids cookie-based CSRF.
- A browser client should keep the token in memory where possible and must escape all user text.
- All SQL values are bound parameters. Sort clauses come from a fixed list.
- Unexpected errors are logged on the server and returned as a generic message.

## Database changes

Add a new numbered file such as `002_solutions.sql` in `src/db/migrations/`. It runs once, in a
transaction, at startup. Never edit a migration that has been released.

## Extending

A feature needs a migration, a service method, a route with validation, tests and an entry in
`docs/API.md` (a test fails if a route is undocumented).

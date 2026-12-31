# IdeaForge

**Discover problems. Forge solutions.**

IdeaForge is a community-driven platform where people share real-world problems and developers
discover, discuss and build solutions.

> **Status:** early development (0.1.0). Try the public demo at
> [ideaforge-bet2.netlify.app](https://ideaforge-bet2.netlify.app/). The free demo may sleep and
> its demo data can reset when it restarts, so do not post private or sensitive information. There
> is no mobile app yet.

## Quick start

```bash
git clone https://github.com/existsrarely/ideaforge.git
cd ideaforge
npm start
```

Needs Node.js 22.18 or newer. Then follow the **[step-by-step guide](docs/GUIDE.md)** to post your
first problem.

## The problem

Hackathon teams and developers often lose valuable time searching for a meaningful problem to
work on, while people who face real problems have no simple way to reach builders.

## Vision and mission

- **Vision:** every real problem can find someone willing to solve it.
- **Mission:** give contributors a clear way to describe problems, and give developers a good way
  to discover and discuss them in the open.

## Features

- Submit, edit and delete problems with affected people, desired outcome, category and tags
- Search titles, descriptions and tags; filter by category, tag and status
- Sort by newest, popularity or most discussed, with pagination
- Upvote and downvote, comment, bookmark and report
- Statuses: open, in progress, solved
- Accounts, public profiles, and `user` and `admin` roles
- Admin API for reviewing reports
- Solution submissions with repository links, and interest lists for forming teams
- In-app notifications, popular tags, and profiles with skills and a website
- Change password and delete account

## Technology

- TypeScript, run directly by Node.js (no build step)
- Node's built-in HTTP server, SQLite (`node:sqlite`), scrypt and test runner
- **No runtime dependencies**
- ESLint, Prettier, TypeScript and GitHub Actions for quality checks

## Architecture

```text
Clients (future web, mobile, admin)
        |  HTTP + JSON
   http/      routing, authentication, limits, validation
   services/  business rules and permissions
   db/        SQLite and migrations
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and the [API reference](docs/API.md).

## Folder structure

```text
src/
  db/          database access and SQL migrations
  http/        server and routes
  lib/         errors, validation, security, rate limiting
  services/    users, problems, community, collaboration, notifications
  app.ts       wiring
  config.ts    environment settings
  main.ts      entry point
scripts/       command line tools
tests/         unit, API, authentication and authorization tests
docs/          API, architecture, starter issues
```

## Installation

Requires **Node.js 22.18 or newer**. Node may print an "experimental" warning for its SQLite
module on version 22.

```bash
git clone https://github.com/existsrarely/ideaforge.git
cd ideaforge
npm install      # development tools only
```

## Environment setup

```bash
cp .env.example .env
```

| Variable            | Default               | Purpose                                                 |
| ------------------- | --------------------- | ------------------------------------------------------- |
| `PORT`              | `3000`                | Server port                                             |
| `HOST`              | `127.0.0.1`           | Bind address (`0.0.0.0` to expose it)                   |
| `DATABASE_PATH`     | `./data/ideaforge.db` | SQLite file, created automatically                      |
| `SESSION_TTL_HOURS` | `168`                 | Login lifetime                                          |
| `CORS_ORIGINS`      | empty                 | Comma-separated browser origins allowed to call the API |
| `TRUST_PROXY`       | `false`               | Set `true` only behind your own reverse proxy           |
| `AUTH_RATE_LIMIT`   | `10`                  | Login and registration requests per minute per IP       |
| `WRITE_RATE_LIMIT`  | `60`                  | Other write requests per minute per IP                  |

## Running locally

```bash
npm start       # loads .env if present
npm run dev     # restarts on changes
```

Check it with `curl http://127.0.0.1:3000/health`.

To create an administrator, register the account through the API, then run:

```bash
npm run make-admin -- you@example.com
```

## Testing

```bash
npm test         # tests only
npm run check    # type check, lint, format check and tests
```

Tests use a private in-memory database and a random local port.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md), the [Code of Conduct](CODE_OF_CONDUCT.md) and the
[starter issues](docs/GOOD_FIRST_ISSUES.md). Report vulnerabilities as described in
[SECURITY.md](SECURITY.md).

## Known limitations

- No email sending, so no email verification or self-service password reset. An operator can run
  `npm run reset-password -- you@example.com`
- Notifications are read through the API; there are no push or email notifications
- Rate limits are kept in memory, so they reset on restart and are not shared between servers
- SQLite suits a single server; a larger deployment would need a database such as PostgreSQL
- Search uses simple text matching and is case-insensitive only for English letters
- Tags accept only English letters, numbers and hyphens
- TLS must be provided by a reverse proxy or hosting platform

## Roadmap

1. **Foundation** (current): backend API, tests and documentation
2. **Website:** responsive, accessible interface with problem cards, search, category filters,
   and loading, empty and error states
3. **Community:** the APIs for profiles, team interest, solutions, notifications and reports
   are in place; their screens, including a moderation dashboard, are still to build
4. **Mobile:** Android and iOS apps using the same API

## License

[MIT](LICENSE)

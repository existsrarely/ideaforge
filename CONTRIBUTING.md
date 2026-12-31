# Contributing to IdeaForge

Thank you for helping.

## Workflow

1. Open an issue, or comment on one, before large changes.
2. Fork the repository and create a branch such as `feat/comment-editing`.
3. Run `npm install`, make your change and add tests.
4. Run `npm run format`, then `npm run check`.
5. Open a pull request that explains what changed and why.

## Commit messages

Use short, imperative messages with a type prefix, for example `feat: add comment editing`,
`fix: reject empty search` or `docs: clarify setup`.

## Guidelines

- Keep business rules in `services/`, not in routes.
- Validate all input and check permissions on the server.
- Do not add runtime dependencies without discussing why in an issue.
- Never commit `.env` files, databases or secrets.

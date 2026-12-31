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

## New to the project?

- Start with the [good first issues](https://github.com/existsrarely/ideaforge/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) — each one explains the why, the scope and the acceptance criteria.
- Ask setup or roadmap questions in [Discussions](https://github.com/existsrarely/ideaforge/discussions) rather than opening an issue.
- Comment on an issue before starting work so effort is not duplicated; if you get stuck, say so on the issue and someone will help you unblock.
- Please follow the [Code of Conduct](CODE_OF_CONDUCT.md) in issues, pull requests and discussions.

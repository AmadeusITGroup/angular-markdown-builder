# Contributing

Thanks for your interest in contributing to angular-markdown-builder!

## Getting started

1. Fork and clone the repository.
2. Use the Node version from `.nvmrc`.
3. Install dependencies: `npm ci`.

## Development workflow

Create a branch from `main`, make your changes, then run the full check before pushing:

```bash
npm run build:check
```

This runs, in order:

- `npm run build` – build the library (`vite build && tsc`)
- `npm run test -- --run` – unit tests (Vitest)
- `npm run lint` – ESLint
- `npm run format:check` – Prettier (fix with `npm run format:fix`)

## Guidelines

- Add or update tests for any behavior change.
- Update the README when changing user-facing behavior.
- Keep pull requests focused; one concern per PR.
- Use clear, descriptive commit messages (conventional-commit style, e.g. `feat: ...`, `fix: ...`, is welcome).

## Pull requests

- Fill in the pull request template.
- Link the related issue, if any.
- Make sure CI passes.

## Reporting issues

Use the issue templates to report bugs or request features. For security issues, do not open a public issue; contact the maintainers privately.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).

# Rust Migration Phase 0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record a reproducible Node API baseline and complete endpoint inventory before any Rust implementation.

**Architecture:** Keep the Node backend as the baseline. Run local API tests against isolated in-memory PGlite, let `BASE_URL` target an external implementation, and capture normalized HTTP responses into a golden fixture.

**Tech Stack:** Node.js 22, Express, PGlite, Node test runner, JSON golden fixtures.

**Spec:** `D:/Downloads/Prompt Migrasi PinjamPakai ke Rust.md`, sections 3 and 5 (Phase 0).

## Global Constraints

- Do not write Rust implementation code during Phase 0.
- Do not read, print, or commit `.env` contents.
- Do not alter `public/`, API JSON contracts, or database schema.
- Preserve `.data/test-pg`; use a unique temporary database for local API tests.
- Keep `server/` intact as the behavior reference.

## Review Focus

- Existing project test data must remain untouched: local API tests use in-memory PGlite.
- Random IDs, access tokens, order IDs, signatures, timestamps, and relative dates must not destabilize golden comparisons.
- Protected route probes must not execute mutating handlers against the baseline database.
- The route inventory must match the route declarations, including the separately mounted Midtrans webhook and `/api/health`.
- `BASE_URL` mode must avoid importing or starting the Node app in the test process.

## Files

- Modify `package.json` for portable tests and the golden command.
- Modify `server/db/index.js` to support test-only in-memory PGlite.
- Modify `scripts/api-test.js` for isolated local setup, `BASE_URL`, response recording, and route probes.
- Create `scripts/golden-master.js` to run and save the normalized transcript.
- Create `test/db-memory.test.js` for the in-memory database option.
- Create `rust/MIGRATION_NOTES.md` with endpoint inventory and migration notes.
- Create `rust/tests/golden/node-api-test.json` with the Node reference responses.

## Tasks

### Task 1: Safe, portable local tests

- [x] Set `npm test` to enumerate only `test/*.test.js`.
- [x] Add and run a regression for `PGLITE_MEMORY=true`.
- [x] Run `npm test`; expected result: 9 passed, 0 failed.
- [x] Run `npm run test:api`; expected result: 23 checks passed using a fresh database.

### Task 2: BASE_URL acceptance mode and golden capture

- [x] Make `scripts/api-test.js` use `BASE_URL` without initializing Node DB/server.
- [x] Isolate the default local run from `.data/`.
- [x] Record normalized method, path, status, and response body when `GOLDEN_OUTPUT` is set.
- [x] Add a mock Snap checkout, valid/invalid signed webhook, and paid-loan return scenario.
- [x] Add safe probes for all 81 inventory paths.
- [x] Verify `BASE_URL` against a separately started Node server; expected result: 23 checks passed.

### Task 3: Endpoint inventory and baseline notes

- [x] List each route method, path, access role, source file, and port status.
- [x] Verify inventory count against source declarations; expected result: 80 route handlers plus health.
- [x] Record baseline test counts, discovered Node test assumption, PGlite environment issue, and the shared auth rate-limit question.

### Task 4: Final phase verification

- [x] Run `npm test`; expected result: 9 passed, 0 failed.
- [x] Run `npm run test:golden`; expected result: 24 checks passed, 81/81 handler probes reached, fixture written.


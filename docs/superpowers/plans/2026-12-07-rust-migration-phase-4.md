# Rust Migration Phase 4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port auth and profile endpoints, JWT/password-reset behavior, auth middleware, and notification/audit helpers to Rust while preserving Node API contracts.

**Architecture:** Add auth route/service/validation modules backed by the existing SQLx pool. Attach an optional active user from bearer JWT middleware, use one AppState for routes and middleware, and keep notification/audit writes transaction-aware. Reuse the baseline PostgreSQL schema.

**Tech Stack:** Axum, SQLx/PostgreSQL, bcrypt, jsonwebtoken HS256, rand system RNG, sha2, serde_json, chrono.

**Spec:** `D:/Downloads/Prompt Migrasi PinjamPakai ke Rust.md`, sections 4 and Phase 4; parity sources: `server/routes/auth.js`, `server/services/auth.js`, `server/middleware/auth.js`, `server/services/{notifications,audit}.js`.

## Global Constraints

- Keep methods, paths, statuses, error text, and response JSON aligned with Node.
- Suspended or invalid JWTs are anonymous in `attachUser`; enforce login/admin only at guarded routes.
- Use bcrypt cost 10 and HS256 claims `{sub, role, name}` with `iat` and `exp` compatible with Node.
- Store only SHA-256 password reset token hashes; reset token is 24 uppercase hex characters and expires in 30 minutes.
- Write register/reset audit and notification effects atomically with their database changes.
- Never read `.env`; do not modify `server/` or `public/`.

## Review Focus

- Cross-runtime JWT details (HS256, claims, expiry/leeway) must be checked both ways against Node.
- A reset token must be one-use, hashed at rest, and rejected when expired.
- A suspended user must become anonymous for optional auth and receive the exact require-auth error on protected routes.
- Profile updates must validate only supplied fields and retain omitted fields.
- Duplicate registration must map PostgreSQL unique violations to the Node conflict response.

---

### Task 1: Auth primitives and helpers

**Files:** Add `rust/src/services/{mod.rs,auth.rs,notifications.rs,audit.rs}`, `rust/src/utils/{mod.rs,validate.rs,ids.rs}`, and `rust/src/middleware/{mod.rs,auth.rs}`; update `rust/Cargo.toml` and lockfile.

**Interfaces:** `AuthClaims`, token sign/verify, user lookup/private view, `notify`, and `record_audit`/`push_action` accept the existing pool or transaction; validation functions return `AppError` with Node-compatible details.

- [x] Add tests for text/email/password validation, bcryptjs hash verification, Node JWT verification, and Node verification of Rust JWT.
- [x] Run focused tests and confirm failures before implementation.
- [x] Implement auth primitives, validation, IDs, and transaction-aware helpers.
- [x] Run focused tests.

### Task 2: Auth/profile routes and app wiring

**Files:** Add `rust/src/routes/{mod.rs,auth.rs}`; modify `rust/src/app.rs`, `rust/src/main.rs`, and `rust/src/error.rs`.

**Interfaces:** `create_app_with_pool(Config, PgPool)` serves `/api/auth/*`; existing `create_app(Config)` remains usable for infrastructure-only unit tests. Routes cover register, login, forgot/reset, logout, optional-auth GET me, protected PATCH me, and demo-accounts.

- [x] Add route contract tests and PostgreSQL tests for register/login/profile/reset transactions.
- [x] Run focused tests and confirm route/middleware contract failures.
- [x] Wire AppState, attachUser, requireAuth, requireAdmin, and handlers.
- [x] Run full Rust tests, fmt, Clippy, and existing Node tests; record unavailable PostgreSQL checks.

### Task 3: Phase record

**Files:** Modify `rust/MIGRATION_NOTES.md` and this plan.

- [x] Record crate reasons, endpoint coverage, verification results, and unresolved database checks.

## Verification Results

- `cargo test --offline`: 26 passed, 0 failed; 3 PostgreSQL integration tests ignored until a disposable `TEST_DATABASE_URL` is available.
- `cargo fmt --all -- --check`: passed.
- `cargo clippy --all-targets --offline -- -D warnings`: passed.
- `npm test`: 9 passed, 0 failed.
- PostgreSQL auth integration test is present but was not executed because Docker is unavailable and localhost port 5432 is closed.

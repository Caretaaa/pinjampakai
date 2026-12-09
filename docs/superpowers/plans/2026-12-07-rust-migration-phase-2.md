# Rust Migration Phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move Rust startup and demo seeding onto PostgreSQL through SQLx migrations without losing data in an existing Node database.

**Architecture:** Embed a single idempotent SQLx baseline migration copied from the Node schema, then connect through a pooled PostgreSQL driver. Startup migrates, auto-seeds only an empty `users` table, and always ensures catalog categories. The `seed [--reset]` command is explicit about destructive reset; PostgreSQL is provided locally through Compose.

**Tech Stack:** SQLx 0.9.1 with Tokio, PostgreSQL, rustls, and migrations; bcrypt 0.19.3; existing Axum/Tokio/Serde/Chrono/dotenvy.

**Spec:** `D:/Downloads/Prompt Migrasi PinjamPakai ke Rust.md`, sections 2, 3, 5 (Phase 2).

## Global Constraints

- SQLx uses Postgres with TLS rustls; production certificates and host names must be verified.
- Keep existing timestamp columns as ISO-8601 `TEXT`, date columns as `YYYY-MM-DD` `TEXT`, JSONB fields as JSONB, and existing indexes/constraints.
- Baseline migration is idempotent and must preserve existing rows; do not drop or rewrite tables/data.
- Keep both recovery updates: notification panel links and approved-request `handover_status` backfill.
- Auto-seed only when `users` is empty; demo password remains `demo1234`; seed transactions stay atomic.
- Rust has no PGlite mode. Document PostgreSQL setup and that `.data/pglite` is not imported automatically.
- Do not read, print, or commit `.env`; do not modify/delete Node sources or `public/`.
- Every added non-standard crate gets a one-sentence reason in `rust/MIGRATION_NOTES.md`.

## Review Focus

- A pre-existing Node schema with rows can migrate without losing any row — PostgreSQL integration test.
- Running embedded migrations twice is harmless — PostgreSQL integration test checks migration state and retained rows.
- Reset deletes dependent rows in foreign-key-safe order, then restores all demo data atomically — PostgreSQL integration test.
- A non-reset seed on a populated database refuses to overwrite it — CLI/service test.
- Invalid TLS or production URLs cannot silently downgrade certificate verification — config/options unit tests.

## Tasks

### Task 1: SQLx connection and baseline migration

**Files:**
- Modify: `rust/Cargo.toml`, `rust/Cargo.lock`
- Create: `rust/migrations/0001_baseline.sql`, `rust/src/database.rs`
- Modify: `rust/src/main.rs`, `rust/src/config.rs`
- Test: `rust/tests/postgres.rs`

**Interfaces:**
- `Database::connect(&Config) -> Result<Database, sqlx::Error>` owns a `PgPool`.
- `Database::migrate(&self) -> Result<(), sqlx::migrate::MigrateError>` applies embedded `MIGRATOR`.
- `MIGRATOR` is `sqlx::migrate!()` over `rust/migrations`.

- [x] Copy `server/db/schema.sql` into the baseline migration and add a migration test for the two required recovery updates.
- [ ] Run the focused PostgreSQL migration test against a fresh disposable database and watch it fail until the migrator exists. (The source test is written; Docker/PostgreSQL is unavailable here.)
- [x] Add SQLx 0.9.1 with only Postgres/Tokio/rustls/migrate/macros features and establish `VerifyFull` for remote connections.
- [x] Add `Database` pool construction and embedded migrator; keep health routing independent of database state.
- [ ] Run PostgreSQL tests for a fresh database, a Node-created pre-existing schema with sentinel data, and repeated migration.

### Task 2: Seed port and CLI

**Files:**
- Create: `rust/seed-data.json`, `rust/src/seed.rs`
- Modify: `rust/src/main.rs`, `rust/src/config.rs`, `rust/Cargo.toml`, `rust/Cargo.lock`
- Test: `rust/tests/postgres.rs`

**Interfaces:**
- `seed::seed_if_empty(&PgPool) -> Result<bool, sqlx::Error>` seeds and ensures categories.
- `seed::seed_demo(&PgPool, reset: bool) -> Result<SeedSummary, sqlx::Error>` performs one transaction.
- `pinjampakai seed` seeds an empty database; on a populated database it refuses without changing rows. `pinjampakai seed --reset` deletes and reseeds.

- [x] Add tests for automatic empty-database seeding, preservation when users already exist, and explicit reset behavior.
- [x] Run test compilation before implementation and confirm it fails because database/seed APIs are missing. PostgreSQL execution remains unavailable.
- [x] Export the existing fake `seed-data.js` constants as JSON without changing their contents; implement all row transformations, dynamic dates, URL values, JSONB, and bcrypt cost 10.
- [x] Implement transactional seed, FK-safe reset order, `ensureCatalogCategories`, and startup auto-seed.
- [x] Add CLI parsing for `seed` and `--reset`; reject unknown flags and protect populated databases from accidental overwrite.
- [ ] Verify counts and representative links across demo records, and verify the stored `demo1234` hash with bcrypt on PostgreSQL.

### Task 3: PostgreSQL developer setup and migration documentation

**Files:**
- Create: `docker-compose.yml`
- Modify: `README.md`, `docs/installation.md`, `docs/run.md`, `.env.example`, `rust/MIGRATION_NOTES.md`, this plan
- Test: `rust/tests/postgres.rs`

- [x] Add a PostgreSQL Compose service with healthcheck, persistent named volume, and a dedicated disposable test database URL.
- [x] Document build/run/seed/reset/migrate commands, TLS verification, and that existing `.data/pglite` contents require manual export/import.
- [x] Explain a safe `pg_dump`/`pg_restore` workflow for live PostgreSQL and the PGlite WASM `pg_dump` export path.
- [ ] Run fresh schema, Node-schema upgrade, idempotence, seed, reset, and category-repair integration tests against real PostgreSQL.
- [x] Run `cargo fmt --check`, `cargo test`, and `cargo clippy --all-targets -- -D warnings`; run the pre-existing Node unit tests to check no Node/public behavior was changed.
- [x] Record available Phase 2 verification results, crate reasons, the open SQLite-demo question, and repository Git limitation in `rust/MIGRATION_NOTES.md`.

## Verification Contract

- PostgreSQL integration tests must run against an isolated disposable PostgreSQL instance, never a production or user database.
- `cargo fmt --check`, `cargo test`, and `cargo clippy -- -D warnings` must pass before calling Phase 2 complete.
- Phase 2 ends here; do not start custom data structures (Phase 3).

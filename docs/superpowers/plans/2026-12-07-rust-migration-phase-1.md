# Rust Migration Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Rust HTTP foundation for health, static serving, shared error responses, security headers, origin checks, auth rate limiting, and graceful shutdown.

**Architecture:** A single Rust binary crate in `rust/`, with modules for configuration, errors, security middleware, routing, and server startup. Axum handles routing and JSON; Tokio runs the server and shutdown signals; tower-http serves files and traces requests.

**Tech Stack:** Rust 1.100 stable, Axum 0.8.9, Tokio 1.54.1, tower-http 0.7.1, Serde/JSON, Chrono, dotenvy, tracing.

**Spec:** `D:/Downloads/Prompt Migrasi PinjamPakai ke Rust.md`, sections 2, 3, 4, and 5 (Phase 1).

## Global Constraints

- Put Rust source in `rust/`; do not delete `server/` or modify `public/`.
- Use port 3000 by default and load the variables in `.env.example` without printing values.
- Match the Node security headers and same-origin behavior exactly.
- Return the specified JSON shape for API 404 and application errors.
- Keep body limit at 1 MiB and shared auth rate-limit state by IP.
- Do not use `unwrap()` or `expect()` in request paths.

## Review Focus

- A mutating request with no Origin remains allowed; an invalid or cross-host Origin returns the existing 403 JSON.
- Static traversal attempts cannot escape `public/` or `UPLOAD_DIR`.
- Unknown `/api/*` paths return the exact JSON 404; unknown non-API paths with dots remain 404.
- SPA paths without dots return the existing `public/index.html`; index responses use `Cache-Control: no-cache`.
- Auth limits share one client bucket across the four auth routes while honoring each route's own maximum.

## Tasks

### Task 1: HTTP contract tests

- [x] Add unit tests for health JSON, the exact security/CSP headers, API 404 JSON, SPA/static fallback, and same-origin behavior.
- [x] Add a shared-IP auth rate-limit test covering a bucket shared across register/login.
- [x] Run the tests first and confirm they fail before implementation (0/5 passed); rerun after implementation.

### Task 2: Config, errors, and security middleware

- [x] Implement `Config::from_env` and deterministic test defaults.
- [x] Implement `AppError` and its JSON `IntoResponse` contract.
- [x] Implement exact security headers, same-origin checks, and shared-IP auth rate limits.
- [x] Run the focused tests and confirm they pass.

### Task 3: App, static service, and server lifecycle

- [x] Add `/api/health`, `/uploads`, public files, API 404, and SPA fallback in Express-equivalent order.
- [x] Add body-size limit, trace layer, Tokio listener, and 8-second graceful shutdown.
- [x] Run `cargo fmt --check`, `cargo test`, and `cargo clippy -- -D warnings`.
- [x] Confirm Rust source is in `rust/`; no files under `public/` were changed.

## Hasil verifikasi

- `cargo fmt --check`: lulus.
- `cargo test`: 9 tes lulus, 0 gagal.
- `cargo clippy -- -D warnings`: lulus.
- Smoke test loopback: `/api/health` berhasil sebelum dan sesudah 9 detik; proses tetap hidup melewati batas shutdown 8 detik.


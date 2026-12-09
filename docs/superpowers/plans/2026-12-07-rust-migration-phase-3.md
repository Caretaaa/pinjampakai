# Rust Migration Phase 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port the six JavaScript data structures and recursive category helpers to Rust with behavior pinned by equivalent and edge-case tests.

**Architecture:** Add private Rust modules under `rust/src/structures/`. Use JSON values for JavaScript-like records and identifiers, an indexed FIFO queue, singly linked nodes, and a weighted adjacency graph; no HTTP routes are added in this phase.

**Tech Stack:** Rust 2021, serde_json, std collections, Cargo unit tests.

**Spec:** `D:/Downloads/Prompt Migrasi PinjamPakai ke Rust.md`, Fase 3; source parity references: `server/structures/*.js` and `test/structures.test.js`.

## Global Constraints

- Port `categoryTree`, `recursive`, `queue`, `linkedList`, weighted `graph`, and `stack`.
- Keep the implementation Rust-native; do not add HTTP endpoints in this phase.
- Preserve JavaScript behavior for traversal order, FIFO/LIFO, graph distances, and category counts.
- Add edge tests for disconnected graphs, empty queues, and cyclic category trees.
- Leave `public/` and `server/` unchanged.

## Review Focus

- Unknown or self-referencing category parents must become roots; test root/path/descendant behavior.
- Queue exhaustion and removal after dequeues must retain FIFO order; test empty and mixed operations.
- Disconnected vertices must not appear in shortest-path results; test BFS and Dijkstra.
- Invalid, duplicate, and self graph edges must match the Node implementation; test edge insertion.
- Missing categories/items and availability defaults must produce the same recursive totals; test unknown IDs and omitted availability.

---

### Task 1: Structure types and parity tests

**Files:** Create `rust/src/structures/{mod.rs,category_tree.rs,recursive.rs,queue.rs,linked_list.rs,graph.rs,stack.rs}` and `rust/src/structures_tests.rs`; modify `rust/src/main.rs` to register modules.

**Interfaces:** Public-to-crate structures expose `CategoryTree`, recursion helpers, `Queue`, `LinkedList`, `BlockGraph`, and `ActivityStack` with serde JSON records where JavaScript accepted arbitrary records.

- [x] Add tests porting all cases in `test/structures.test.js` plus cyclic tree and empty queue cases.
- [x] Run the focused Rust test target and confirm it fails because structure modules are not implemented.
- [x] Implement all six modules with matching operation ordering and return semantics.
- [x] Run the focused tests, then the complete Rust suite and formatting/lint checks.
- [x] Record exact results and the pending Phase 2 PostgreSQL integration verification in migration notes.

## Verification Results

- `cargo test --offline`: 20 passed, 0 failed; 2 PostgreSQL integration tests ignored because `TEST_DATABASE_URL` is unavailable.
- `cargo fmt --all -- --check`: passed.
- `cargo clippy --all-targets --offline -- -D warnings`: passed.
- `npm test`: 9 passed, 0 failed.

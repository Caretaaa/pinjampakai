# Homepage Scroll Parallax Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add subtle parallax to the homepage hero background and item photos.

**Architecture:** Add a small scroll handler to the marketplace page, using `requestAnimationFrame` and CSS custom properties on existing visual layers. Return cleanup from the route so the listener is removed on navigation.

**Tech Stack:** Existing vanilla JavaScript and CSS; no dependencies.

**Spec:** `docs/superpowers/specs/2026-12-02-homepage-parallax-design.md`

## Global Constraints
- Keep the effect limited to the homepage.
- Respect `prefers-reduced-motion: reduce`.
- Do not move text, controls, or whole cards.
- Add no dependency.

## Review Focus
- Reduced motion preference is active: no parallax listener or transform is applied.
- User navigates away from the homepage: the scroll listener and pending animation frame are cleaned up.
- Viewport is resized or scrolled quickly: positions stay bounded and are updated at most once per animation frame.
- Touch/mobile viewport: motion remains subtle and does not alter hit targets.
- Images load lazily: layout remains stable because transforms affect only the existing image layer.

---

### Task 1: Add homepage parallax layers

**Files:**
- Modify: `public/js/pages/marketplace.js`
- Modify: `public/css/marketplace-redesign.css`

**Interfaces:**
- Consumes: existing `render(ctx)` lifecycle and `pp-hero__bg` / item-card media markup.
- Produces: route cleanup that removes the scroll handler and resets parallax styles.

- [x] Add a small parallax updater scoped to the rendered homepage, using one passive scroll/resize listener and `requestAnimationFrame`.
- [x] Skip setup when reduced motion is requested; constrain offsets to a small range and apply them only to the hero grid and item photo layers.
- [x] Return cleanup from the homepage render result and clear styles/listeners when the router changes pages.
- [x] Add CSS individual `translate` driven by custom properties, preserving existing hover image zoom and disabling movement for reduced motion.
- [x] Review the resulting source for cleanup, CSS specificity, and narrow-screen behavior; `node --check public/js/pages/marketplace.js` completed with exit code 0.

Automated tests were not run. Git metadata is not available in this workspace, so the review used the edited source files directly instead of a Git diff.

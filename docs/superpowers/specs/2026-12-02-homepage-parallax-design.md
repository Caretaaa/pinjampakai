# Homepage Scroll Parallax — Design

## Intent
Add gentle depth while visitors scroll the PinjamPakai homepage, without making text or controls move distractingly.

## Approved approach
Apply a small scroll-linked offset to the existing hero grid background and listing-card photos. Keep the effect on the homepage only, use the existing vanilla JavaScript and CSS, and disable it when `prefers-reduced-motion: reduce` is active.

## Approaches considered
- Hero background only: simplest, but the motion would end with the hero.
- Hero background and listing photos: selected because it carries the same restrained depth through the homepage.
- Move headings, controls, and full cards: rejected because it can distract from reading and interaction.

## Constraints
No new dependencies. Preserve existing routing, card behavior, and responsive layout. Keep movement subtle and avoid work when the page is not the homepage or reduced motion is requested.

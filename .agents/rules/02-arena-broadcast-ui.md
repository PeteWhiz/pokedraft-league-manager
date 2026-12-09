---
trigger: glob
globs:
  - "src/app/**"
  - "src/components/**"
  - "src/styles/**"
---
# Arena Broadcast UI & Anti-"Vibecode" Standards

## 1. Semantic Palette Enforcements
* Broadcast Dark (Primary Canvas): `#0B0D12` ground, `#131720` surface-1, `#1A202C` surface-2, `#242B38` subtle border.
* Broadcast Light: `#F5F7FA` ground, `#FFFFFF` surface-1, `#EDF1F7` surface-2, `#DCE2EC` subtle border.
* Immutable Accent Colors:
  * Championship Crimson: `#D92D3A` (Primary CTAs, live draft clocks < 15s, Dispute Flags)
  * Trophy Gold: `#E5A93B` (Playoff Clinch `x`, Bye `z`, MVP highlights, Mega markers, Audit tags)
  * Broadcast Emerald: `#16A34A` (Confirmed scores, valid team sheets, mutual When2Meet overlap)
  * Tactical Amber: `#D97706` (Pending confirmation, future reg warning banners, Priority Waiver)
  * Info Blue: `#2563EB` (Informational chips, OTS ready indicators, Calendar/Discord sync)

## 2. League White-Label Rules
Custom `--league-accent` variables MUST be clamped to WCAG AA 4.5:1 contrast against `#0B0D12` and `#FFFFFF`, and restricted ONLY to:
1. Header Banner bottom border stripe (3px height).
2. Left-Rail navigation active indicator bar.
3. Playoff bracket connector lines.

## 3. Strict Prohibitions (Anti-"Vibecode" Rules)
* NO purple/pink/cyan mesh gradients or decorative blur glows.
* NO `backdrop-blur` glassmorphism layers on data tables, draft boards, or match cards.
* NO heavy drop-shadows (`shadow-xl` and `shadow-2xl` are banned). Panels use crisp 1px borders.
* NO large corner radii: Buttons/inputs/badges use `4px` (`rounded-sm`); panels/cards/modals use `6px` (`rounded-md`). Circular `rounded-full` is ONLY for user avatars.
* NO consumer emojis in headers or buttons (use `lucide-react` icons exclusively).
* NO bouncing/spring hover physics. Use `transition-colors duration-150 ease-out`.

## 4. Typography, Media & Mobile
* Headers: `Barlow Condensed` (Uppercase, tracking-wide). Body/Chrome: `Inter`. Numbers/Timers/Stats: `JetBrains Mono` with `tabular-nums`.
* Load Pokémon sprites strictly from `NEXT_PUBLIC_SPRITE_CDN_BASE_URL` with `object-contain` and render the persistent fair-use disclaimer footer.
* Mobile (`< 768px`): Fixed 4-tab bottom dock (`Draft`, `Match`, `Roster`, `Alerts`), `44x44px` minimum tap targets, zero horizontal overflow.

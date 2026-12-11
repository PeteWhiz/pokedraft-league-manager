# PokeDraft League Manager (PDLM)

Full-stack competitive Pokémon VGC draft league management platform built with Next.js, Supabase, and Discord Interactions.

- **Live Production App:** https://pokedraft-league-manager.vercel.app
- **Supported Locales:** English (`/en`) and Português do Brasil (`/pt-BR`)

## Core Features

- **Draft Engine & Pool Management:** Point-cap and tiered draft rooms with real-time roster validation, species-clause checks, and regulation-specific legality enforcement (including Regulation Set M-D and quarantined mechanics controls).
- **Platform Admin Format Registry:** Authenticated Platform Administrators (`profiles.is_platform_admin = TRUE`) can manage competitive formats, rulesets, and quarantined mechanics under `/[locale]/admin/format-registry`.
- **Dual-Provider Authentication:** PKCE OAuth sign-in and account linking via Google and Discord backed by Supabase Auth and Row-Level Security (RLS).
- **Discord Bot & Interactions:** Ed25519-verified webhook endpoint (`/api/discord/interactions`) and Supabase Edge Functions for league notifications and slash commands.

## Tech Stack

- **Frontend:** Next.js (App Router), React, TypeScript, Tailwind CSS, `next-intl`
- **Backend & Auth:** Supabase (PostgreSQL, Auth, RLS, Edge Functions)
- **Integrations:** Google OAuth 2.0, Discord OAuth2 & Interactions API
- **Hosting:** Vercel

## Local Development Setup

1. **Clone the repository and install dependencies:**
   ```bash
   git clone [https://github.com/PeteWhiz/pokedraft-league-manager.git](https://github.com/PeteWhiz/pokedraft-league-manager.git)
   cd pokedraft-league-manager
   npm install
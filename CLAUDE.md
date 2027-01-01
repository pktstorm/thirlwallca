# Thirlwall.ca - Family Ancestry Website

## Project Overview
A private, invite-only ancestry website for the Thirlwall family. Features an interactive family tree, migration map, life stories, collaborative genealogy tools, and immersive heritage exploration. Built for users of all ages and technical abilities.

## Tech Stack
- **Frontend**: React 19, TypeScript, Vite, Yarn v4 (`node_modules` linker, not PnP), Tailwind v4, shadcn/ui, TanStack Router + Query, Zustand, MapLibre GL, React Flow, sonner (messages), date-fns, Lucide Icons
- **Backend**: FastAPI, Python 3.12+, Poetry, SQLAlchemy 2.0 async, Alembic, Pydantic v2, boto3
- **Database**: PostgreSQL 18 everywhere: on EC2 in production, in CI, and locally via Docker Compose
- **Infrastructure**: Terraform (modular), AWS (Cognito, S3, CloudFront, EC2, Route53, SES, ACM)
- **Fonts**: Roboto (primary UI), Newsreader (serif for stories)

## Project Structure
```
frontend/          React SPA (Vite, file-based routing)
  src/
    routes/        TanStack Router file-based routes
    components/    Reusable UI components (tree/, map/, person/, layout/, etc.)
    stores/        Zustand state stores (auth, tree, map, ui)
    types/         TypeScript type definitions
    lib/           Utilities, API client, constants, historical context data
backend/           FastAPI app (Poetry)
  app/
    domain/        SQLAlchemy models + enums
    http/handlers/ FastAPI route handlers (one file per resource)
    http/schemas/  Pydantic request/response schemas
    services/      Business logic (audit, email, geocoding, etc.)
    auth/          Cognito JWT validation + RBAC
    middleware/    CORS, error capture
  alembic/         Database migrations
terraform/         Infrastructure as Code (modular)
  modules/         auth, cdn, compute, email, network, ssl, storage
  environments/    production
ops/backup/        Nightly database backup and restore scripts for the server
docker/            Docker Compose for local PostgreSQL
```

## Development Commands
- `make setup` - Install all dependencies
- `make dev` - Start frontend + backend concurrently
- `make dev-fe` / `make dev-be` - Start individually
- `make db-up` / `make db-down` - Docker Compose PostgreSQL
- `make db-migrate` - Run Alembic migrations
- `make db-revision MSG="..."` - Create new migration
- `make lint` / `make typecheck` / `make test` - Quality checks
- `make test-e2e` - Browser tests against the built site and real API (`thirlwall_e2e` database)
- `make audit` - Known vulnerabilities in dependencies
- `make backup-status` - Are the database and photos really backed up? Setup and restore steps are in `docs/backups.md`
- `make deploy` - Deploy both frontend and backend
- `make deploy-fe` / `make deploy-be` - Deploy individually
- `make logs` - Tail production API logs
- `make ssh` - SSH into production EC2
- `make ses-status` - Explain why SES is or isn't delivering (sandbox, DNS, DKIM, bounces)
- `make ses-test TO=you@example.com` - Send a test email

## Key Conventions
- Never name a database column "metadata" — reserved in PostgreSQL
- All database changes via Alembic migrations (use raw SQL with IF NOT EXISTS for idempotency)
- Use Makefiles for consistent commands
- CI (`.github/workflows/`): `ci.yml` runs lint, types, tests, migrations, browser tests and Terraform checks; `security.yml` runs the dependency audit and CodeQL. Actions are pinned to commit SHAs. Deploys are manual
- ESLint allows a fixed number of `any` warnings (`--max-warnings` in `package.json`); lower it as they are fixed, never raise it
- Frontend uses file-based routing with TanStack Router. Each page is its own file for the browser to load; give new pages a title in `lib/pageTitle.ts`
- Saving anything refreshes everything on screen, and a failed mutation shows the API's message: both happen in `lib/queryClient.ts`, so pages don't list what to invalidate. Set `meta: { showsError: true }` when a page shows the error itself
- Loaders used by more than one page live with their query key in `lib/personQueries.ts`
- Use `LoadState` for "loading" and "couldn't load", never an endless spinner. Dates go through `lib/dates.ts`; `new Date("1946-01-01")` is the day before in Canada
- Text is never smaller than `text-xs` (12px; ESLint checks). Grey text is `text-sage-400` or darker, never `sage-300`; `e2e/a11y.spec.ts` checks contrast, names for screen readers and fit on a phone for every page, so add new pages there
- Most people use their phones. Pages fill the screen with `min-h-page` or `h-page` (never `h-screen`): both leave room for the phone's bottom bar, whose height is `--bar` in `index.css`. Anything pinned to the bottom of the window sits above `--bar`. `short:` is for a phone on its side
- `index.css` makes buttons and boxes big enough for fingers and stops iPhones zooming in, so don't undo it with a smaller `min-h`. Two or more columns in a form start at `sm:`. A row of filters is `FilterChips`; a title that may be long is `GrowingInput`
- `e2e/phone.spec.ts` opens every page and window as a real phone, upright and on its side, with a big family: nothing may run off the side, hide behind something else, or be under 40px to tap. Add new pages and windows there
- Icon-only buttons need an `aria-label`. Hide things until hover only with `pointer-fine:`, so touch screens still show them
- Windows over the page use `components/ui/modal.tsx` (pass `dirty` when something typed would be lost). Ask before deleting with `await confirm({...})` from `components/ui/confirm.tsx`. Wrap pages only editors can use in `EditorsOnly`
- Forms on a page of their own call `useUnsavedWarning(dirty)`, load with `gcTime: 0`, and mount keyed by id once loaded. Show an error page only when there is no data (`!person`), not on `isError`: a failed refresh keeps the old data
- Life stories are written with TipTap (`components/story/StoryTextEditor.tsx`) and shown with `StoryContent`. Older ones are stored in other shapes, so always read them with `toDocument()` from `lib/storyContent.ts`
- Backend follows: domain/models → http/handlers/ → services/
- API endpoints prefixed with `/api/v1/`
- Auth via Cognito JWT in Authorization header; DB role is source of truth (not Cognito claim)
- Signup flow: request-access → admin approval OR signup code → onboard (set password)
- Signup codes are made by the server, never typed in, and can only create viewers or editors
- Viewers can link themselves to one person; an admin can undo it in Admin > Users
- Accounts are made at first sign-in (`make invite-user` relies on it), except for someone an admin deleted: `auth/cognito.py` checks the audit log. Signing up can only make viewers or editors, and a password link never changes who you are linked to
- Setup links: every create/reset password email goes through `services/setup_link_service.py`; always show the admin whether the email was really sent
- Access control: every router in `app/main.py` is mounted with a policy from `auth/rbac.py`; only health, auth and signup are public. `tests/test_access_control.py` fails if a route is left open. Take authorship from `current_user`, never from the request body
- Audit logging is automatic: `services/change_log.py` records every created, changed or deleted row. Call `log_audit()` only for things it can't see, or for people, users and signup codes, which it leaves to their handlers
- Always `Depends(get_db, scope="function")`, so the save is committed before the answer is sent (a test checks this)
- CloudFront passes the API's errors through unchanged, 403 and 404 included, so give each one a message people can read
- `components/media/MediaView.tsx` shows any kind of file: picture, film, recording or document
- Files: `services/storage.py` decides what may be uploaded and what it is called. Never trust a key, type or bucket from the browser, and delete files as a background task after the row is gone. `unused_keys()` finds files through column names, so end new ones in `s3_key`, `image_url` or `photo_url`
- Photos: `services/media_access.py` sends signed cookies with `GET /auth/me`, and CloudFront refuses photos without them (`docs/security.md`). Pages under `_authenticated` wait for that answer
- The Content-Security-Policy is in `terraform/modules/cdn/headers.json`; the browser tests run under it. No inline scripts and none from other sites
- Calls to AWS are blocking: wrap them in `asyncio.to_thread`
- Error capture middleware stores 500s in error_logs table
- Use `values_callable=lambda e: [m.value for m in e]` on Enum columns for PostgreSQL compatibility

## Color Palette
- Primary: `#30e86e`, Primary-dark: `#1a5c30`, Primary-darker: `#112116`
- Sage scale: 50 `#f4f7f5` → 800 `#3d5244`; 400–600 turn light in dark mode (`index.css`)
- Earth: 800 `#3a3228`, 900 `#241f19`
- Parchment: `#fdfbf7`
- Dark mode: surface `#1a2e20`, card `#1f3527`, border `rgba(48,232,110,0.15)`

## User Roles
- **Admin**: Full access, manage users, approve signups, create signup codes, view audit logs + errors
- **Editor**: Add/remove people, edit properties, add media/stories/memories/traditions
- **Viewer**: Read-only + edit own profile + add comments + share memories

## Pages
| Route | Description | Auth |
|-------|-------------|------|
| `/home` | Dashboard: stats, on-this-day, role-based panels, activity | All |
| `/tree` | Goes to your own place in the tree, or a "find yourself" start page if not linked | All |
| `/tree/:id` | Family tree: one person at the centre, tap a relative to step to them; life panel; walk back in time | All |
| `/tree/everyone` | Whole family, one generation per row | All |
| `/chart` | Classic pan/zoom chart (couple nodes, semantic zoom, branch/full) | All |
| `/map` | Migration map (ancestor trails, timeline playback, generation colors) | All |
| `/search` | Person search with relationship + quick stats | All |
| `/person/:id` | Profile (tabs: overview, story & timeline, gallery, details) | All |
| `/person/:id/story` | Life story + timeline + discussion | All |
| `/person/:id/story-edit` | Story editor | Editor+ |
| `/related` | "How Are We Related?" path finder | All |
| `/stats` | Family statistics (names, lifespans, geography) | All |
| `/calendar` | Anniversary/memorial calendar (month grid) | All |
| `/questions` | "Ask the Family" Q&A board | All |
| `/research` | Collaborative research notes | All |
| `/traditions` | Family recipes & traditions | All |
| `/settings` | Password change | All |
| `/admin` | Users, signup codes, errors, audit logs | Admin |
| `/login` | Login (show/hide password) | Public |
| `/request-access` | Signup request (optional signup code) | Public |
| `/onboard` | Password setup after approval | Public |
| `/setup-link` | Ask for a new create/reset password link | Public |

## Key Features
- **Person-centred tree** (`components/family/`, logic in `lib/family.ts`): loads `GET /tree` once and works out relatives, kinship names and generations in the browser
- **Couple-centric tree nodes** with semantic zoom (bird's eye, overview, detail)
- **Family-unit layout algorithm** (replaces ELK) grouping couples + children
- **Ancestor trail** on map with generation-colored paths
- **Life path visualization** — animated map journey per person
- **Progressive disclosure** — expand tree on demand
- **Historical context overlays** — monarch + world events on birth dates
- **Smart relationship suggestions** when adding new people
- **Signup codes** for instant registration without admin approval
- **Mobile bottom navigation** bar with responsive layout
- **Audit logging** on all mutations
- **Error tracking** — 500s captured in DB, visible in admin console

## Database Tables (30+)
Core: users, persons, relationships, locations, migrations, person_residences, person_alternate_names
Content: media, media_persons, stories, story_persons, comments, comment_likes, timeline_events
Social: memories, family_questions, family_answers, family_traditions, family_tradition_persons
Genealogy: historical_records, person_photo_tags, photo_comparisons, research_notes
Gamification: family_challenges, challenge_progress
Auth: signup_requests, onboard_tokens, signup_codes
System: audit_logs, error_logs

# Picsail

Picsail is a self-hosted image library. Upload JPEG, PNG, GIF, or WebP images,
share public links, and manage your files in the workspace. Administrators can
review and delete files across users.

The app uses TanStack Start, oRPC, Better Auth, PostgreSQL, and S3-compatible
object storage. Public image URLs support ordered still-image transformations;
animated GIFs are served as originals.

The light/dark toggle follows the system theme until a preference is selected.
The selection is saved in a browser cookie and shared across tabs.
In the workspace, the account menu provides the theme toggle and sign-out.
The application version comes from `package.json` and is shown in the workspace sidebar.

## Local development

1. Install Bun 1.5 and the project dependencies with `bun install`.
2. Copy `.env.example` to `.env` and set `BETTER_AUTH_SECRET` to a
   generated secret (`bun run auth:secret`). The example database and storage
   settings match the development Compose services; do not use their credentials
   in production.
3. Start PostgreSQL and RustFS with `bun run dev:docker:up`.
4. Start the app with `bun run dev` and open <http://localhost:3000/>. Database
   migrations and bucket initialization complete before the development server
   starts. Startup logs report their progress; a failure prevents the server from
   starting. Vite's internal restarts do not repeat initialization; stop and
   start `bun run dev` again to run it after changing the database or S3 settings.

On the development sign-in page, use **Quick login as** to sign in as an
existing account. It is available only from localhost and does not create a
helper account. The picker and its `dev.*` oRPC procedures are excluded from builds.
Development-only modules use the `.dev.ts`, `.dev.tsx` or `.dev.rpc.ts` suffix, export a default
value, and must be used behind an `import.meta.env.PICSAIL_DEV` guard. The
guard is false for every build, including builds using development settings.
Earlier versions may have created `dev-admin@example.test` with a known
password. If that account exists, verify its ownership and remove or secure it.

Uploads require an account. RustFS stores originals and cached variants; the
bucket and cache expiration policy are initialized by the application.
`MAX_UPLOAD_BYTES` and the `IMAGE_CACHE_*` environment variables control the
upload and cache limits. See `.env.example` for the available settings.

## API

The oRPC procedures provide the typed application API and an OpenAPI interface.
With the app running, visit <http://localhost:3000/api/docs> for the API
reference or <http://localhost:3000/api/openapi.json> for its schema.
Public files are served under `/f/{id}.{extension}`; resized variants use
`/f/{dimensions}/{id}.{extension}`.

For still images, add up to 16 transformation segments before the filename.
They execute from left to right:

- `800`, `800x600`, or `x600` resize within those dimensions (maximum 4096 per axis).
- `fit` immediately after a resize crops it to fill the requested dimensions,
  for example `/f/800x600/fit/{id}.jpg`.
- `left`, `right`, and `upside` rotate 90 degrees counterclockwise, 90 degrees
  clockwise, and 180 degrees respectively.

The filename extension selects the output format: `.jpg` (or `.jpeg`), `.png`,
`.webp`, or `.avif`. For example, `/f/800x600/fit/right/{id}.webp` resizes,
crops and rotates the image, then serves it as WebP. Requesting the original
format without transformations returns the original bytes.

Deletion requires a signed-in owner or administrator. Public image links can
be accessed without signing in.

## Production

Build the Bun server and container image with:

```sh
bun run build
bun run start
docker build -f deployment/Dockerfile -t picsail .
```

The standalone server loads the project-root `.env` (without Bun's
`.env.production` cascade), runs `.drizzle` migrations, ensures the S3 bucket
and cache lifecycle rule exist, then listens on `PORT` with `Bun.serve`. Idle
timeouts are disabled so uploads and image work are not cut off. Request bodies
are capped at `MAX_UPLOAD_BYTES` plus a small multipart overhead. It indexes
static assets at startup, preloading non-empty files up to 5 MiB and serving
larger files on demand. A Vite-like per-file preload table is logged by default;
set `ASSET_PRELOAD_VERBOSE_LOGGING=false` to silence it. Restart it after
changing assets. For Docker, pass
production settings at runtime with an environment file:

```sh
docker run --env-file /path/to/picsail.env -p 3000:3000 picsail
```

The image runs as a non-root user. Configure
`DATABASE_URL`, `BASE_URL`, `BETTER_AUTH_SECRET`, and the S3 settings for services
reachable from the container. `ADMIN_EMAILS` is a comma-separated list of
existing account email addresses to grant the admin role at startup.

## Checks

Bun provides lint, format, and typecheck as built-in commands (no `package.json`
wrappers). From the project root:

```sh
bun fmt --check
bun lint
bun check
bun test
bun run build
```

Vite remains the build and development integration required by TanStack Start.
Run `bun test --isolate` for per-file isolation, especially when adding tests
that mix browser and server modules. To enable the staged checks on commit, run
`git config core.hooksPath .githooks` in your checkout.

VS Code's **Run Task** menu includes Bun format and lint tasks. Format-on-save
and live lint diagnostics use the recommended Oxc extension and the same Oxc
config files; they do not run Bun. Oxc's TypeScript configs require Node.js
22.18+ or 24+.

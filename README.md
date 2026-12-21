# Picsail

Self-hosted image library: upload JPEG, PNG, GIF, or WebP, browse a workspace, share public links. Admins can manage files across users.

Stack: Vite+ (TanStack Start), oRPC, Better Auth, PostgreSQL, S3-compatible storage (Sharp for still-image variants). Animated GIFs are always served as originals.

## Development

```sh
vp install
cp .env.example .env   # set BETTER_AUTH_SECRET (`vp run auth:secret`)
vp run dev:docker:up   # Postgres + RustFS; credentials match .env.example
vp dev                 # http://localhost:3000/
```

Dev startup runs migrations and ensures the S3 bucket before Vite listens. Failures abort boot. Vite HMR restarts do not re-run that init — restart `vp dev` after DB or S3 changes.

Uploads need an account. Limits and cache policy come from `MAX_UPLOAD_BYTES` and `IMAGE_CACHE_*` (see `.env.example`). Do not reuse Compose credentials in production.

On the localhost sign-in page, **Quick login as** signs in as an existing user. It is omitted from production builds (`.dev.ts` / `.dev.rpc.ts` modules behind `import.meta.env.PICSAIL_DEV`).

## Public files and API

- OpenAPI: http://localhost:3000/api/docs · schema at `/api/openapi.json`
- Original: `/f/{id}.{ext}`
- Transformed: `/f/{transforms…}/{id}.{ext}`

Still images accept up to 16 transform segments, applied left to right:

- `800`, `800x600`, `x600` — resize within bounds (max 4096 per axis)
- `fit` right after a resize — cover/crop to those dimensions
- `left` / `right` / `upside` — rotate 90° CCW, 90° CW, or 180°

The filename extension is the output format: `.jpg` / `.jpeg`, `.png`, `.webp`, `.avif`. Example: `/f/800x600/fit/right/{id}.webp`.

No auth required to read public links. Delete requires the owner or an admin.

## Production

```sh
vp build
vp run start
docker build -f deployment/Dockerfile -t picsail .
docker run --env-file /path/to/picsail.env -p 3000:3000 picsail
```

`start` loads the project `.env` when present, migrates `.drizzle`, ensures the bucket and image-cache lifecycle rule, then serves with srvx on `PORT`. Request bodies are capped at `MAX_UPLOAD_BYTES` (plus a small multipart overhead). Static assets under `dist/client` are indexed at boot (preload ≤ 5 MiB; set `ASSET_PRELOAD_VERBOSE_LOGGING=false` to quiet the table).

Required at runtime: `DATABASE_URL`, `BASE_URL`, `BETTER_AUTH_SECRET`, and the `S3_*` settings for services reachable from the process. `ADMIN_EMAILS` is a comma-separated list of existing accounts promoted to admin on startup. The image is distroless and runs as non-root.

## Checks

```sh
vp check
vp test
vp build
```

Commit hook: `git config core.hooksPath .vite-hooks`.

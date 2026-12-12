# Deployment

## Flask model API

Keep `best.pt` beside `web.py`. Install the Python dependencies with:

```powershell
python -m pip install -r requirements.txt
```

For production, run Flask through Gunicorn on a Linux host:

```sh
gunicorn --workers 1 --bind "0.0.0.0:${PORT:-5000}" web:app
```

Use **one Gunicorn worker**. Video jobs and their single-worker executor are held in process memory; multiple Gunicorn workers would have separate job registries and queues.

The checked-in startup command uses Gunicorn's default worker timeout. Video inference runs in the app's single background executor, while the HTTP request only queues work; leave the Gunicorn timeout at its default unless hosting measurements show a need to change it. The model loads once during worker startup from `best.pt` beside `web.py`.

### Flask environment variables

The app reads these optional settings from its process environment; it does not automatically load `.env` files. `.env.example` lists local defaults and is documentation only.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | Local `python web.py` port; the Gunicorn command binds to the host-provided port. |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated browser origins, with no URL paths. |
| `DETECT_FPS` | `5` | Video detection sampling rate, from `0.1` to `60`. |
| `MAX_PHOTO_MB` | `10` | Maximum size of one photo. |
| `MAX_PHOTOS` | `10` | Maximum photos in one request. |
| `MAX_TOTAL_PHOTO_MB` | `60` | Combined photo-request size limit. |
| `MAX_VIDEO_MB` | `100` | Maximum video size. |
| `MAX_VIDEO_SECONDS` | `60` | Maximum video duration. |
| `MAX_PENDING_VIDEO_JOBS` | `3` | Maximum queued or processing jobs. |
| `VIDEO_JOB_RETENTION_SECONDS` | `3600` | How long completed job data is retained. |
| `VIDEO_JOB_DIR` | OS temporary directory plus `kopal-kopal-video-jobs` | Optional job-storage root; set to a writable persistent mount in production. |

Set `CORS_ORIGINS` to the exact browser origin(s) that host the frontend, without paths:

```text
CORS_ORIGINS=<actual-frontend-origin>
```

Set `VIDEO_JOB_DIR` to a writable persistent mount if completed job reports and videos must survive a host restart:

```text
VIDEO_JOB_DIR=/var/lib/kopal-kopal/video-jobs
```

The directory stores uploaded inputs temporarily, completed annotated videos, and job manifests. Ensure the API process can write to it and that the volume has enough capacity for retained jobs. `VIDEO_JOB_RETENTION_SECONDS` controls retention cleanup. Inputs and partial outputs are removed after processing; completed reports and videos are restored after restart. A queued or in-progress job is marked failed on restart rather than resumed.

Configure these values in the deployment platform's environment settings rather than committing production values. `CORS_ORIGINS` is not authentication; protect a publicly reachable inference API with suitable access control and request/rate limits at the hosting or proxy layer.

## Next.js frontend

Configure the Flask API endpoint in the site's connection dialog. Use the Flask `/analyze` endpoint, or `/analyze-video` for video-only integrations. The browser stores this endpoint locally; the Flask service must allow the exact frontend origin through `CORS_ORIGINS`. A public frontend cannot reach a Flask service bound only to `localhost`.

Install frontend dependencies with the repository's declared package manager (`pnpm`) and run `pnpm build`. This builds a preview static export in `dist/`; it is safe to run without a production origin and marks the preview non-indexable.

### Production origin

The production frontend needs its actual public origin to generate canonical URLs and a sitemap. Do not guess or commit this value. The preferred setting is `ENTER_SITE_ORIGIN` in the frontend host's build-time environment settings, with the scheme and hostname only (no path). The host may inject this automatically; verify the value before publishing.

If the site has a stable origin that should be used outside the host environment, `site.origin` in `seo.config.json` is the supported fallback. Leave it unset until the real origin is known. An indexable production build intentionally stops before compilation if neither source provides an origin.

`pnpm seo:verify` uses a reserved `.invalid` verification origin for local checks; it is not a production URL and must never be published as one. `pnpm seo:check` checks the most recent build artifact.

### Social preview image

`public/og-kopal-kopal.jpg` is a 1200×630 crop of the existing public sidewalk sample photo `public/samples/field-audit-01.jpg`; it contains no added branding or claims. Its path and dimensions are configured in `seo.config.json`. Replace it only with an approved project image, keep the configured dimensions accurate, and rerun `pnpm build` and `pnpm seo:check` after any replacement.

The restored `enter/` integration source is present in this repository. Do not remove it: the Next.js wrapper, build scripts, SEO checks, and preview instrumentation depend on it.

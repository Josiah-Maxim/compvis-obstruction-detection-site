# Kopal Kopal

Kopal Kopal is a sidewalk and public-space obstruction analysis application. The Next.js site provides photo-batch and video workflows; the Flask API runs the existing Ultralytics YOLO model and returns detections for review. Model output is a candidate for human verification, not a confirmed obstruction finding.

## Repository map

- `web.py`, `requirements.txt`, and `best.pt` — Flask API, Python dependencies, and model weights. The weights file must remain beside `web.py`.
- `src/app/` — Next.js routes and page layouts.
- `src/components/audit/` — photo and video analysis interface.
- `src/components/measurement/`, `src/components/ui/`, and `src/hooks/` — shared interface components and hooks.
- `src/lib/audit/` — upload validation, detection normalization, reporting, export, and video API clients.
- `src/seo/` and `src/i18n/` — site metadata, routing, and language configuration.
- `enter/` and `src/enter/` — restored Enter build, SEO, preview, and instrumentation integration; required by the Next.js configuration.
- `public/` — static site files and sample photos. `src/assets/fonts/` contains local font files; the active font loader currently uses `next/font/google` in `src/lib/fonts.ts`.
- `scripts/` — cross-platform wrappers for the Enter build, SEO verification, and frontend tests.
- `tests/` — backend tests; the frontend uses Node's built-in test runner for `*.test.mjs` files under `src/` and `enter/`.
- `DEPLOYMENT.md` — Flask/Gunicorn deployment, persistent video-job storage, CORS, and frontend origin guidance.

## Local development

### Python API (PowerShell)

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python web.py
```

The local API binds to `127.0.0.1` on port `5000` by default. Configure the API endpoint in the frontend connection dialog. `CORS_ORIGINS` controls which browser origins may call the API.

### Frontend

Use the repository's declared package manager and lockfile:

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

The development server uses port `3000`. `pnpm build` creates a preview export in `dist/`; production builds require the real public origin to be supplied by the deployment platform as described in `DEPLOYMENT.md`.

Important backend environment variables and their defaults are listed in `.env.example` and `DEPLOYMENT.md`: `CORS_ORIGINS`, `DETECT_FPS`, image/video upload limits, `VIDEO_JOB_RETENTION_SECONDS`, and `VIDEO_JOB_DIR`. The app reads process environment variables; it does not automatically load `.env` files. Use a persistent mounted `VIDEO_JOB_DIR` in production if job reports and annotated videos must survive restarts.

## Checks

```powershell
pnpm test
pnpm typecheck
pnpm lint
pnpm build
pnpm seo:check
python -m unittest discover -s tests -p "test*.py" -v
```

Run `pnpm seo:check` after a build. See `DEPLOYMENT.md` before configuring or publishing a production deployment.

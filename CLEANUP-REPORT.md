# Kopal Kopal Cleanup Work Report

**Date:** 2026-12-12
**Scope:** Cleanup work completed before the request to stop and prepare this report. Nothing was committed or deployed.

## Summary

- The worktree was already dirty before this cleanup round. Existing user changes, the restored Enter integration, model code, and application features were preserved.
- Confirmed `-p/` was an empty directory with no repository references and removed it.
- Repaired the social preview and favicon using crops from the existing public sidewalk sample photo, without adding a logo, text, or new brand identity.
- Removed malformed, confirmed-unused HTML files whose extensions claimed they were images.
- Removed nine unused direct JavaScript dependencies and updated both tracked lockfiles.
- Added the directly imported `numpy` dependency to Python requirements and corrected environment/deployment documentation.
- No production origin or analytics credentials were added. `enter.ga4.json` remains uninstalled with null measurement ID and hostname.

## Assets and directory cleanup

The six files inspected under `public/` contained saved HTML pages, not image data. Git history had only the original invalid blobs, so no correct original image could be recovered.

| Asset | Finding and action |
| --- | --- |
| `public/og-kopal-kopal.jpg` | Replaced the HTML with a 1200×630 JPEG crop of the already-used `public/samples/field-audit-01.jpg`. Configured it as the site social image with exact dimensions. |
| `public/favicon.ico` | Replaced the HTML with a valid multi-size ICO (16, 32, 48, and 64 px), cropped from the existing sample photo. Added the favicon metadata to both the root and localized layouts; inspection showed the root route previously emitted no favicon link. |
| `public/favicon.svg` | Invalid HTML and not referenced by application code; deleted. |
| `public/placeholder.svg` | Invalid HTML and not referenced by application code; deleted. |
| `public/samples/audit_1120_curb.jpg` | Invalid HTML and not used as a sample image URL; deleted. Updated the sample report filename to match the actual `field-audit-01.jpg` URL. |
| `public/samples/audit_1121_vendor_row.jpg` | Invalid HTML and not used as a sample image URL; deleted. Updated the sample report filename to match the actual `field-audit-02.jpg` URL. |

The two valid field-audit photos remain unchanged. The social image is an illustrative, already-public obstruction photo; it contains no added branding or unsupported claims.

## Dependencies and configuration

Removed these confirmed-unreferenced direct packages: `@fontsource/ibm-plex-mono`, `@fontsource/ibm-plex-sans`, `@fontsource/space-grotesk`, `@hookform/resolvers`, `@radix-ui/react-toast`, `@supabase/supabase-js`, `@tanstack/react-query`, `framer-motion`, and `@tailwindcss/typography`. The active fonts use `next/font/google`; Tailwind does not configure the typography plugin; no source or tooling imports the other removed packages.

Updated `pnpm-lock.yaml` and `package-lock.json`; no dependency upgrades were requested. Kept `rclone.js` because OpenNext uses it, `@babel/core` because the Next/ESLint dependency graph uses it, and `date-fns` because `react-day-picker` depends on it. Kept the local font files and their licenses as source assets even though the current loader does not import them.

Added `numpy` to `requirements.txt` because `web.py` imports it directly. The Python import check and backend tests passed with the existing environment.

Removed the unreferenced custom `pInstall` script. Updated `.env.example` with the photo limits and `PORT`; it now documents the optional persistent `VIDEO_JOB_DIR`. `DEPLOYMENT.md` now lists backend variables and defaults, clarifies that the app reads process environment variables rather than loading `.env` files, documents the single Gunicorn worker and default timeout, and explains restart behavior for video jobs.

## Deployment and runtime checks

- `web.py` uses `best.pt` beside itself and creates the configured job root. The runtime import check loaded the model, confirmed the weights path exists, and reported all 26 model classes.
- The deployment command remains `gunicorn --workers 1 --bind "0.0.0.0:${PORT:-5000}" web:app`. The one-worker requirement is retained because the job registry and executor are process-local.
- A persistent `VIDEO_JOB_DIR` is still a production configuration step. Completed job reports/videos can be restored; unfinished jobs are marked failed after restart.
- The production origin remains unset. `pnpm seo:verify` used only `https://verify.enter.invalid`; this is a verification placeholder, not a publishable URL.
- No production deployment, commit, push, model edit, or training-data edit occurred.

## Verification completed

| Check | Result |
| --- | --- |
| `pnpm build` | Passed preview static build. |
| `pnpm seo:verify` | Passed a production-mode build using the reserved `.invalid` verification origin; 0 blockers, 0 errors, 0 warnings. This ran after the final root-layout favicon metadata change and included compilation and TypeScript validation. |
| `pnpm typecheck` | Passed before the final metadata-only root-layout edit; the subsequent `pnpm seo:verify` build also completed TypeScript validation successfully. |
| `pnpm lint` | Passed with 0 errors and 3 existing unused-parameter warnings in measurement files. |
| `pnpm seo:check` | Passed for the preview build with origin unknown; 0 blockers, errors, or warnings. |
| `pnpm test` | 3 passed, 0 failed. |
| Backend unit tests | 4 passed, 0 failed. |
| `pnpm render:check` | Passed. |
| `pnpm artifact:check` | Passed; build facts verified. |
| Static asset checks | Passed: copied ICO/JPEG assets decode correctly; the social image is 1200×630; generated verification HTML references the favicon and absolute social image; deleted malformed files are absent. |
| `git diff --check` | Passed before the final root-layout metadata-only edit; not rerun afterward. |

A Flask Python import/startup check passed and confirmed the model path, class count, and job-directory setup. A separate local HTTP health-server probe was interrupted when the task was redirected; no server remains running, and its empty temporary logs were removed. Next.js build and render checks passed, but a separate `pnpm dev` HTTP startup probe was not run.

## Remaining items

- Provide the real public origin through the frontend host's `ENTER_SITE_ORIGIN` setting, or set `site.origin` in `seo.config.json`, before an indexable production build.
- Configure a writable persistent `VIDEO_JOB_DIR` on the backend host if job artifacts must survive restarts.
- The final cleanup interrupted the last verification pass: run `pnpm lint`, `pnpm typecheck`, and `git diff --check` again if a single post-edit verification snapshot is required.
- Build and SEO verification generated ignored local outputs (`dist/`, `.next/`, Enter artifacts, and SEO reports); they were left in place after the redirect.
- No post-cleanup bundle measurement was taken. The previously verified code-splitting improvement remains in place: 254.07 KiB to 238.49 KiB gzip, a 15.58 KiB reduction.

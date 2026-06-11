---
name: ML training staleness pattern
description: Training cron fires at 05:00 UTC daily but server restarts (common in dev) miss that window. Startup catch-up at T+3min guards against stale weights.
---

## Rule
A startup training catch-up fires 3 minutes after `initializeCronJobs()` runs. It queries `MAX(updated_at)` from `model_coeffs` and triggers `runModelTraining()` if the last run was >24 hours ago.

**Why:** The server restarts frequently during development and gets restarted post-deploy. If the restart happens after 05:00 UTC, the cron misses that day's window entirely. Without the startup catch-up, weights can go weeks without updating (confirmed: 1081 hours stale in June 2026 despite daily crons being registered).

**How to apply:** This is already in place (server/cron-jobs.ts, `initializeCronJobs`, `setTimeout(..., 180_000)`). If training weights ever look stale again, check if this block is still present and the `pool` import is available.

**Minimum sample thresholds (must be met for training to fire):**
- NBA/MLB: 100 samples
- EPL: 80 samples
- NFL/AFL/NHL: 60 samples
- NRL: 30 samples

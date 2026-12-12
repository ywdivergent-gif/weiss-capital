# Weiss Capital (web app)

This repository hosts the Weiss Capital web app and the small job that keeps its market prices fresh.

- **`gh-pages` branch**: the built app, served by GitHub Pages. It contains the app's code only. No account data, balances, positions or transactions are in it; those live on your own devices and in your separate private data repository.
- **`main` branch**: `updater/` (the market-data job and its ticker list) and its workflow.
- **`market-data` branch**: one file, `market.json`, rewritten by the job.

The app's source code is kept privately, not here.

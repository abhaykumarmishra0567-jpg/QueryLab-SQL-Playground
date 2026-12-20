# QueryLab

A local SQLite playground using HTML, CSS, JavaScript and SQL.js (WebAssembly).

- Run SQL, inspect schemas, import CSV and open or download SQLite databases.
- Query history, pagination, CSV export and eight graded SQL exercises.
- Local IndexedDB persistence and installable offline PWA.

## Run

Serve the directory with `python -m http.server 8000`, then open http://localhost:8000. Deploy on GitHub Pages using the main branch and root directory; no build step or external runtime dependency.

## Tests

`node --test tests/engine.test.cjs`

## Notes

SQL dialect is SQLite, not MySQL. The first 1,000 rows of each result are displayed/exported; export the database for all data. Use complete transactions within a single run. Temporary tables and connection settings are not preserved across runs. Failed or timed-out batches restore the last completed snapshot. Browser storage is not encrypted or synced; download database backups. Practice queries are checked against a fresh independent sample database.

Bundled SQL.js 1.13.0 license: `vendor/LICENSE`.

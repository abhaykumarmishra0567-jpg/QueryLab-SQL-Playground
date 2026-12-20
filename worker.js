"use strict";
importScripts("vendor/sql-wasm.js", "engine.js", "data.js");

let SQL, db, checkpoint;
const open = bytes => {
    if (db) db.close();
    db = bytes ? new SQL.Database(new Uint8Array(bytes)) : new SQL.Database();
    db.run("PRAGMA foreign_keys = ON;");
};

function snapshot() {
    // Export closes and reopens the internal SQLite handle, so restore connection settings.
    const bytes = db.export();
    db.run("PRAGMA foreign_keys = ON;");
    checkpoint = bytes;
    return bytes;
}

self.onmessage = async ({ data: m }) => {
    try {
        let result = {};
        const started = performance.now();
        if (m.type === "init") {
            SQL ||= await initSqlJs({ locateFile: file => "vendor/" + file });
            open(m.bytes);
            if (!m.bytes) db.run(seed);
        } else if (m.type === "run") {
            result = QueryEngine.execute(db, m.sql);
            // An export would silently discard an open transaction.
            try { db.run("BEGIN"); } catch {
                throw Error("Finish the transaction with COMMIT or ROLLBACK in the same run.");
            }
            db.run("ROLLBACK");
        } else if (m.type === "csv") {
            result = { imported: QueryEngine.importCSV(db, m.name, m.text) };
        } else if (m.type === "reset") {
            open();
            if (m.demo) db.run(seed);
        } else if (m.type === "restore") {
            open(m.bytes);
            db.exec("SELECT name FROM sqlite_master");
        } else if (m.type === "challenge") {
            const ex = exercises[m.exercise];
            const temp = new SQL.Database();
            try {
                temp.run(seed);
                temp.run("PRAGMA query_only = ON");
                const expected = QueryEngine.execute(temp, ex.answer);
                const actual = QueryEngine.execute(temp, m.sql);
                self.postMessage({ id: m.id, ok: true, passed: QueryEngine.matches(actual, expected, ex.ordered), ...actual, elapsed: performance.now() - started });
            } finally { temp.close(); }
            return;
        }
        const structure = QueryEngine.schema(db);
        const bytes = snapshot();
        self.postMessage({ id: m.id, ok: true, ...result, schema: structure, bytes, elapsed: performance.now() - started });
    } catch (err) {
        // Roll back the entire failed batch, including any earlier statements.
        if (checkpoint && m.type !== "challenge") {
            try { open(checkpoint); } catch {}
        }
        self.postMessage({ id: m.id, ok: false, error: err.message || String(err) });
    }
};

"use strict";

const QueryEngine = (() => {
    const quote = name => '"' + String(name).replaceAll('"', '""') + '"';

    function parseCSV(text) {
        text = text.replace(/^\uFEFF/, "");
        const rows = [];
        let row = [], value = "", quoted = false, closed = false;
        const field = () => { row.push(value); value = ""; closed = false; };
        const end = () => { field(); rows.push(row); row = []; };
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (quoted) {
                if (ch === '"') {
                    if (text[i + 1] === '"') { value += '"'; i++; }
                    else { quoted = false; closed = true; }
                } else value += ch;
            } else if (ch === ",") field();
            else if (ch === "\n" || ch === "\r") {
                if (ch === "\r" && text[i+1] === "\n") i++;
                end();
            } else if (closed) throw Error("Invalid CSV: unexpected character after closing quote.");
            else if (ch === '"') {
                if (value) throw Error("Invalid CSV: quote inside unquoted field.");
                quoted = true;
            } else value += ch;
        }
        if (quoted) throw Error("Invalid CSV: unterminated quoted field.");
        if (value || row.length || closed) end();
        if (!rows.length) throw Error("CSV is empty.");
        const headers = rows.shift().map(h => h.trim());
        if (headers.some(h => !h) || new Set(headers.map(h => h.toLowerCase())).size !== headers.length)
            throw Error("CSV headers must be nonempty and unique.");
        if (headers.length > 100 || rows.length > 20000) throw Error("CSV limit: 100 columns and 20,000 rows.");
        if (rows.some(r => r.length !== headers.length)) throw Error("Every CSV row must have the same number of columns.");
        return { headers, rows };
    }

    function infer(rows, index) {
        const values = rows.map(r => r[index]).filter(v => v !== "");
        if (!values.length) return "TEXT";
        const integer = /^-?(?:0|[1-9]\d*)$/;
        if (values.every(v => integer.test(v) && Number.isSafeInteger(Number(v)))) return "INTEGER";
        if (values.every(v => /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v) && Number.isFinite(Number(v)) && Math.abs(Number(v)) < 1e15)) return "REAL";
        return "TEXT";
    }

    function importCSV(db, name, text) {
        if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) throw Error("Use a table name with letters, numbers and underscores.");
        const { headers, rows } = parseCSV(text);
        const types = headers.map((_, i) => infer(rows, i));
        db.run("BEGIN");
        let statement;
        try {
            db.run("CREATE TABLE " + quote(name) + " (" + headers.map((h, i) => quote(h) + " " + types[i]).join(", ") + ")");
            statement = db.prepare("INSERT INTO " + quote(name) + " VALUES (" + headers.map(() => "?").join(",") + ")");
            for (const row of rows) statement.run(row.map((v, i) => v === "" ? null : types[i] === "TEXT" ? v : Number(v)));
            statement.free();
            statement = null;
            db.run("COMMIT");
        } catch (err) {
            if (statement) statement.free();
            db.run("ROLLBACK");
            throw err;
        }
        return rows.length;
    }

    function execute(db, sql, limit = 1000) {
        const sets = [];
        const iterator = db.iterateStatements(sql);
        let statements = 0;
        const before = db.exec("SELECT total_changes()")[0].values[0][0];
        try {
            for (const stmt of iterator) {
                if (++statements > 50) throw Error("Run at most 50 SQL statements at a time.");
                const columns = stmt.getColumnNames(), rows = [];
                let count = 0;
                while (stmt.step()) {
                    count++;
                    if (rows.length < limit) rows.push(stmt.get());
                }
                if (columns.length) sets.push({ columns, rows, count });
            }
        } finally {
            // SQL.js frees each statement as the iterator advances.
            // On failure the worker replaces the connection with the previous snapshot.
        }
        const after = db.exec("SELECT total_changes()")[0].values[0][0];
        return { sets, statements, changes: after - before };
    }

    function schema(db) {
        const rows = db.exec("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name")[0]?.values || [];
        return rows.map(([name, type]) => ({
            name, type,
            columns: (db.exec("PRAGMA table_info(" + quote(name) + ")")[0]?.values || []).map(r => ({
                name: r[1], type: r[2] || "ANY", pk: Boolean(r[5])
            }))
        }));
    }

    function csv(columns, rows) {
        const cell = value => {
            if (value == null) return '""';
            let s = value instanceof Uint8Array ? "[BLOB " + value.length + " bytes]" : String(value);
            if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
            return '"' + s.replaceAll('"', '""') + '"';
        };
        return [columns, ...rows].map(row => row.map(cell).join(",")).join("\r\n");
    }

    function matches(actual, expected, ordered) {
        if (actual.sets.length !== 1 || expected.sets.length !== 1) return false;
        const a = actual.sets[0], b = expected.sets[0];
        if (a.count !== b.count || a.columns.length !== b.columns.length || a.rows.length !== a.count) return false;
        const encode = rows => rows.map(row => JSON.stringify(row.map(v => typeof v === "number" ? Number(v.toFixed(8)) : v)));
        const x = encode(a.rows), y = encode(b.rows);
        if (!ordered) { x.sort(); y.sort(); }
        return x.every((v, i) => v === y[i]);
    }

    return { quote, parseCSV, infer, importCSV, execute, schema, csv, matches };
})();

if (typeof module !== "undefined") module.exports = QueryEngine;

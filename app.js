"use strict";

const $ = id => document.getElementById(id);
const storageKey = "querylab:" + new URL(".", location.href).pathname;
let worker, pending, lastBytes, currentSets = [], currentResult = 0, page = 0;
let nextId = 0, history = [], csvText = "", installPrompt, toastTimer;
let ready = false, storageAvailable = true, dbStore;

function node(tag, value, cls) {
    const n = document.createElement(tag);
    if (value != null) n.textContent = value;
    if (cls) n.className = cls;
    return n;
}

function toast(text) {
    $("toast").textContent = text;
    $("toast").style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("toast").style.display = "none", 4000);
}

function status(text, error = false) {
    $("summary").textContent = text;
    $("summary").classList.toggle("error", error);
}

function setBusy(busy) {
    for (const id of ["run", "check", "newDb", "demoDb", "importDb", "exportDb", "importCsv", "refresh"])
        $(id).disabled = busy || !ready;
    $("stop").disabled = !busy || !ready;
    $("connection").textContent = busy ? "Running SQL…" : ready ? "SQLite connected" : "Starting SQLite…";
    $("connectionDot").classList.toggle("ready", ready && !busy);
}

function openStorage() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(storageKey, 1);
        request.onupgradeneeded = () => request.result.createObjectStore("workspace");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function readStorage(key) {
    return new Promise((resolve, reject) => {
        const r = dbStore.transaction("workspace").objectStore("workspace").get(key);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
    });
}

async function store(key, value) {
    if (!storageAvailable) return;
    try {
        await new Promise((resolve, reject) => {
            const tx = dbStore.transaction("workspace", "readwrite");
            tx.objectStore("workspace").put(value, key);
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
        $("saveStatus").textContent = "Saved on this device";
    } catch {
        storageAvailable = false;
        $("saveStatus").textContent = "Not saved — download database";
        toast("Local storage is unavailable. Download the database to keep your changes.");
    }
}

function makeWorker() {
    worker = new Worker("worker.js");
    worker.onmessage = ({ data }) => {
        if (!pending || data.id !== pending.id) return;
        const p = pending; pending = null;
        clearTimeout(p.timer);
        data.ok ? p.resolve(data) : p.reject(Error(data.error));
    };
    worker.onerror = e => {
        if (!pending) return;
        const p = pending; pending = null;
        clearTimeout(p.timer);
        p.reject(Error(e.message || "SQLite worker failed to load."));
    };
}

function request(type, payload = {}) {
    if (pending) return Promise.reject(Error("Another query is running."));
    return new Promise((resolve, reject) => {
        const id = ++nextId;
        pending = { id, resolve, reject, timer: setTimeout(() => {
            if (type === "init") {
                const p = pending; pending = null;
                worker.terminate();
                p.reject(Error("SQLite initialization timed out."));
            } else stop("Query timed out after 15 seconds.");
        }, 15000) };
        worker.postMessage({ id, type, ...payload });
    });
}

async function stop(reason = "Query stopped.") {
    if (!pending) return;
    const p = pending; pending = null;
    clearTimeout(p.timer);
    worker.terminate();
    ready = false;
    p.reject(Error(reason + " Last completed database state restored."));
    try {
        makeWorker();
        const response = await request("init", { bytes: lastBytes });
        ready = true;
        await accept(response);
        status(reason + " Last completed state restored.");
    } catch (e) { status(e.message, true); }
    finally { setBusy(false); }
}

async function accept(response) {
    if (response.bytes) {
        lastBytes = response.bytes;
        await store("database", lastBytes);
    }
    if (response.schema) drawSchema(response.schema);
}

function drawSchema(list) {
    $("schema").replaceChildren();
    $("tableCount").textContent = list.length + (list.length === 1 ? " object" : " objects");
    for (const item of list) {
        const details = node("details"), title = node("summary", item.name);
        const ul = node("ul");
        for (const c of item.columns) {
            const li = node("li");
            li.append(node("span", (c.pk ? "🔑 " : "") + c.name), node("span", c.type));
            ul.append(li);
        }
        const select = node("button", "Preview rows");
        select.onclick = () => {
            $("query").value = "SELECT * FROM " + QueryEngine.quote(item.name) + " LIMIT 100;";
            refreshEditor();
            run();
        };
        details.append(title, ul, select);
        $("schema").append(details);
    }
    if (!list.length) $("schema").append(node("p", "No tables yet. Create one with SQL."));
}

const keywords = new Set(("SELECT FROM WHERE JOIN LEFT RIGHT INNER OUTER CROSS ON AS AND OR NOT NULL IS IN EXISTS BETWEEN LIKE GLOB ORDER BY GROUP HAVING LIMIT OFFSET DISTINCT ASC DESC UNION ALL INTERSECT EXCEPT CASE WHEN THEN ELSE END CREATE TABLE VIEW INDEX DROP ALTER INSERT INTO VALUES UPDATE SET DELETE PRIMARY KEY FOREIGN REFERENCES UNIQUE CHECK DEFAULT BEGIN COMMIT ROLLBACK WITH RECURSIVE OVER PARTITION COUNT SUM AVG MIN MAX ROUND CAST EXPLAIN QUERY PLAN PRAGMA RETURNING DENSE_RANK").split(" "));
const tokenPattern = /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:''|[^'])*(?:'|$)|"(?:""|[^"])*(?:"|$)|`[^`]*(?:`|$)|\[[^\]]*\]|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b|[^]/g;
function tokens(s) { return s.match(tokenPattern) || []; }
function refreshEditor() {
    const q = $("query"), pre = $("highlight");
    const parts = document.createDocumentFragment();
    for (const t of tokens(q.value)) {
        const cls = /^(--|\/\*)/.test(t) ? "comment" : /^['"`\[]/.test(t) ? "string" :
            /^\d/.test(t) ? "numeric" : keywords.has(t.toUpperCase()) ? "keyword" : "";
        parts.append(cls ? node("span", t, cls) : document.createTextNode(t));
    }
    parts.append(document.createTextNode("\n"));
    pre.replaceChildren(parts);
    pre.scrollTop = q.scrollTop; pre.scrollLeft = q.scrollLeft;
    const lines = q.value.slice(0, q.selectionStart).split("\n");
    $("cursor").textContent = "Ln " + lines.length + ", Col " + (lines.at(-1).length + 1);
}
$("query").addEventListener("input", refreshEditor);
$("query").addEventListener("click", refreshEditor);
$("query").addEventListener("keyup", refreshEditor);
$("query").addEventListener("scroll", () => {
    $("highlight").scrollTop = $("query").scrollTop;
    $("highlight").scrollLeft = $("query").scrollLeft;
});
$("query").addEventListener("keydown", e => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); }
    else if (e.key === "Tab") {
        e.preventDefault();
        const q = $("query");
        q.setRangeText("    ", q.selectionStart, q.selectionEnd, "end");
        refreshEditor();
    }
});
$("format").onclick = () => {
    // Only normalize recognized keyword case; never alter quoted strings or comments.
    $("query").value = tokens($("query").value).map(t => keywords.has(t.toUpperCase()) ? t.toUpperCase() : t).join("");
    refreshEditor();
};
$("clear").onclick = () => { $("query").value = ""; refreshEditor(); $("query").focus(); };

function selectedSQL() {
    const q = $("query");
    return (q.value.slice(q.selectionStart, q.selectionEnd).trim() || q.value).trim();
}

function showResults(sets) {
    currentSets = sets; currentResult = 0; page = 0;
    $("resultSelect").replaceChildren(...sets.map((s, i) => new Option("Result " + (i+1) + " · " + s.count + " rows", i)));
    $("resultSelect").hidden = sets.length < 2;
    $("exportCsv").disabled = !sets.length;
    drawTable();
}

function display(v) {
    return v === null ? "NULL" : v instanceof Uint8Array ? "[BLOB " + v.length + " bytes]" : String(v);
}

function drawTable() {
    const wrap = $("tableWrap"), set = currentSets[currentResult];
    wrap.replaceChildren();
    if (!set) {
        wrap.append(node("div", "No result table for this query.", "empty"));
        $("pagination").hidden = true;
        return;
    }
    const table = node("table"), head = node("thead"), header = node("tr");
    header.append(node("th", "#"));
    for (const c of set.columns) header.append(node("th", c));
    head.append(header); table.append(head);
    const body = node("tbody"), start = page * 50;
    set.rows.slice(start, start+50).forEach((r, i) => {
        const tr = node("tr"); tr.append(node("td", start+i+1));
        for (const v of r) {
            const td = node("td", display(v), v === null ? "null" : "");
            td.title = display(v); tr.append(td);
        }
        body.append(tr);
    });
    table.append(body); wrap.append(table);
    if (!set.rows.length) wrap.append(node("div", "No matching rows.", "empty"));
    $("pagination").hidden = set.rows.length <= 50;
    $("pageInfo").textContent = (start+1) + "–" + Math.min(start+50,set.rows.length) + " of " + set.rows.length;
    $("prev").disabled = page === 0;
    $("next").disabled = (page+1)*50 >= set.rows.length;
}
$("resultSelect").onchange = () => { currentResult = +$("resultSelect").value; page = 0; drawTable(); };
$("prev").onclick = () => { page--; drawTable(); };
$("next").onclick = () => { page++; drawTable(); };

function tab(isHistory) {
    $("historyView").hidden = !isHistory;
    $("resultView").hidden = isHistory;
    $("historyTab").classList.toggle("active", isHistory);
    $("resultsTab").classList.toggle("active", !isHistory);
}
$("historyTab").onclick = () => tab(true);
$("resultsTab").onclick = () => tab(false);
function drawHistory() {
    $("history").replaceChildren();
    for (const h of history) {
        const row = node("div", null, "history-item"), block = node("pre", h.sql);
        block.append(node("small", new Date(h.time).toLocaleString() + (h.ok ? " · Completed" : " · Error")));
        const b = node("button", "Reuse");
        b.onclick = () => { $("query").value = h.sql; refreshEditor(); tab(false); $("query").focus(); };
        row.append(block, b); $("history").append(row);
    }
    if (!history.length) $("history").append(node("div", "No queries yet.", "empty"));
}
function record(sql, ok) {
    history.unshift({ sql, time: Date.now(), ok });
    history = history.slice(0, 30);
    drawHistory();
    store("history", history);
}
$("clearHistory").onclick = () => { history = []; drawHistory(); store("history", history); };

async function run(isChallenge = false) {
    if (!ready || pending) return;
    const sql = selectedSQL();
    if (!sql) return toast("Enter a SQL query.");
    if (sql.length > 100000) return toast("Query is too large.");
    tab(false); setBusy(true); status("Executing…"); showResults([]);
    try {
        const response = await request(isChallenge ? "challenge" : "run", { sql, exercise: +$("challenge").value });
        await accept(response);
        showResults(response.sets);
        const rows = response.sets.reduce((n, s) => n + s.count, 0);
        status(response.statements + " statement(s) · " + rows + " result rows · " +
            response.changes + " row changes · " + response.elapsed.toFixed(1) + " ms" +
            (response.sets.some(s => s.count > s.rows.length) ? " · First 1,000 rows per result displayed/exportable" : ""));
        if (isChallenge) $("feedback").textContent = response.passed ? "Correct — well done!" : "Not quite. Check columns, values and required order.";
        record(sql, true);
    } catch (e) { status(e.message, true); record(sql,false); }
    finally { setBusy(false); }
}
$("run").onclick = () => run();
$("check").onclick = () => run(true);
$("stop").onclick = () => stop();

function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = node("a"); a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$("exportCsv").onclick = () => {
    const s = currentSets[currentResult];
    if (s) download("query-result.csv", QueryEngine.csv(s.columns,s.rows), "text/csv;charset=utf-8");
};
$("exportDb").onclick = () => { if (lastBytes) download("workspace.sqlite", lastBytes, "application/vnd.sqlite3"); };

async function operation(type, payload, success) {
    if (!ready || pending) return;
    setBusy(true);
    try {
        const response = await request(type, payload);
        await accept(response);
        showResults([]); tab(false);
        status(typeof success === "function" ? success(response) : success);
    } catch (e) { status(e.message,true); }
    finally { setBusy(false); }
}
$("newDb").onclick = () => {
    if (confirm("Replace this workspace with an empty database? Download a backup first if needed."))
        operation("reset", { demo: false }, "New database created.");
};
$("demoDb").onclick = () => {
    if (confirm("Replace the current database with practice data? Download a backup first if needed."))
        operation("reset", { demo: true }, "Practice database loaded.");
};
$("refresh").onclick = () => operation("run", { sql: "SELECT 1;" }, "Schema refreshed.");
$("importDb").onclick = () => $("dbFile").click();
$("dbFile").onchange = async () => {
    const f = $("dbFile").files[0];
    $("dbFile").value = "";
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) return toast("SQLite file limit is 20 MB.");
    if (confirm("Replace the current database with " + f.name + "?"))
        operation("restore", { bytes: new Uint8Array(await f.arrayBuffer()) }, "Database opened.");
};
$("importCsv").onclick = () => $("csvFile").click();
$("csvFile").onchange = async () => {
    const f = $("csvFile").files[0];
    $("csvFile").value = "";
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return toast("CSV file limit is 5 MB.");
    csvText = await f.text();
    $("csvFilename").textContent = f.name;
    $("csvName").value = f.name.replace(/\.csv$/i, "").replace(/[^A-Za-z0-9_]/g,"_").replace(/^[^A-Za-z_]/,"_").slice(0,64) || "imported_data";
    $("csvDialog").showModal();
};
$("closeCsv").onclick = () => $("csvDialog").close();
$("csvForm").onsubmit = e => {
    e.preventDefault(); $("csvDialog").close();
    operation("csv", { name: $("csvName").value, text: csvText }, r => r.imported + " rows imported.");
    csvText = "";
};

$("challenge").replaceChildren(...exercises.map((ex,i) => new Option(ex.title,i)));
function exercise() {
    const ex = exercises[+$("challenge").value];
    $("level").textContent = ex.level;
    $("prompt").textContent = ex.prompt;
    $("feedback").textContent = "";
}
$("mode").onchange = () => { $("practice").hidden = $("mode").value !== "practice"; exercise(); };
$("challenge").onchange = exercise;
$("hint").onclick = () => { $("feedback").textContent = exercises[+$("challenge").value].hint; };

let theme = "dark";
try { theme = localStorage.getItem(storageKey + ":theme") || "dark"; } catch {}
function setTheme() {
    document.documentElement.dataset.theme = theme;
    $("theme").textContent = theme === "dark" ? "Light mode" : "Dark mode";
}
setTheme();
$("theme").onclick = () => {
    theme = theme === "dark" ? "light" : "dark"; setTheme();
    try { localStorage.setItem(storageKey + ":theme",theme); } catch {}
};
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installPrompt = e; });
$("install").onclick = async () => {
    if (installPrompt) { await installPrompt.prompt(); installPrompt = null; }
    else toast("Open the browser menu and select Install app or Add to Home Screen.");
};
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("./sw.js").catch(console.warn);

async function init() {
    setBusy(true); refreshEditor(); exercise();
    try {
        dbStore = await openStorage();
        lastBytes = await readStorage("database");
        history = await readStorage("history") || [];
        drawHistory();
    } catch {
        storageAvailable = false;
        $("saveStatus").textContent = "Memory only";
    }
    try {
        makeWorker();
        const r = await request("init", { bytes: lastBytes });
        ready = true;
        await accept(r);
        status("Ready. Run the query or browse a table in the schema.");
    } catch (e) {
        status("Could not start SQLite. Open the deployed HTTPS website or use a local HTTP server. " + e.message, true);
    } finally { setBusy(false); }
}
init();

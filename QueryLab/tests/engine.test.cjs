const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const init = require("../vendor/sql-wasm.js");
const E = require("../engine.js"), { seed, exercises } = require("../data.js");
let SQL;
before(async () => { SQL = await init({ locateFile: f => path.join(__dirname, "../vendor", f) }); });
function withDB(fn) {
    const db = new SQL.Database();
    try { db.run(seed); fn(db); } finally { db.close(); }
}
test("SQLite join and aggregation", () => withDB(db => {
    const r = E.execute(db, "SELECT d.name, COUNT(*) FROM employees e JOIN departments d ON e.department_id=d.id GROUP BY d.name ORDER BY d.name");
    assert.deepEqual(r.sets[0].rows, [["Design",2],["Engineering",4],["Finance",2],["Marketing",2]]);
}));
test("multiple statements and DDL", () => withDB(db => {
    const r = E.execute(db,"CREATE TABLE extra (id INTEGER); INSERT INTO extra VALUES (1),(2); SELECT * FROM extra;");
    assert.equal(r.statements,3); assert.equal(r.changes,2); assert.deepEqual(r.sets[0].rows,[[1],[2]]);
}));
test("result limit", () => withDB(db => {
    const r = E.execute(db,"SELECT * FROM employees",3);
    assert.equal(r.sets[0].rows.length,3); assert.equal(r.sets[0].count,10);
}));
test("quoted CSV and type inference", () => withDB(db => {
    E.importCSV(db,"scores",'name,score,code\r\n"One, Two",2,001\r\n"Bob ""B""",3,002');
    assert.deepEqual(E.execute(db,"SELECT * FROM scores").sets[0].rows,[["One, Two",2,"001"],['Bob "B"',3,"002"]]);
}));
test("multiline CSV and malformed input", () => {
    assert.deepEqual(E.parseCSV('a,b\n"one\ntwo",x').rows,[["one\ntwo","x"]]);
    assert.throws(()=>E.parseCSV("a,b\n1"));
    assert.throws(()=>E.parseCSV("a,A\n1,2"));
    assert.throws(()=>E.parseCSV('a\n"bad'));
});
test("database round trip", () => withDB(db => {
    const restored = new SQL.Database(db.export());
    try { assert.equal(restored.exec("SELECT COUNT(*) FROM employees")[0].values[0][0],10); }
    finally { restored.close(); }
}));
test("schema lists column types and primary keys", () => withDB(db => {
    const t=E.schema(db).find(t=>t.name==="employees"); assert.equal(t.columns[0].name,"id"); assert.equal(t.columns[0].pk,true);
}));
test("CSV neutralizes spreadsheet formulas", () => assert.equal(E.csv(["x"],[["=2+2"]]),'"x"\r\n"\'=2+2"'));
for(const ex of exercises) test("exercise: " + ex.title, () => withDB(db => {
    const expected=E.execute(db,ex.answer);
    assert.ok(expected.sets[0].count>0);
    assert.ok(E.matches(expected,expected,ex.ordered));
    assert.equal(E.matches(E.execute(db,"SELECT 999"),expected,ex.ordered),false);
}));
test("worker rollback, incomplete transaction and challenge grading", async () => {
    const vm = require("node:vm"), fs = require("node:fs");
    let response;
    const context = vm.createContext({
        Uint8Array, performance,
        initSqlJs: async () => SQL,
        self: { postMessage: data => response = data }
    });
    context.importScripts = (...files) => {
        for (const file of files) if (!file.startsWith("vendor"))
            vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context);
    };
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../worker.js"), "utf8"), context);
    const send = async data => { await context.self.onmessage({ data }); return response; };
    assert.equal((await send({type:"init"})).ok,true);
    assert.equal((await send({type:"run",sql:"CREATE TABLE doomed(x); SELECT * FROM nowhere;"})).ok,false);
    assert.equal((await send({type:"run",sql:"SELECT name FROM sqlite_master WHERE name='doomed'"})).sets[0].count,0);
    assert.equal((await send({type:"run",sql:"BEGIN; DELETE FROM employees;"})).ok,false);
    assert.equal((await send({type:"run",sql:"SELECT COUNT(*) FROM employees"})).sets[0].rows[0][0],10);
    assert.equal((await send({type:"challenge",exercise:0,sql:"SELECT * FROM employees"})).passed,true);
});

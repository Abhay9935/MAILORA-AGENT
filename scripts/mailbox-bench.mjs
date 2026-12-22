import { DatabaseSync } from "node:sqlite";
import { performance } from "node:perf_hooks";
const db = new DatabaseSync(":memory:");
db.exec(
  "CREATE TABLE records(bucket TEXT,id TEXT,value TEXT,at INTEGER,PRIMARY KEY(bucket,id));CREATE INDEX latest ON records(bucket,at DESC)",
);
const put = db.prepare("INSERT INTO records VALUES('messages',?,?,?)");
const page = db.prepare(
  "SELECT id,value FROM records WHERE bucket='messages' ORDER BY at DESC,id LIMIT 150 OFFSET ?",
);
const category = db.prepare(
  "SELECT value FROM records WHERE bucket='fileCategories' AND id=?",
);
function median(fn) {
  const times = [];
  for (let i = 0; i < 51; i++) {
    const start = performance.now();
    fn();
    times.push(performance.now() - start);
  }
  return times.sort((a, b) => a - b)[25].toFixed(3);
}
let n = 0;
for (const size of [150, 10000, 50000]) {
  db.exec("BEGIN");
  while (n < size) put.run(String(n), "x".repeat(1200), n++);
  db.exec("COMMIT");
  console.log(
    size,
    "messages, first/last page milliseconds",
    median(() => page.all(0)),
    median(() => page.all(size - 150)),
  );
}
console.log(
  "20 attachments, individual vs grouped local reads (ms)",
  median(() => {
    for (let i = 0; i < 20; i++) category.get(String(i));
  }),
  median(() => category.get("0")),
);
db.close();

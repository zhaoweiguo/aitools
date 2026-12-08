import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import { createHistoryStore } from "../history-db.js";
import {
  filterHistoryRecords,
  formatHistoryTime,
  historyOverflow,
  sortHistoryRecords,
} from "../history-utils.js";

function makeStore(name, maxRecords = 30) {
  return createHistoryStore({
    indexedDBFactory: new IDBFactory(),
    dbName: `aitools-test-${name}`,
    maxRecords,
  });
}

function record(id, toolId, updatedAt, title = id) {
  return {
    id,
    toolId,
    title,
    summary: `${title} summary`,
    payload: { value: id },
    createdAt: updatedAt - 10,
    updatedAt,
  };
}

test("saves and lists records per tool in newest-first order", async () => {
  const store = makeStore("ordering");
  await store.save(record("a", "json-view", 100));
  await store.save(record("b", "json-view", 300));
  await store.save(record("c", "markdown-view", 200));

  assert.deepEqual((await store.list("json-view")).map((item) => item.id), ["b", "a"]);
  assert.deepEqual((await store.list("markdown-view")).map((item) => item.id), ["c"]);
  await store.close();
});

test("updates records and removes individual entries", async () => {
  const store = makeStore("update-remove");
  await store.save(record("a", "json-view", 100));
  await store.save(record("a", "json-view", 400, "Updated title"));
  assert.equal((await store.list("json-view"))[0].title, "Updated title");

  await store.remove("a");
  assert.equal((await store.list("json-view")).length, 0);
  await store.close();
});

test("keeps only the configured number of latest records", async () => {
  const store = makeStore("limit", 3);
  for (let index = 1; index <= 5; index += 1) {
    await store.save(record(`r${index}`, "time-view", index * 100));
  }
  assert.deepEqual((await store.list("time-view")).map((item) => item.id), ["r5", "r4", "r3"]);
  await store.close();
});

test("clears only the requested tool history", async () => {
  const store = makeStore("clear");
  await store.save(record("a", "json-view", 100));
  await store.save(record("b", "markdown-view", 200));
  await store.clearTool("json-view");
  assert.equal((await store.list("json-view")).length, 0);
  assert.equal((await store.list("markdown-view")).length, 1);
  await store.close();
});

test("retries opening the database after a transient failure", async () => {
  const factory = new IDBFactory();
  let attempts = 0;
  const flakyFactory = {
    open(name, version) {
      attempts += 1;
      if (attempts === 1) {
        const request = { error: new Error("temporary IndexedDB failure") };
        queueMicrotask(() => request.onerror?.());
        return request;
      }
      return factory.open(name, version);
    },
  };
  const store = createHistoryStore({
    indexedDBFactory: flakyFactory,
    dbName: "aitools-test-retry",
  });

  await assert.rejects(store.list("json-view"), /temporary IndexedDB failure/);
  assert.deepEqual(await store.list("json-view"), []);
  assert.equal(attempts, 2);
  await store.close();
});

test("sorts, trims, filters, and formats history metadata", () => {
  const records = [
    record("old", "json-view", 100, "Config"),
    record("new", "json-view", 300, "API response"),
    record("mid", "json-view", 200, "Draft"),
  ];
  assert.deepEqual(sortHistoryRecords(records).map((item) => item.id), ["new", "mid", "old"]);
  assert.deepEqual(historyOverflow(records, 2).map((item) => item.id), ["old"]);

  const createdLater = {
    ...record("created-later", "json-view", 200, "Later"),
    createdAt: 500,
  };
  const clickedEarlier = {
    ...record("clicked-earlier", "json-view", 900, "Earlier"),
    createdAt: 100,
  };
  assert.deepEqual(
    sortHistoryRecords([clickedEarlier, createdLater]).map((item) => item.id),
    ["created-later", "clicked-earlier"],
  );

  assert.deepEqual(filterHistoryRecords(records, "api").map((item) => item.id), ["new"]);
  assert.equal(formatHistoryTime(299_000, 300_000), "刚刚");
  assert.equal(formatHistoryTime(180_000, 300_000), "2 分钟前");
});

const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

test("resetAtMidnight schedules a one-shot setTimeout instead of recursive setInterval", async (t) => {
  const dataPath = path.resolve(__dirname, "data.js");
  const originalLoad = Module._load;
  const originalSetInterval = global.setInterval;
  const originalSetTimeout = global.setTimeout;

  let getCalls = 0;
  let writeCalls = 0;
  const intervalCalls = [];
  const timeoutCalls = [];

  Module._load = function (request, parent, isMain) {
    if (request === "axios") {
      return {
        default: {
          get: async () => {
            getCalls += 1;
            return { data: { directory_items: [] } };
          },
        },
      };
    }
    if (request === "dotenv") {
      return { config: () => {} };
    }
    if (request === "fs") {
      return {
        writeFile: (_file, _data, _encoding, cb) => {
          writeCalls += 1;
          if (cb) cb(null);
        },
      };
    }
    return originalLoad.apply(this, arguments);
  };

  global.setInterval = (fn, delay) => {
    intervalCalls.push({ fn, delay });
    return { unref() {} };
  };
  global.setTimeout = (fn, delay) => {
    timeoutCalls.push({ fn, delay });
    return { unref() {} };
  };

  t.after(() => {
    Module._load = originalLoad;
    global.setInterval = originalSetInterval;
    global.setTimeout = originalSetTimeout;
    delete require.cache[dataPath];
  });

  delete require.cache[dataPath];
  require(dataPath);

  assert.equal(
    intervalCalls.length,
    0,
    "resetAtMidnight must not use setInterval"
  );
  assert.equal(
    timeoutCalls.length,
    1,
    "resetAtMidnight should schedule one setTimeout"
  );
  assert.ok(
    timeoutCalls[0].delay > 0 && timeoutCalls[0].delay <= 86400000,
    `expected delay in (0, 86400000], got ${timeoutCalls[0].delay}`
  );

  // Trigger the scheduled midnight callback and verify it reschedules once via setTimeout
  const prevGetCalls = getCalls;
  await timeoutCalls[0].fn();

  assert.equal(getCalls, prevGetCalls + 1, "callback should fetch user data");
  assert.equal(writeCalls, prevGetCalls + 1, "callback should write data.json");
  assert.equal(intervalCalls.length, 0, "rescheduling must not use setInterval");
  assert.equal(
    timeoutCalls.length,
    2,
    "callback should schedule exactly one next setTimeout"
  );
});

test("resetAtMidnight reschedules via setTimeout even when saveUserData rejects", async (t) => {
  const dataPath = path.resolve(__dirname, "data.js");
  const originalLoad = Module._load;
  const originalSetInterval = global.setInterval;
  const originalSetTimeout = global.setTimeout;
  const originalConsoleError = console.error;

  let getCalls = 0;
  const intervalCalls = [];
  const timeoutCalls = [];
  const errorLogs = [];

  Module._load = function (request, parent, isMain) {
    if (request === "axios") {
      return {
        default: {
          get: async () => {
            getCalls += 1;
            if (getCalls === 1) {
              return { data: { directory_items: [] } };
            }
            throw new Error("network failure");
          },
        },
      };
    }
    if (request === "dotenv") {
      return { config: () => {} };
    }
    if (request === "fs") {
      return {
        writeFile: (_file, _data, _encoding, cb) => {
          if (cb) cb(null);
        },
      };
    }
    return originalLoad.apply(this, arguments);
  };

  global.setInterval = (fn, delay) => {
    intervalCalls.push({ fn, delay });
    return { unref() {} };
  };
  global.setTimeout = (fn, delay) => {
    timeoutCalls.push({ fn, delay });
    return { unref() {} };
  };
  console.error = (...args) => {
    errorLogs.push(args);
  };

  t.after(() => {
    Module._load = originalLoad;
    global.setInterval = originalSetInterval;
    global.setTimeout = originalSetTimeout;
    console.error = originalConsoleError;
    delete require.cache[dataPath];
  });

  delete require.cache[dataPath];
  require(dataPath);

  assert.equal(timeoutCalls.length, 1);

  await assert.doesNotReject(async () => {
    await timeoutCalls[0].fn();
  });

  assert.equal(errorLogs.length, 1, "callback should log the error");
  assert.equal(intervalCalls.length, 0, "rescheduling must not use setInterval");
  assert.equal(
    timeoutCalls.length,
    2,
    "callback should still schedule the next setTimeout after a failure"
  );
});

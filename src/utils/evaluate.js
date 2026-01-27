const { parseSetArgs, applyExpiry, ensureNotExpired } = require("./helper");
const logger = require("./logger")("evaluate");
const { store, expireTime, checkExpiry } = require("./store");

const evaluateSet = (args) => {
  if (args.length < 2)
    return "-Error wrong number of arguments for 'SET' command\r\n";

  const [key, value] = args;
  const options = parseSetArgs(args);

  if (options.error) return options.error;
  ensureNotExpired(key);

  const exists = key in store;
  if (options.nx && exists) return "$-1\r\n";
  if (options.xx && !exists) return "$-1\r\n";

  store[key] = { type: "string", value };

  delete expireTime[key];
  applyExpiry(key, options);

  return "+OK\r\n";
};

const evaluateGet = (args) => {
  if (args.length < 1)
    return "-Error wrong number of arguments for 'GET' command\r\n";

  const [key] = args;
  ensureNotExpired(key);

  if (checkExpiry(key) || !(key in store) || store[key].type !== "string")
    return "$-1\r\n";

  const value = store[key].value;

  return `$${value.length}\r\n${value}\r\n`;
};

const evaluateDelete = (args) => {
  if (args.length < 1)
    return "-Error wrong number of arguments for 'DEL' command\r\n";

  let deletedCount = 0;

  // Iterate over each key to delete
  args.forEach((key) => {
    if (checkExpiry(key)) return;

    if (key in store) {
      delete store[key];
      delete expireTime[key];
      deletedCount++;
    }
  });

  return `:${deletedCount}\r\n`;
};

const evaluateExpire = (args) => {
  if (args.length < 2)
    return "-Error wrong number of arguments for 'EXPIRE' command\r\n";

  const [key, seconds] = args;
  const ttl = parseInt(seconds, 10);

  ensureNotExpired(key);

  if (!(key in store) || isNaN(seconds)) {
    return ":0\r\n";
  }

  expireTime[key] = Date.now() + ttl * 1000;

  return ":1\r\n";
};

const evaluateTTL = (args) => {
  if (args.length < 1)
    return "-Error wrong number of arguments for 'TTL' command\r\n";

  const [key] = args;

  ensureNotExpired(key);

  if (!(key in store)) return ":-2\r\n";
  if (!expireTime[key]) return ":-1\r\n";

  const ttl = Math.floor((expireTime[key] - Date.now()) / 1000);

  return ttl < 0 ? ":-2\r\n" : `:${ttl}\r\n`;
};

const evaluateIncr = (args) => {
  if (args.length < 1)
    return "-Error wrong number of arguments for 'INCR' command\r\n";

  const [key] = args;
  ensureNotExpired(key);

  if (checkExpiry(key) || !(key in store)) {
    store[key] = { type: "string", value: "1" };
    delete expireTime[key];
    return ":1\r\n";
  }

  const currentValue = parseInt(store[key].value, 10);
  if (store[key].type !== "string" || isNaN(currentValue)) {
    return "-Error value is not an integer or out of range\r\n";
  }

  const val = parseInt(store[key].value, 10) + 1;
  store[key].value = String(val);
  delete expireTime[key];

  return `:${val}\r\n`;
};

const evaluateDecr = (args) => {
  if (args.length < 1)
    return "-Error wrong number of arguments for 'DECR' command\r\n";

  const [key] = args;
  if (checkExpiry(key) || !(key in store)) {
    store[key] = { type: "string", value: "-1" };
    return ":-1\r\n";
  }

  const currentValue = parseInt(store[key].value, 10);
  if (isNaN(currentValue)) {
    return "-Error value is not an integer or out of range\r\n";
  }

  const newValue = currentValue - 1;
  store[key].value = newValue.toString();

  return `:${newValue}\r\n`;
};

const evaluatePing = (args) => {
  if (args.length === 0) return "+PONG\r\n";
  if (args.length === 1) return `$${args[0].length}\r\n${args[0]}\r\n`;

  return "-Error wrong number of arguments for 'PING' command\r\n";
};

const evaluateEcho = (args) => {
  if (args.length === 1) return `$${args[0].length}\r\n${args[0]}\r\n`;
  return "-ERR wrong number of arguments for 'echo' command\r\n";
};

const evaluateKeys = (args) => {
  if (args.length !== 1)
    return "-ERR wrong number of arguments for 'KEYS' command\r\n";

  const pattern = args[0];
  const regex = new RegExp(
    `^${pattern.replace(/\./g, "\\.").replace(/\*/g, ".*").replace(/\?/g, ".")}$`,
  );

  const matchingKeys = Object.keys(store).filter((key) => regex.test(key));

  // Construct the Redis array response
  let response = `*${matchingKeys.length}\r\n`;
  matchingKeys.forEach((key) => {
    response += `$${key.length}\r\n${key}\r\n`;
  });

  return response;
};

// LPUSH key value [value ...] -> pushes values to the head of the list
// lpush list value1 value2 value3 -> list = [value3, value2, value1]
const evaluateLPUSH = (args) => {
  if (args.length < 2)
    return "-ERR wrong number of arguments for 'lpush' command\r\n";

  const [key, ...values] = args;
  ensureNotExpired(key);

  if (!(key in store)) store[key] = { type: "list", value: [] };
  if (store[key].type !== "list") return "-ERR WRONGTYPE of key\r\n";

  store[key].value.unshift(...values);
  delete expireTime[key];
  return `:${store[key].value.length}\r\n`;
};

// LRANGE key start end -> returns elements in the specified range
const evaluateLRANGE = (args) => {
  if (args.length < 3)
    return "-ERR wrong number of arguments for 'lrange' command\r\n";

  const [key, start, end] = args;

  if (checkExpiry(key) || !(key in store) || store[key].type !== "list")
    return "$-1\r\n";

  const list = store[key].value;
  const startIndex = parseInt(start, 10);
  const endIndex = parseInt(end, 10);
  const range = list.slice(startIndex, endIndex + 1);

  let response = `*${range.length}\r\n`;

  range.forEach((item) => {
    response += `$${item.length}\r\n${item}\r\n`;
  });

  return response;
};

// RPUSH key value [value ...] -> pushes values to the tail of the list
// rpush list value1 value2 value3 -> list = [value1, value2, value3]
const evaluateRPUSH = (args) => {
  if (args.length < 2)
    return "-ERR wrong number of arguments for 'rpush' command\r\n";

  const [key, ...values] = args;
  if (!(key in store)) store[key] = { type: "list", value: [] };

  if (store[key].type !== "list") return "-ERR WRONGTYPE of key\r\n";

  store[key].value.push(...values);

  return `:${store[key].value.length}\r\n`;
};

// LPOP key -> pops an element from the head of the list
const evaluateLPOP = (args) => {
  if (args.length < 1)
    return "-ERR wrong number of arguments for 'lpop' command\r\n";

  const [key] = args;

  if (
    checkExpiry(key) ||
    !(key in store) ||
    store[key].type !== "list" ||
    store[key].value.length === 0
  )
    return "$-1\r\n";
  const value = store[key].value.shift();

  return `$${value.length}\r\n${value}\r\n`;
};

// RPOP key -> removes and returns the last element of the list
const evaluateRPOP = (args) => {
  if (args.length < 1)
    return "-ERR wrong number of arguments for 'rpop' command\r\n";

  const [key] = args;

  if (
    checkExpiry(key) ||
    !(key in store) ||
    store[key].type !== "list" ||
    store[key].value.length === 0
  )
    return "$-1\r\n";

  const value = store[key].value.pop();

  return `$${value.length}\r\n${value}\r\n`;
};

module.exports = {
  evaluateSet,
  evaluateGet,
  evaluateDelete,
  evaluateExpire,
  evaluateTTL,
  evaluateIncr,
  evaluateDecr,
  evaluatePing,
  evaluateEcho,
  evaluateKeys,
  evaluateLPUSH,
  evaluateLRANGE,
  evaluateRPUSH,
  evaluateLPOP,
  evaluateRPOP,
};

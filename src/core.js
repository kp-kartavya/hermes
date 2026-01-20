const logger = require("./utils/logger")("core");

const store = {};
const expireTime = {};

const isExpired = (key) => expireTime[key] && expireTime[key] < Date.now();

const checkExpiry = (key) => {
  if (isExpired(key)) {
    delete store[key];
    delete expireTime[key];

    return true;
  }

  return false;
};

const commandHandlers = {
  SET: (args) => {
    if (args.length < 2)
      return "-Error wrong number of arguments for 'SET' command\r\n";

    const [key, value] = args;
    store[key] = { type: "string", value };

    return "+OK\r\n";
  },
  GET: (args) => {
    if (args.length < 1)
      return "-Error wrong number of arguments for 'GET' command\r\n";

    const [key] = args;
    if (checkExpiry(key) || !(key in store) || store[key].type !== "string") {
      return "$-1\r\n";
    }

    const value = store[key].value;

    return `$${value.length}\r\n${value}\r\n`;
  },
  DEL: (args) => {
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
  },
  EXPIRE: (args) => {
    if (args.length < 2)
      return "-Error wrong number of arguments for 'EXPIRE' command\r\n";

    const [key, seconds] = args;
    if (!(key in store) || isNaN(seconds)) {
      return ":0\r\n";
    }

    expireTime[key] = Date.now() + parseInt(seconds, 10) * 1000;

    return ":1\r\n";
  },
  TTL: (args) => {
    if (args.length < 1)
      return "-Error wrong number of arguments for 'TTL' command\r\n";

    const [key] = args;
    if (!(key in store)) {
      return ":-2\r\n";
    }

    if (!expireTime[key]) {
      return ":-1\r\n";
    }

    const ttl = Math.floor((expireTime[key] - Date.now()) / 1000);
    return `:${ttl}\r\n`;
  },
  INCR: (args) => {
    if (args.length < 1)
      return "-Error wrong number of arguments for 'INCR' command\r\n";

    const [key] = args;
    if (checkExpiry(key) || !(key in store)) {
      store[key] = { type: "string", value: "1" };
      return ":1\r\n";
    }

    const currentValue = parseInt(store[key].value, 10);
    if (isNaN(currentValue)) {
      return "-Error value is not an integer or out of range\r\n";
    }

    const newValue = currentValue + 1;
    store[key].value = newValue.toString();

    return `:${newValue}\r\n`;
  },
  DECR: (args) => {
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
  },
  PING: (args) => {
    if (args.length === 0) return "+PONG\r\n";
    if (args.length === 1) return `$${args[0].length}\r\n${args[0]}\r\n`;

    return "-Error wrong number of arguments for 'PING' command\r\n";
  },
  ECHO: (args) => {
    if (args.length === 1) return `$${args[0].length}\r\n${args[0]}\r\n`;
    return "-ERR wrong number of arguments for 'echo' command\r\n";
  },
};

const executeCommand = (command, args) => {
  logger.log(`Received command: ${command} with args: ${args}`);

  const handler = commandHandlers[command];
  if (!handler) {
    return "-ERR unknown command\r\n";
  }

  return handler(args);
};

// Function to parse Redis-like commands from client data
const parseCommand = (data) => {
  const lines = data
    .toString()
    .split("\r\n") // Split by CRLF
    .filter((line) => !!line); // Remove empty lines

  const command = lines[2].toUpperCase(); // Extract command
  const args = lines.slice(4).filter((_, index) => index % 2 === 0); // Extract arguments
  logger.log(`Parsed command: ${command} | Received data: ${lines}`);

  return { command, args };
};

module.exports = {
  parseCommand,
  executeCommand,
};

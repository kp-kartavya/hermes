const logger = require("./utils/logger")("core");
const {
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
} = require("./utils/evaluate");

const commandHandlers = {
  SET: evaluateSet,
  GET: evaluateGet,
  DEL: evaluateDelete,
  EXPIRE: evaluateExpire,
  TTL: evaluateTTL,
  INCR: evaluateIncr,
  DECR: evaluateDecr,
  PING: evaluatePing,
  ECHO: evaluateEcho,
  KEYS: evaluateKeys,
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

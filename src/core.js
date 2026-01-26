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
  evaluateLPUSH,
  evaluateRPUSH,
  evaluateLRANGE,
  evaluateLPOP,
  evaluateRPOP,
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
  LPUSH: evaluateLPUSH,
  LRANGE: evaluateLRANGE,
  RPUSH: evaluateRPUSH,
  LPOP: evaluateLPOP,
  RPOP: evaluateRPOP,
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
  const raw = data.toString().trim();

  if (!raw.startsWith("*")) {
    const parts = raw.split(/\s+/);
    const command = parts[0].toUpperCase();
    const args = parts.slice(1);
    logger.log(`Parsed command: ${command} | Received data: ${raw}`);
    return { command, args };
  }

  const lines = data
    .toString()
    .split("\r\n") // Split by CRLF
    .filter((line) => !!line); // Remove empty lines

  const command = lines[2].toUpperCase(); // Extract command
  const args = [];
  for (let i = 4; i < lines.length; i += 2) args.push(lines[i]); // Extract arguments

  logger.log(`Parsed command: ${command} | Received data: ${lines}`);

  return { command, args };
};

module.exports = {
  parseCommand,
  executeCommand,
};

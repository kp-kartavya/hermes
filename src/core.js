const logger = require("./utils/logger")("core");
const config = require("../config.json");
const persistence = require("./persistence");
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

const executeCommand = (command, args, replayingFromAOF = false) => {
  logger.info(
    `Received command: ${command} with args: ${args} ${replayingFromAOF || "AOF"}`,
  );

  const handler = commandHandlers[command];
  if (!handler) return "-ERR unknown command\r\n";

  const result = handler(args);

  if (
    config.appendonly &&
    !replayingFromAOF &&
    config.aofCommands.includes(command)
  ) {
    persistence
      .appendAof(command, args)
      .then(() => {})
      .catch(logger.error);
  }

  return result;
};

// Function to parse Redis-like commands from client data
const parseCommand = (data) => {
  const raw = data.toString().trim();

  if (!raw.startsWith("*")) {
    const parts = raw.split(/\s+/);
    const command = parts[0].toUpperCase();
    const args = parts.slice(1);
    logger.info(`Parsed command: ${command} | Received data: ${raw}`);
    return { command, args };
  }

  const lines = data
    .toString()
    .split("\r\n") // Split by CRLF
    .filter((line) => !!line); // Remove empty lines

  const command = lines[2].toUpperCase(); // Extract command
  const args = [];
  for (let i = 4; i < lines.length; i += 2) args.push(lines[i]); // Extract arguments

  logger.info(`Parsed command: ${command} | Received data: ${lines}`);

  return { command, args };
};

// This function initializes the core components of the application
// including loading snapshots if enabled in the configuration
// and setting up periodic snapshot saving.
// It checks the configuration for snapshot settings and
// uses the persistence module to load and save snapshots accordingly.
const init = () => {
  if (config.snapshot) {
    logger.info("Persistence mode: 'snapshot'");
    persistence.loadSnapshotSync();
    setInterval(async () => {
      await persistence.saveSnapshot();
    }, config.snapshotInterval);
  } else if (config.appendonly) {
    logger.info("Persistence mode: 'append-only'");
    persistence.replayAofSync(executeCommand);
  } else {
    logger.info("Persistence mode: 'in-memory'");
  }
};
module.exports = {
  init,
  parseCommand,
  executeCommand,
};

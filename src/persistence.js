const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const config = require("../config.json");
const logger = require("./utils/logger")("persistence");
const { store, expireTime } = require("./utils/store");

class Persistence {
  DATA_DIR = path.join(__dirname, "../data");
  DATA_FILE = path.join(this.DATA_DIR, "data.rdb");
  AOF_FILE = path.join(this.DATA_DIR, "data.aof");

  constructor() {
    this.ensureDataDir();
  }

  // Ensures that the data directory exists
  ensureDataDir() {
    if (!fs.existsSync(this.DATA_DIR)) {
      fs.mkdirSync(this.DATA_DIR, { recursive: true });
      logger.info(`Created data directory: ${this.DATA_DIR}`);
    }
  }

  // Saves the current state of the store and expiration time to a file
  async saveSnapshot() {
    const data = JSON.stringify({ store, expireTime });

    try {
      await fsp.writeFile(this.DATA_FILE, data);
      logger.info(`Saved datastore to file: ${this.DATA_FILE}`);
    } catch (error) {
      logger.error(`Failed to save datastore: ${error.message}`);
    }
  }

  // Loads the state of the store and expiration time from a file
  loadSnapshotSync() {
    if (!fs.existsSync(this.DATA_FILE)) return;

    try {
      const data = fs.readFileSync(this.DATA_FILE).toString();

      if (data) {
        const { store: loadedStore, expireTime: loadedExpireTime } =
          JSON.parse(data);

        Object.assign(store, loadedStore);
        Object.assign(expireTime, loadedExpireTime);

        logger.info("Datastore loaded successfully");
      }
    } catch (error) {
      logger.error(`Failed to load datastore: ${error.message}`);
    }
  }

  // Appends a command and its arguments to the AOF file
  async appendAof(command, args) {
    let aofLog = `${command} ${args.join(" ")}\r\n`;

    try {
      await fsp.appendFile(this.AOF_FILE, aofLog);
      logger.info(`Appended to AOF file: ${this.AOF_FILE}`);
    } catch (error) {
      logger.error(`Failed to append to AOF file: ${error.message}`);
    }
  }

  // Replays the AOF file to reconstruct the store state
  replayAofSync(executeCommand) {
    if (!config.appendonly || !fs.existsSync(this.AOF_FILE)) return;

    try {
      const data = fs.readFileSync(this.AOF_FILE).toString();

      if (!data) return;

      const logs = data.split("\r\n").filter(Boolean);
      logger.info("Replay AOF started");

      for (let log of logs) {
        const [command, ...args] = log.split(" ");
        executeCommand(command, args, true);
      }

      logger.info("Replay AOF successfully completed");
    } catch (error) {}
  }
}

module.exports = new Persistence();

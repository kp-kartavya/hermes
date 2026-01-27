const net = require("net");
const banner = require("./utils/banner");
const { init, parseCommand, executeCommand } = require("./core");
const persistence = require("./persistence");
const logger = require("./utils/logger")("server");

const server = net.createServer();
const host = "127.0.0.1";
const port = 6380;

// Handle incoming connections
server.on("connection", (socket) => {
  // Log new connection
  socket.on("data", (data) => {
    let response;
    try {
      const { command, args } = parseCommand(data);

      response = executeCommand(command, args);
    } catch (error) {
      logger.error(`Connection error: ${error}`);
      response = `-ERR unknown command\r\n`;
    }

    socket.write(response);
  });

  socket.on("end", () => {
    logger.info("Client disconnected");
  });
});

// Start the server
server.listen(port, host, () => {
  banner({ host, port });
  persistence.ensureDataDir();
  init();
  logger.info(`Server listening on ${host}:${port}`);
});

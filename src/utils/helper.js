const { store, expireTime } = require("./store");

const parseSetArgs = (args) => {
  let ex = null,
    px = null,
    nx = false,
    xx = false;

  for (let i = 2; i < args.length; i++) {
    const option = args[i].toUpperCase();
    switch (option) {
      case "EX": {
        const seconds = args[i + 1];
        if (!seconds || isNaN(seconds)) {
          return { error: "-ERR value is not an integer or out of range\r\n" };
        }
        ex = parseInt(seconds, 10);
        i++;
        break;
      }
      case "PX": {
        const milliseconds = args[i + 1];
        if (!milliseconds || isNaN(milliseconds)) {
          return { error: "-ERR value is not an integer or out of range\r\n" };
        }
        px = parseInt(milliseconds, 10);
        i++;
        break;
      }
      case "NX":
        nx = true;
        break;
      case "XX":
        xx = true;
        break;
      default:
        return { error: `-ERR syntax error\r\n` };
    }
  }

  if (nx && xx) {
    return { error: `-ERR syntax error\r\n` };
  }

  return { ex, px, nx, xx };
};

const applyExpiry = (key, options) => {
  if (options.ex !== null) expireTime[key] = Date.now() + options.ex * 1000;
  if (options.px !== null) expireTime[key] = Date.now() + options.px;
};

const ensureNotExpired = (key) => {
  if (!expireTime[key]) return;

  if (Date.now() > expireTime[key]) {
    delete store[key];
    delete expireTime[key];
  }
};

module.exports = { parseSetArgs, applyExpiry, ensureNotExpired };

const debugNamespaces = (process.env.DEBUG || "")
  .split(",")
  .map((ns) => ns.trim())
  .filter(Boolean);

const isDebugEnabled = (namespace) =>
  debugNamespaces.includes("*") || debugNamespaces.includes(namespace);

const logger = (namespace = "app") => {
  const format = (level, message) =>
    `${new Date().toISOString()} [${level}] [${namespace}] ${message}`;

  return {
    info: (message) => console.log(format("INFO", message)),

    warn: (message) => console.warn(format("WARN", message)),

    error: (message) => console.error(format("ERROR", message)),

    debug: (message) => {
      if (!isDebugEnabled(namespace)) return;
      console.debug(format("DEBUG", message));
    },
  };
};
module.exports = logger;

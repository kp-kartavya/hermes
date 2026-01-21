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

module.exports = { store, expireTime, checkExpiry, isExpired };

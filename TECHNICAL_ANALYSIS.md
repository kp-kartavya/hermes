# Mini Redis - Comprehensive Technical Analysis

## Table of Contents
1. [Code Organization & Architecture](#code-organization--architecture)
2. [Protocol & Parsing](#protocol--parsing)
3. [Command Implementation](#command-implementation)
4. [Testing & Quality](#testing--quality)
5. [Performance & Scaling](#performance--scaling)
6. [Feature Design](#feature-design)
7. [Development Process](#development-process)
8. [Summary](#summary)

---

## Code Organization & Architecture

### 1. Duplication Issue: commands.js vs core.js

**Current State:**
- Both files define identical `commandHandlers` objects
- `src/core.js` is imported and used in `src/server.js`
- `commands.js` is **not being used anywhere** - it's dead code

**Answer:** This is a **mistake from refactoring**. You likely started with commands.js, then moved/duplicated the code to core.js when organizing the project structure.

**Best Practice:**
```javascript
// Keep only one definition in src/core.js
// Delete commands.js entirely - it's abandoned code
// This prevents maintenance confusion where someone updates one but not the other
```

**Why This Matters:**
- If you fix a bug in one file, you'd need to remember to fix it in both
- Creates confusion about which is the "official" version
- Wastes memory and violates DRY principle

**Recommendation:** Delete `commands.js` immediately.

---

### 2. Storage Design: Why { type: "string", value }?

**Current Implementation:**
```javascript
store[key] = { type: "string", value };  // Why not just store[key] = value?
```

**Answer:** This is **forward-thinking design** for future data type support.

**Here's why:**
```javascript
// When you add Lists:
store["mylist"] = { type: "list", value: [1, 2, 3] };

// When you add Sets:
store["myset"] = { type: "set", value: new Set([1, 2, 3]) };

// When you add Hashes:
store["myhash"] = { type: "hash", value: { field1: "value1" } };

// This lets you do type checking:
if (store[key].type !== "string") {
  return "-WRONGTYPE Operation against a key holding the wrong kind of value\r\n";
}
```

**Alternative Approach (More Extensible):**
```javascript
// Could use a Map instead:
const store = new Map();
store.set("key1", { type: "string", value: "hello" });

// Or use different storage per type:
const stringStore = new Map();
const listStore = new Map();
const setStore = new Map();
```

**Current Design Verdict:** ✅ **Good choice for extensibility!**

---

### 3. Global State Management: Shared Data?

**Current Implementation:**
```javascript
const store = {};
const expireTime = {};
// These are module-level, shared across ALL client connections
```

**Answer:** Yes, all clients share the same data store (like real Redis).

**How It Works:**
```javascript
// Client A connects and does: SET user:1 "Alice"
// Client B connects and does: GET user:1
// Client B gets: "Alice" because they share the same store

// This is CORRECT for Redis-like behavior
```

**Concurrency Issue Found:**
```javascript
// Problem: If two clients send INCR on the same key simultaneously:

// Timeline:
// Client A: Gets value "5" from store
// Client B: Gets value "5" from store  (race condition!)
// Client A: Sets it to "6"
// Client B: Sets it to "6"
// Expected: "7", Got: "6" ❌

// Why? JavaScript is single-threaded, but the socket.on('data') events
// can be processed interleaved
```

**Real Risk:**
```javascript
// In src/server.js:
server.on("connection", (socket) => {
  socket.on("data", (data) => {
    // Each data event runs independently
    // But they execute synchronously one-at-a-time in Node.js
    // So actually, NO race condition exists in JavaScript!
  });
});
```

**Verdict:** ✅ **Single-threaded Node.js makes this thread-safe by design**, though this wouldn't work in multi-threaded languages.

---

### 4. Expiry Implementation: Lazy vs Active Deletion

**Your Choice: Lazy Deletion**
```javascript
const checkExpiry = (key) => {
  if (isExpired(key)) {
    delete store[key];
    delete expireTime[key];
    return true;
  }
  return false;
};
// Only deletes when key is accessed
```

**Comparison Table:**

| Aspect | Lazy Deletion (Your Choice) | Active Cleanup |
|--------|---------------------------|----------------|
| **Memory** | ❌ Expired keys stay in memory until accessed | ✅ Memory freed immediately |
| **CPU** | ✅ No background work needed | ❌ Continuous background processing |
| **Latency** | ❌ First access might be slower | ✅ Requests unaffected |
| **Accuracy** | ⚠️ TTL reports may count expired keys | ✅ Precise expiry |
| **Real Redis** | ✅ Uses this approach | ⚠️ Also uses active cleanup |

**Example Problem with Lazy Deletion:**
```javascript
// You SET a key with EXPIRE for 1 second
await sendCommand("set temp data");
await sendCommand("expire temp 1");

// Wait 2 seconds (key is expired but still in memory)
// Now you check how many keys exist:
// Object.keys(store).length  // Still shows the expired key!

// Memory leak if you EXPIRE millions of keys and never access them
```

**Real Redis Approach (Hybrid):**
```javascript
// 1. Lazy deletion on access (your approach) ✅
// 2. Active background cleanup (you don't have)
//    - Periodically samples random keys
//    - Deletes if expired
//    - Keeps only ~25% of expired keys alive

// You could add:
setInterval(() => {
  const keys = Object.keys(expireTime);
  for (let i = 0; i < keys.length * 0.1; i++) {
    const key = keys[Math.floor(Math.random() * keys.length)];
    checkExpiry(key);
  }
}, 1000); // Every second
```

**Current Verdict:** ⚠️ **Works for small datasets, but problematic at scale.**

---

## Protocol & Parsing

### 5. RESP Protocol Parsing: Fragile Design

**Current Implementation:**
```javascript
const parseCommand = (data) => {
  const lines = data.toString().split("\r\n").filter((line) => !!line);
  const command = lines[2].toUpperCase();        // Hardcoded index!
  const args = lines.slice(4).filter((_, index) => index % 2 === 0);
  return { command, args };
};
```

**Problems Found:**

```javascript
// Problem 1: Assumes exact RESP format
// RESP for "SET foo bar":
// *3\r\n$3\r\nSET\r\n$3\r\nfoo\r\n$3\r\nbar\r\n
// lines after split: ["*3", "$3", "SET", "$3", "foo", "$3", "bar"]
// So: command = lines[2] = "SET" ✓

// But what if client sends it differently?
// *3\r\n$3\r\nset\r\n$3\r\nfoo\r\n$3\r\nbar\r\n
// With extra spaces or formatting variations? ❌

// Problem 2: Doesn't handle chunked data
// If client sends data in two TCP packets:
// Packet 1: *3\r\n$3\r\nSET\r\n$3\r\nfoo\r\n
// Packet 2: $3\r\nbar\r\n
// Your parser breaks! ❌
```

**Better RESP Parser:**
```javascript
class RESPParser {
  constructor() {
    this.buffer = '';
  }

  addData(chunk) {
    this.buffer += chunk.toString();
  }

  parseCommand() {
    if (!this.buffer.startsWith('*')) {
      throw new Error('Invalid RESP format');
    }

    const lines = this.buffer.split('\r\n');
    const arrayLength = parseInt(lines[0].slice(1));
    
    const args = [];
    let lineIndex = 1;
    
    for (let i = 0; i < arrayLength; i++) {
      const strLength = parseInt(lines[lineIndex].slice(1));
      lineIndex++;
      args.push(lines[lineIndex]);
      lineIndex++;
    }
    
    // Consume parsed data from buffer
    const consumedLength = lines.slice(0, lineIndex).join('\r\n').length + 2;
    this.buffer = this.buffer.slice(consumedLength);
    
    return { command: args[0].toUpperCase(), args: args.slice(1) };
  }
}
```

**Current Verdict:** ❌ **Works for test cases but fragile in production.**

---

### 6. Error Handling: Format Inconsistency

**Current Issues:**
```javascript
// Your format (inconsistent):
return "-Error wrong number of arguments for 'SET' command\r\n";

// Real Redis format:
return "-ERR wrong number of arguments for 'set' command\r\n";
```

**Problems:**
```javascript
// Clients parsing error responses expect this format:
// -<error-type> <error-message>\r\n

// Your: "-Error ..." doesn't follow RESP standard
// Real: "-ERR ..." follows RESP exactly

// Redis clients might not recognize your errors correctly!
```

**Fix:**
```javascript
// Standardize all errors to:
"-ERR wrong number of arguments for 'set' command\r\n"

// Different error types Redis uses:
// -ERR: Generic error
// -WRONGTYPE: Operation against wrong type
// -NOSCRIPT: EVAL/EVALSHA script not found
// -NOAUTH: Authentication required
```

**Current Verdict:** ⚠️ **Works functionally but not Redis-compatible.**

---

## Command Implementation

### 7. SET Command: Unused EX Parameter

**Current Code:**
```javascript
SET: (args) => {
  if (args.length < 2)
    return "-Error wrong number of arguments for 'SET' command\r\n";

  const [key, value, ex] = args;  // <-- ex parameter ignored!
  store[key] = { type: "string", value };
  return "+OK\r\n";
},
```

**Answer:** This is **incomplete implementation**.

**What Should Happen:**
```javascript
SET: (args) => {
  if (args.length < 2)
    return "-ERR wrong number of arguments for 'set' command\r\n";

  const key = args[0];
  const value = args[1];
  
  // Redis SET syntax: SET key value [EX seconds] [PX milliseconds] [NX|XX]
  let expireSeconds = null;
  
  if (args.length >= 4) {
    if (args[2].toUpperCase() === 'EX') {
      expireSeconds = parseInt(args[3]);
      if (isNaN(expireSeconds) || expireSeconds <= 0) {
        return "-ERR value is not an integer or out of range\r\n";
      }
    }
  }
  
  store[key] = { type: "string", value };
  
  if (expireSeconds) {
    expireTime[key] = Date.now() + expireSeconds * 1000;
  }
  
  return "+OK\r\n";
},
```

**Why This Matters:**
```javascript
// Clients expect to do:
// SET mykey myvalue EX 60
// And the key should auto-expire after 60 seconds

// Your implementation accepts it but ignores the expiry!
const resp = await client.write("*5\r\n$3\r\nSET\r\n$5\r\nmykey\r\n$7\r\nmyvalue\r\n$2\r\nEX\r\n$2\r\n60\r\n");
// Your code sets the key but never calls EXPIRE!
```

**Current Verdict:** ⚠️ **Feature started but incomplete.**

---

### 8. INCR/DECR Edge Cases: Asymmetric Behavior

**Current Implementation:**
```javascript
INCR: (args) => {
  const [key] = args;
  if (checkExpiry(key) || !(key in store)) {
    store[key] = { type: "string", value: "1" };  // Creates with "1"
    return ":1\r\n";
  }
  // ... rest of logic
},

DECR: (args) => {
  const [key] = args;
  if (checkExpiry(key) || !(key in store)) {
    store[key] = { type: "string", value: "-1" };  // Creates with "-1"
    return ":-1\r\n";
  }
  // ... rest of logic
},
```

**Issue Found:** This is **correct behavior, not asymmetric!**

```javascript
// INCR on non-existent key:
// Treat it as 0, then increment: 0 + 1 = 1 ✓

// DECR on non-existent key:
// Treat it as 0, then decrement: 0 - 1 = -1 ✓

// This matches Redis behavior perfectly!
```

**But there's a type safety bug:**
```javascript
INCR: (args) => {
  // ...
  const currentValue = parseInt(store[key].value, 10);
  if (isNaN(currentValue)) {
    return "-Error value is not an integer or out of range\r\n";
  }
  // ✓ Good error handling
},
```

**Edge Cases to Consider:**
```javascript
// Test: Try INCR on a non-integer string
SET mykey hello
INCR mykey
// Your code returns: "-Error value is not an integer or out of range" ✓

// Test: Try INCR on the max integer
SET maxint 9223372036854775807  // JavaScript MAX_SAFE_INTEGER
INCR maxint
// Your code: sets to 9223372036854775808 (loses precision in JS!)
// Real Redis: returns "-ERR increment would overflow" ❌

// Fix for JavaScript limits:
const MAX_INT = Number.MAX_SAFE_INTEGER;
const MIN_INT = Number.MIN_SAFE_INTEGER;
if (newValue > MAX_INT || newValue < MIN_INT) {
  return "-ERR increment would overflow\r\n";
}
```

**Current Verdict:** ✅ **Mostly correct, missing integer overflow protection.**

---

### 9. Type Safety: Extensibility Issue

**Current Pattern:**
```javascript
GET: (args) => {
  const [key] = args;
  if (checkExpiry(key) || !(key in store) || store[key].type !== "string") {
    return "$-1\r\n";
  }
  // ...
},
```

**Problem:** Repeats type checking in every command.

**Better Pattern:**
```javascript
// Create a helper function
const validateType = (key, expectedType) => {
  if (checkExpiry(key)) return false;
  if (!(key in store)) return false;
  if (store[key].type !== expectedType) return false;
  return true;
};

// Use in commands:
GET: (args) => {
  const [key] = args;
  if (!validateType(key, "string")) {
    return "$-1\r\n";
  }
  const value = store[key].value;
  return `$${value.length}\r\n${value}\r\n`;
},
```

**Even Better Pattern for Future Data Types:**
```javascript
// Create a command registry
class CommandHandler {
  constructor(dataStore) {
    this.store = dataStore;
  }
  
  validateType(key, expectedType) {
    if (this.store.isExpired(key)) return false;
    if (!this.store.exists(key)) return false;
    if (this.store.getType(key) !== expectedType) return false;
    return true;
  }
  
  registerCommand(name, handler) {
    this.handlers = this.handlers || {};
    this.handlers[name] = handler;
  }
  
  execute(command, args) {
    const handler = this.handlers[command];
    if (!handler) return "-ERR unknown command\r\n";
    return handler(args);
  }
}

// Usage:
const handler = new CommandHandler(store);
handler.registerCommand('GET', (args) => {
  if (!this.validateType(args[0], 'string')) return '$-1\r\n';
  // ...
});
```

**Current Verdict:** ⚠️ **Works but not extensible. Would benefit from refactoring.**

---

## Testing & Quality

### 10. Test Coverage: What's Missing

**Current Test Coverage:**
```javascript
✅ SET and GET
✅ Non-existent keys
✅ DEL single key
✅ EXPIRE and TTL
✅ Unknown commands
```

**Missing Test Cases:**

```javascript
// 1. Multiple key deletion
test("should DEL multiple keys", async () => {
  await sendCommand("set key1 val1");
  await sendCommand("set key2 val2");
  await sendCommand("set key3 val3");
  const delResponse = await sendCommand("del key1 key2 key3");
  assert.strictEqual(delResponse, ":3\r\n");  // Should delete 3 keys
});

// 2. INCR/DECR operations
test("should INCR and DECR values", async () => {
  const incrResp = await sendCommand("incr counter");
  assert.strictEqual(incrResp, ":1\r\n");
  
  const decrResp = await sendCommand("decr counter");
  assert.strictEqual(decrResp, ":0\r\n");
});

// 3. Type errors
test("should error on INCR of non-integer", async () => {
  await sendCommand("set mykey hello");
  const response = await sendCommand("incr mykey");
  assert.match(response, /^-/);  // Should be an error
});

// 4. Special characters in values
test("should handle special characters", async () => {
  const value = "hello\r\nworld";
  await sendCommand(`set special "${value}"`);
  const response = await sendCommand("get special");
  assert.match(response, new RegExp(value));
});

// 5. Large values
test("should handle large values", async () => {
  const largeValue = "x".repeat(1000000);  // 1MB
  await sendCommand(`set large ${largeValue}`);
  const response = await sendCommand("get large");
  assert.match(response, /\$1000000\r\n/);
});

// 6. TTL edge cases
test("should return -2 for non-existent key TTL", async () => {
  const response = await sendCommand("ttl nonexistent");
  assert.strictEqual(response, ":-2\r\n");
});

test("should return -1 for key with no expiry", async () => {
  await sendCommand("set persistent data");
  const response = await sendCommand("ttl persistent");
  assert.strictEqual(response, ":-1\r\n");
});

// 7. Command case insensitivity
test("should handle lowercase commands", async () => {
  const response = await sendCommand("ping");  // lowercase
  assert.strictEqual(response, "+PONG\r\n");
});

// 8. Error on wrong number of arguments
test("should error on GET with no args", async () => {
  const response = await sendCommand("get");
  assert.match(response, /^-/);
});

// 9. EXPIRE on non-existent key
test("should return 0 when EXPIRE on non-existent key", async () => {
  const response = await sendCommand("expire nonexistent 10");
  assert.strictEqual(response, ":0\r\n");
});

// 10. DEL with no arguments
test("should error on DEL with no keys", async () => {
  const response = await sendCommand("del");
  assert.match(response, /^-/);
});
```

**Current Verdict:** ⚠️ **Basic happy path covered, but edge cases and error conditions missing.**

---

### 11. Connection Lifecycle: What Happens?

**Current Implementation:**
```javascript
server.on("connection", (socket) => {
  socket.on("data", (data) => {
    // Parses and executes
  });

  socket.on("end", () => {
    logger.info("Client disconnected");
  });
});
```

**Scenarios:**

```javascript
// Scenario 1: Client disconnects mid-command
// Client sends: *3\r\n$3\r\nSET\r\n$3
// Then closes connection
// Your code: Waits forever for rest of data, then socket.on('end') fires
// Result: ✅ Handled gracefully

// Scenario 2: Idle client
// Client connects but never sends data
// Your code: Socket stays open indefinitely
// Result: ⚠️ Wastes server resources! 

// Scenario 3: Client sends invalid data repeatedly
// Your code: Tries to parse, returns error, loops
// Result: ⚠️ Could be DOS attack vector

// Scenario 4: Very slow client (sends 1 byte per second)
// Your code: Accumulates data until complete command
// Result: ⚠️ Buffer could grow unbounded
```

**Better Implementation:**
```javascript
server.on("connection", (socket) => {
  let commandBuffer = '';
  const IDLE_TIMEOUT = 30000;  // 30 seconds
  const MAX_BUFFER = 1024 * 1024;  // 1MB
  
  // Auto-close idle connections
  const idleTimer = setTimeout(() => {
    socket.destroy();
  }, IDLE_TIMEOUT);
  
  const resetIdleTimer = () => {
    clearTimeout(idleTimer);
    socket.idleTimer = setTimeout(() => socket.destroy(), IDLE_TIMEOUT);
  };
  
  socket.on("data", (data) => {
    resetIdleTimer();
    
    commandBuffer += data.toString();
    
    // Prevent buffer overflow
    if (commandBuffer.length > MAX_BUFFER) {
      socket.write("-ERR command too large\r\n");
      socket.destroy();
      return;
    }
    
    // Process complete commands
    try {
      const { command, args } = parseCommand(commandBuffer);
      const response = executeCommand(command, args);
      socket.write(response);
      commandBuffer = '';  // Clear after successful parse
    } catch (error) {
      // Incomplete command, wait for more data
    }
  });
  
  socket.on("end", () => {
    clearTimeout(idleTimer);
  });
  
  socket.on("error", (err) => {
    logger.error(`Socket error: ${err}`);
  });
});
```

**Current Verdict:** ⚠️ **Handles basic disconnect but vulnerable to DOS and resource leaks.**

---

## Performance & Scaling

### 12. Key Lookup Performance: Scaling Issues

**Current Approach:**
```javascript
if (key in store) {  // O(1) lookup
  // ...
}
```

**Analysis:**

```javascript
// For small datasets (< 1 million keys):
// Plain JavaScript objects are O(1) for lookup ✅

// For large datasets (100+ million keys):
// Problems appear:
// 1. Memory overhead: Each key string stored multiple times
// 2. GC pressure: JavaScript garbage collector struggles
// 3. No ordering: Can't do range queries

// Better structure for Redis-like needs:
class DataStore {
  constructor() {
    // Option 1: Keep objects for compatibility
    this.data = {};
    
    // Option 2: Use Map (slightly better performance)
    this.dataMap = new Map();
    
    // Option 3: B-tree for ordered access
    this.bTree = new BTree();
  }
  
  get(key) {
    return this.data[key];  // Still O(1)
  }
}
```

**Benchmarks (Theoretical):**
```
1M keys, O(1) lookup: ~1 microsecond
10M keys, O(1) lookup: ~1 microsecond (same!)
100M keys, memory issues start...

Real issue: Memory, not speed.
1M keys × ~100 bytes per key = ~100MB
```

**Current Verdict:** ✅ **For reasonable scale (< 10M keys), fine. Would need redesign for larger.**

---

### 13. Memory Management: No Limits

**Current State:**
```javascript
const store = {};  // Can grow indefinitely!
const expireTime = {};
```

**Problems:**

```javascript
// Scenario: Client connects and does:
for (let i = 0; i < 1_000_000; i++) {
  SET key${i} "huge value that is 1MB each"
}

// Result: Server uses 1TB of RAM and crashes!
// Your code has: ZERO protection against this

// Real Redis has: MAXMEMORY policy
// Options:
// 1. LRU eviction (least recently used)
// 2. LFU eviction (least frequently used)
// 3. TTL-based eviction (expire keys first)
// 4. No-eviction (reject new commands)
```

**Implementation Idea:**
```javascript
const MAX_MEMORY = 100 * 1024 * 1024;  // 100MB

const getMemoryUsage = () => {
  let size = 0;
  for (const key in store) {
    size += key.length + store[key].value.length;
  }
  return size;
};

const SET_with_eviction = (args) => {
  const [key, value] = args;
  
  // Check if adding this key would exceed limit
  const newSize = key.length + value.length;
  const currentUsage = getMemoryUsage();
  
  if (currentUsage + newSize > MAX_MEMORY) {
    // Evict LRU key
    const lruKey = findLRUKey();
    delete store[lruKey];
    delete expireTime[lruKey];
  }
  
  store[key] = { type: "string", value };
  return "+OK\r\n";
};
```

**Current Verdict:** ❌ **No memory protection - can crash.**

---

## Feature Design

### 14. Command Consistency: Error Format Issue

**Current Problems:**
```javascript
// In SET/GET/DEL:
return "-Error wrong number of arguments...\r\n";  // ❌

// In TTL (different):
return ":-1\r\n";  // Integer reply

// Inconsistent! Should be:
return "-ERR wrong number of arguments...\r\n";  // ✅
return ":-1\r\n";  // ✅ (This part is correct)
```

**Redis Error Format Standard:**
```
Error reply format: -<error type> <error message>\r\n
Examples:
-ERR unknown command 'foo'
-WRONGTYPE Operation against a key holding the wrong kind of value
-NOSCRIPT No matching script. Please use EVAL.
```

**Your Code vs Redis:**
```javascript
// You:
"-Error wrong number of arguments for 'SET' command\r\n"

// Redis:
"-ERR wrong number of arguments for 'set' command\r\n"

// Differences:
// 1. "Error" vs "ERR" (you're non-standard)
// 2. case of 'SET' vs 'set' (minor)
```

**Fix All Errors:**
```javascript
const commands = {
  SET: (args) => {
    if (args.length < 2) {
      return "-ERR wrong number of arguments for 'set' command\r\n";
    }
    // ...
  },
  GET: (args) => {
    if (args.length !== 1) {
      return "-ERR wrong number of arguments for 'get' command\r\n";
    }
    // ...
  },
  // etc.
};
```

**Current Verdict:** ⚠️ **Functionally works but Redis clients might reject errors.**

---

### 15. Data Type Extensibility: Refactoring Needed

**Current Problem:**
```javascript
// To add a new command (LPUSH for lists), you need to:
// 1. Add to commandHandlers object
// 2. Duplicate validation code
// 3. Check types again
// 4. Write tests

// This doesn't scale to 200+ Redis commands
```

**Better Architecture:**

```javascript
// Create a command base class
class RedisCommand {
  constructor(name, minArgs, expectedType) {
    this.name = name;
    this.minArgs = minArgs;
    this.expectedType = expectedType;
  }
  
  validate(args) {
    if (args.length < this.minArgs) {
      return `-ERR wrong number of arguments for '${this.name.toLowerCase()}' command\r\n`;
    }
    return null;
  }
  
  execute(args, store, expireTime) {
    throw new Error('execute() must be implemented');
  }
}

// Implement specific commands
class GetCommand extends RedisCommand {
  constructor() {
    super('GET', 1, 'string');
  }
  
  execute(args, store, expireTime) {
    const [key] = args;
    if (checkExpiry(key, store, expireTime)) return '$-1\r\n';
    if (!(key in store)) return '$-1\r\n';
    if (store[key].type !== 'string') {
      return '-WRONGTYPE Operation against a key holding the wrong kind of value\r\n';
    }
    const value = store[key].value;
    return `$${value.length}\r\n${value}\r\n`;
  }
}

class SetCommand extends RedisCommand {
  constructor() {
    super('SET', 2, null);  // Can overwrite any type
  }
  
  execute(args, store, expireTime) {
    const [key, value, ...options] = args;
    
    let exSeconds = null;
    if (options.length >= 2 && options[0].toUpperCase() === 'EX') {
      exSeconds = parseInt(options[1]);
    }
    
    store[key] = { type: 'string', value };
    if (exSeconds) {
      expireTime[key] = Date.now() + exSeconds * 1000;
    }
    return '+OK\r\n';
  }
}

// Registry pattern
class CommandRegistry {
  constructor() {
    this.commands = {};
  }
  
  register(command) {
    this.commands[command.name] = command;
  }
  
  execute(commandName, args, store, expireTime) {
    const command = this.commands[commandName];
    if (!command) {
      return `-ERR unknown command '${commandName.toLowerCase()}'\r\n`;
    }
    
    const validationError = command.validate(args);
    if (validationError) return validationError;
    
    return command.execute(args, store, expireTime);
  }
}

// Usage
const registry = new CommandRegistry();
registry.register(new GetCommand());
registry.register(new SetCommand());
registry.register(new DelCommand());
// ... etc

const response = registry.execute('GET', ['mykey'], store, expireTime);
```

**Adding Lists Becomes Easy:**
```javascript
class LPushCommand extends RedisCommand {
  constructor() {
    super('LPUSH', 2, 'list');
  }
  
  execute(args, store, expireTime) {
    const [key, ...values] = args;
    
    if (!(key in store)) {
      store[key] = { type: 'list', value: [...values].reverse() };
    } else if (store[key].type !== 'list') {
      return '-WRONGTYPE Operation against a key holding the wrong kind of value\r\n';
    } else {
      store[key].value.unshift(...values.reverse());
    }
    
    return `:${store[key].value.length}\r\n`;
  }
}
```

**Current Verdict:** ❌ **Current design doesn't scale. Refactor needed for extensibility.**

---

## Development Process

### 16. Why This Approach: Design Rationale

**Q: Why use `net` module instead of `express`?**

```javascript
// Your choice (correct):
const net = require('net');  // Low-level TCP sockets

// Why it's right:
// 1. Redis uses raw TCP protocol, not HTTP
// 2. Express adds HTTP overhead (not needed)
// 3. net.js is the right abstraction level
// 4. Direct binary protocol support

// What you understood: Protocol matters!
```

**Q: Why start with strings before other types?**

```javascript
// Your approach:
// 1. Implemented PING, ECHO (simplest)
// 2. Implemented SET/GET (core string operations)
// 3. Added INCR/DECR (numeric operations)
// 4. Then EXPIRE/TTL (complex state)

// This is intelligent because:
// ✅ Strings are 50% of Redis use cases
// ✅ RESP protocol understanding with strings first
// ✅ Infrastructure (server, protocol) before data structures
// ✅ Foundation for adding lists/sets/hashes later

// This shows good progression!
```

**Q: Why implement RESP protocol?**

```javascript
// You implemented: Redis Serialization Protocol (RESP)
// Why:
// ✅ Industry standard for Redis clients
// ✅ Allows real redis-cli or node-redis to connect
// ✅ Not inventing custom protocol

// This shows production-thinking!
```

**Current Verdict:** ✅ **Your architectural decisions are sound and well-reasoned.**

---

## Summary

### What's Working Well ✅

1. **Correct protocol choice** (TCP, not HTTP)
2. **RESP implementation** (even if fragile, it's the right choice)
3. **Single-threaded model** prevents race conditions
4. **Forward-thinking data structure** (type + value)
5. **Good logging infrastructure**
6. **Test-driven approach**
7. **Code organization** (src/ structure)

### What Needs Improvement ⚠️

1. **Remove dead code** (commands.js is unused)
2. **Fix RESP parser** (handle chunked data)
3. **Add memory limits** (prevent DOS)
4. **Standardize error format** (-ERR not -Error)
5. **Complete SET command** (handle EX parameter)
6. **Add test coverage** (edge cases, special chars)
7. **Refactor for extensibility** (command registry pattern)
8. **Add connection timeouts** (prevent resource leaks)
9. **Handle integer overflow** (INCR/DECR max values)
10. **Hybrid expiry cleanup** (lazy + active)

### Priority Improvements (Recommended Order)

**High Priority:**
1. Delete `commands.js` (dead code)
2. Fix error format: `-ERR` instead of `-Error`
3. Complete SET command with EX parameter
4. Add integer overflow protection to INCR/DECR
5. Add connection idle timeout

**Medium Priority:**
6. Improve RESP parser to handle chunked data
7. Add comprehensive test coverage
8. Implement memory limit checks
9. Add hybrid expiry cleanup

**Lower Priority (For Scaling):**
10. Refactor to command registry pattern
11. Implement LRU eviction policy
12. Add monitoring/metrics commands

---

**Generated:** January 19, 2026
**Project:** Mini Redis - In-memory Key-Value Store

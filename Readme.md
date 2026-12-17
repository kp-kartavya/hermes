# Hermes — A lightweight, Redis-inspired in-memory data store.
A lightweight Redis-like in-memory key-value store built from scratch using Node.js.
This project was developed to understand how Redis works internally, including TCP communication, command parsing, data storage, key expiration, and persistence mechanisms.

## Features
- TCP-based client-server architecture
- Redis Serialization Protocol (RESP) support
- In-memory key-value storage
- Key expiration and TTL management
- Conditional SET operations (NX, XX, EX, PX)
- String and list data types
- Snapshot-based persistence
- Append-Only File (AOF) persistence
- Configurable persistence modes
- Automated test cases

## Prerequisites

- Node.js
- Docker Desktop or Redis CLI

## Getting Started

### 1. Clone the repository
```bash
git clone https://github.com/kp-kartavya/mini-redis.git
cd mini-redis
```

### 2. Start the server
```bash
npm start
```
The server runs on `127.0.0.1:6380`.

### 3. Connect to Mini Redis
Using Redis CLI:
```bash
redis-cli -p 6380
```

Alternatively, using Docker:
```bash
docker run -it --rm redis redis-cli -h host.docker.internal -p 6380
```
Ensure the server is reachable from Docker when using this option.

### 4. Execute commands
```redis
PING
SET name Kartavya
GET name
EXPIRE name 60
TTL name
```

## Supported Commands
| Category           | Commands                         |
|--------------------|----------------------------------|
| Connection         | PING, ECHO                       |
| Strings            | SET, GET, INCR, DECR             |
| Key Management     | DEL, KEYS, EXPIRE, TTL           |
| Lists              | LPUSH, RPUSH, LPOP, RPOP, LRANGE |

## Persistence
Mini Redis supports three storage modes, configurable through `config.json`:
- In-memory storage
- Snapshot-based persistence
- Append-Only File (AOF) persistence

## Running Tests
With the server running, execute:
```bash
npm test
```

## Technologies Used
- Node.js
- TCP Sockets
- JavaScript
- Redis Serialization Protocol (RESP)
- Node.js Test Runner
- Docker

## Author
Kartavya Pandey

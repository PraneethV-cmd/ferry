import { readFileSync } from "node:fs";

const bootId = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
const sockets = new Set<Bun.Socket>();
let counter = 0;

const line = () =>
  `${JSON.stringify({ boot_id: bootId, pid: process.pid, counter, time: new Date().toISOString() })}\n`;

setInterval(() => {
  counter++;
  for (const socket of sockets) socket.write(line());
}, 1000);

Bun.listen({
  hostname: "0.0.0.0",
  port: 8080,
  socket: {
    open(socket) {
      sockets.add(socket);
      socket.write(line());
    },
    close(socket) {
      sockets.delete(socket);
    },
    error(socket) {
      sockets.delete(socket);
    },
    data() {},
  },
});

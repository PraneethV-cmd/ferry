import { afterAll, expect, test } from "bun:test";

import { guestRpc } from "./guest";

const guest = Bun.listen({
  hostname: "127.0.0.1",
  port: 0,
  socket: {
    data(socket, chunk) {
      const req = JSON.parse(chunk.toString());
      socket.write(`${JSON.stringify({ ok: true, stdout: req.command })}\n`);
      socket.end();
    },
  },
});

afterAll(() => guest.stop(true));

test("resolves with the guest reply even when the guest closes right after", async () => {
  expect(
    await guestRpc("127.0.0.1", { op: "exec", command: "uptime", background: false }, guest.port),
  ).toEqual({
    ok: true,
    stdout: "uptime",
  });
});

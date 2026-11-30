import { afterAll, expect, test } from "bun:test";

import { Proxy } from "./proxy";

const upstream = (name: string) =>
  Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open: (socket) => void socket.write(`${name}\n`),
      data: (socket, chunk) => void socket.write(`${name}:${chunk}`),
    },
  });

const a = upstream("a");
const b = upstream("b");
const proxy = new Proxy(0);

afterAll(() => {
  proxy.close();
  a.stop(true);
  b.stop(true);
});

test("one client connection survives a target switch", async () => {
  proxy.setTarget("127.0.0.1", a.port);
  const port = proxy.listen();

  let received = "";
  const client = await Bun.connect({
    hostname: "127.0.0.1",
    port,
    socket: { data: (_, chunk) => void (received += chunk.toString()) },
  });

  const waitFor = async (text: string) => {
    for (let i = 0; i < 100 && !received.includes(text); i++) await Bun.sleep(20);
    expect(received).toContain(text);
  };

  await waitFor("a\n");
  client.write("ping");
  await waitFor("a:ping");

  proxy.setTarget("127.0.0.1", b.port);
  await waitFor("b\n");
  client.write("pong");
  await waitFor("b:pong");
  client.end();
});

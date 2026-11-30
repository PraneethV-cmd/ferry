import type { AppRouterClient } from "@ferry/api/routers/index";
import type { GuestEvent } from "@ferry/api/routers/sandboxes";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";

export const SERVER_URL = process.env.SERVER_URL ?? "http://127.0.0.1:3000";
export const GUEST_SERVER = "/opt/ferry/counter";

export async function connect(): Promise<AppRouterClient> {
  const email = process.env.FERRY_EMAIL ?? "demo@ferry.local";
  const password = process.env.FERRY_PASSWORD ?? "ferry-demo-password";
  const post = (path: string, body: object) =>
    fetch(`${SERVER_URL}/api/auth/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  let res = await post("sign-in/email", { email, password });
  if (!res.ok) res = await post("sign-up/email", { email, password, name: "ferry demo" });
  const token = res.headers.get("set-auth-token");
  if (!token) throw new Error(`auth failed: ${res.status} ${await res.text()}`);

  return createORPCClient(
    new RPCLink({ url: `${SERVER_URL}/rpc`, headers: { authorization: `Bearer ${token}` } }),
  );
}

export type Received = GuestEvent & { receivedAt: number };

export async function openStream(port: number, sink: Received[], attempts = 20) {
  let buffer = "";
  for (let attempt = 1; ; attempt++) {
    const socket = await Bun.connect({
      hostname: "127.0.0.1",
      port,
      socket: {
        data(_, chunk) {
          buffer += chunk.toString();
          for (let nl = buffer.indexOf("\n"); nl >= 0; nl = buffer.indexOf("\n")) {
            sink.push({ ...JSON.parse(buffer.slice(0, nl)), receivedAt: Date.now() });
            buffer = buffer.slice(nl + 1);
          }
        },
      },
    }).catch((error: unknown) => {
      if (attempt >= attempts) throw error;
      return null;
    });
    if (socket) return socket;
    await Bun.sleep(500);
  }
}

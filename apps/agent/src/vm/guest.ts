import { ExecResult } from "@ferry/agent-contract";

export const GUEST_AGENT_PORT = 9000;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function guestRpc(
  hostname: string,
  req: Record<string, unknown>,
  port = GUEST_AGENT_PORT,
): Promise<ExecResult> {
  const { promise, resolve, reject } = Promise.withResolvers<ExecResult>();
  let buffer = "";
  const connecting = Bun.connect({
    hostname,
    port,
    socket: {
      open: (socket) => void socket.write(`${JSON.stringify(req)}\n`),
      data(socket, chunk) {
        buffer += chunk.toString();
        const nl = buffer.indexOf("\n");
        if (nl < 0) return;
        const reply = ExecResult.safeParse(parseJson(buffer.slice(0, nl)));
        if (reply.success) resolve(reply.data);
        else reject(new Error("malformed guest reply"));
        socket.end();
      },
      error: (_, error) => reject(error),
      close: () => reject(new Error("guest closed the connection")),
    },
  });
  connecting.catch(reject);
  const timer = setTimeout(() => {
    reject(new Error("guest rpc timeout"));
    void connecting.then(
      (socket) => socket.terminate(),
      () => {},
    );
  }, 5000);
  return promise.finally(() => clearTimeout(timer));
}

export async function tcpProbe(hostname: string, port: number, timeoutMs = 800) {
  const connecting = Bun.connect({ hostname, port, socket: { data() {} } });
  const socket = await Promise.race([connecting, Bun.sleep(timeoutMs).then(() => null)]).catch(
    () => null,
  );
  if (socket) socket.end();
  else
    void connecting.then(
      (late) => late.end(),
      () => {},
    );
  return socket !== null;
}

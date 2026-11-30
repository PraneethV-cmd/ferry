import { mkdir } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

const Request = z.discriminatedUnion("op", [
  z.object({ op: z.literal("write"), path: z.string().startsWith("/"), content_b64: z.base64() }),
  z.object({ op: z.literal("exec"), command: z.string().min(1), background: z.boolean() }),
]);

export async function handle(line: string) {
  const parsed = Request.safeParse(JSON.parse(line));
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "bad request" };
  const req = parsed.data;

  if (req.op === "write") {
    await mkdir(path.dirname(req.path), { recursive: true });
    await Bun.write(req.path, Buffer.from(req.content_b64, "base64"));
    return { ok: true };
  }

  if (req.background) {
    const proc = Bun.spawn(["sh", "-c", req.command], { stdio: ["ignore", "ignore", "ignore"] });
    return { ok: true, pid: proc.pid };
  }

  const proc = Bun.spawn(["sh", "-c", req.command], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { ok: code === 0, code, stdout, stderr };
}

if (import.meta.main) {
  Bun.listen<{ buffer: string }>({
    hostname: "0.0.0.0",
    port: 9000,
    socket: {
      open(socket) {
        socket.data = { buffer: "" };
      },
      async data(socket, chunk) {
        socket.data.buffer += chunk.toString();
        let nl: number;
        while ((nl = socket.data.buffer.indexOf("\n")) >= 0) {
          const line = socket.data.buffer.slice(0, nl);
          socket.data.buffer = socket.data.buffer.slice(nl + 1);
          const reply = await handle(line).catch((e: unknown) => ({ ok: false, error: String(e) }));
          socket.write(`${JSON.stringify(reply)}\n`);
        }
      },
    },
  });
}

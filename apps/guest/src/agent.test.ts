import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { handle } from "./agent";

test("writes a file and reads it back with exec", async () => {
  const file = path.join(await mkdtemp(path.join(tmpdir(), "guest-")), "nested/marker");
  const content_b64 = Buffer.from("hello").toString("base64");

  expect(await handle(JSON.stringify({ op: "write", path: file, content_b64 }))).toEqual({
    ok: true,
  });
  expect(
    await handle(JSON.stringify({ op: "exec", command: `cat ${file}`, background: false })),
  ).toMatchObject({
    ok: true,
    stdout: "hello",
  });
});

test("rejects unknown operations and relative paths", async () => {
  expect(await handle(JSON.stringify({ op: "reboot" }))).toMatchObject({ ok: false });
  expect(
    await handle(JSON.stringify({ op: "write", path: "etc/x", content_b64: "" })),
  ).toMatchObject({
    ok: false,
  });
});

test("reports a failing command's exit code", async () => {
  expect(
    await handle(JSON.stringify({ op: "exec", command: "exit 3", background: false })),
  ).toMatchObject({
    ok: false,
    code: 3,
  });
});

import { rm } from "node:fs/promises";
import path from "node:path";

import { paths } from "../config";

export const vmDir = (id: string) => path.join(paths.vms, id);
export const snapshotDir = (id: string) => path.join(vmDir(id), "snapshot");
export const sockPath = (id: string) => path.join(vmDir(id), "fc.sock");
export const logPath = (id: string) => path.join(vmDir(id), "fc.log");
export const diskPath = (id: string) => path.join(paths.disks, `${id}.ext4`);

export async function cloneRootfs(id: string) {
  await Bun.write(diskPath(id), Bun.file(paths.rootfsTemplate));
  return diskPath(id);
}

export async function dirSize(dir: string) {
  let total = 0;
  for await (const file of new Bun.Glob("**/*").scan({ cwd: dir, onlyFiles: true })) {
    total += Bun.file(path.join(dir, file)).size;
  }
  return total;
}

export async function removeVmFiles(id: string) {
  await rm(vmDir(id), { recursive: true, force: true });
  await rm(diskPath(id), { force: true });
  await rm(`${diskPath(id)}.tmp`, { force: true });
}

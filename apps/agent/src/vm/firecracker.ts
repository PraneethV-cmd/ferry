import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import { paths } from "../config";
import { inNetns } from "./net";

const GUEST_MAC = "06:00:AC:10:00:02";

async function fc(sock: string, method: "PUT" | "PATCH", route: string, body: unknown) {
  const res = await fetch(`http://localhost${route}`, {
    unix: sock,
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw new Error(`firecracker ${method} ${route} -> ${res.status}: ${await res.text()}`);
}

async function waitForSocket(sock: string, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await fetch("http://localhost/version", { unix: sock }).then(
      (res) => res.ok,
      () => false,
    );
    if (ready) return;
    await Bun.sleep(50);
  }
  throw new Error(`firecracker socket ${sock} not ready after ${timeoutMs}ms`);
}

export type FcProcess = Bun.Subprocess;

export interface VmSpec {
  slot: number;
  sock: string;
  id: string;
  rootfsPath: string;
  vcpus: number;
  memMb: number;
  logPath: string;
}

async function spawnFc(o: VmSpec): Promise<FcProcess> {
  await mkdir(path.dirname(o.logPath), { recursive: true });
  await rm(o.sock, { force: true });
  const log = Bun.file(o.logPath);
  const proc = Bun.spawn(inNetns(o.slot, [paths.firecracker, "--api-sock", o.sock, "--id", o.id]), {
    stdio: ["ignore", log, log],
  });
  await waitForSocket(o.sock);
  return proc;
}

async function configure(o: VmSpec, steps: () => Promise<void>) {
  const proc = await spawnFc(o);
  try {
    await steps();
    return proc;
  } catch (error) {
    proc.kill("SIGKILL");
    throw error;
  }
}

export const bootVm = (o: VmSpec) =>
  configure(o, async () => {
    await fc(o.sock, "PUT", "/boot-source", {
      kernel_image_path: paths.kernel,
      boot_args: "console=ttyS0 reboot=k panic=1 pci=off",
    });
    await fc(o.sock, "PUT", "/drives/rootfs", {
      drive_id: "rootfs",
      path_on_host: o.rootfsPath,
      is_root_device: true,
      is_read_only: false,
    });
    await fc(o.sock, "PUT", "/machine-config", { vcpu_count: o.vcpus, mem_size_mib: o.memMb });
    await fc(o.sock, "PUT", "/network-interfaces/eth0", {
      iface_id: "eth0",
      host_dev_name: "tap0",
      guest_mac: GUEST_MAC,
    });
    await fc(o.sock, "PUT", "/actions", { action_type: "InstanceStart" });
  });

export const pauseVm = (sock: string) => fc(sock, "PATCH", "/vm", { state: "Paused" });
export const resumeVm = (sock: string) => fc(sock, "PATCH", "/vm", { state: "Resumed" });

export async function createSnapshot(sock: string, dir: string) {
  await mkdir(dir, { recursive: true });
  await fc(sock, "PUT", "/snapshot/create", {
    snapshot_type: "Full",
    snapshot_path: path.join(dir, "vmstate"),
    mem_file_path: path.join(dir, "memfile"),
  });
}

export const restoreVm = (o: VmSpec, snapshotDir: string) =>
  configure(o, () =>
    fc(o.sock, "PUT", "/snapshot/load", {
      snapshot_path: path.join(snapshotDir, "vmstate"),
      mem_backend: { backend_path: path.join(snapshotDir, "memfile"), backend_type: "File" },
      resume_vm: false,
      enable_diff_snapshots: false,
    }),
  );

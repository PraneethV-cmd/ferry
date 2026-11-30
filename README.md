# Ferry

**Move a running virtual machine to another host without stopping it.**

Ferry live-migrates [Firecracker](https://firecracker-microvm.github.io/) microVMs between worker hosts. The process inside the VM keeps running: same memory, same PID, same state. A connected client sees a short pause and never reconnects.

---

## How a migration works

```
 client ──► proxy (stable port) ──► VM on worker-a
                                     │  1. pause + snapshot memory and disk
                                     │  2. worker-b pulls the snapshot
                                     ▼  3. worker-b restores and resumes it
 client ──► proxy (same port)   ──► VM on worker-b
                                     4. proxy switches over, worker-a shuts its copy down
```

If anything fails before step 4, the original VM resumes and nothing is lost. Postgres guarantees at most one migration per VM at a time.

---

## Stack

Everything runs on **Bun**: the server, the worker agents, the dashboard, the tests, and even the programs inside the VM.

| Layer     | Tech                            |
| --------- | ------------------------------- |
| Runtime   | Bun                             |
| API       | Hono + oRPC (end-to-end types)  |
| Auth      | Better-Auth                     |
| Database  | PostgreSQL + Drizzle (Bun.sql)  |
| Dashboard | SvelteKit (Svelte 5) + Tailwind |
| Monorepo  | Turborepo                       |
| Lint      | Oxlint + Oxfmt                  |
| Deploy    | Docker Compose                  |

---

## Requirements

Firecracker needs a Linux machine with **KVM** (`/dev/kvm`).

- **Linux server or cloud VM with KVM:** just Docker.
- **Mac (Apple M3 or newer):** Docker Desktop and OrbStack don't expose KVM. Use Lima's Docker VM with nested virtualization:

  ```bash
  limactl start --name=ferry --vm-type=vz --nested-virt template:docker-rootful
  docker context create ferry --docker "host=unix://$HOME/.lima/ferry/sock/docker.sock"
  docker context use ferry
  ```

  That's the only Mac-specific step. Everything below is the same everywhere.

---

## Quick start

**1. Install**

```bash
bun install
```

**2. Create the env files** (`openssl rand -hex 24` makes a good secret):

```bash
# apps/server/.env
BETTER_AUTH_SECRET=<secret>
BETTER_AUTH_URL=http://localhost:3000
CORS_ORIGIN=http://localhost:3001
DATABASE_URL=postgresql://postgres:password@localhost:5432/ferry
AGENT_TOKEN=<another secret>
ENABLE_FAULT_INJECTION=true

# apps/agent/.env
AGENT_TOKEN=<same as above>

# apps/web/.env
PUBLIC_SERVER_URL=http://localhost:3000
```

**3. Start everything**

```bash
bun run up
```

This starts Postgres, the API (`:3000`), the dashboard (`:3001`), and two worker agents. The first build downloads Firecracker and builds the VM image, so it takes a few minutes.

**4. Try it**

Open http://localhost:3001, sign up, click **Provision VM**, then **Migrate**.

Or run the scripted demo:

```bash
bun run demo
```

```
VM pause time         : 2057 ms
bytes moved           : 1388.3 MB
boot_id continuous    : YES
pid continuous        : YES (210)
counter progressed    : YES (0 … 10)

RESULT: REAL MIGRATION - same process moved
```

---

## Developing

Run the API and dashboard with hot reload, and keep the agents in Docker:

```bash
docker compose up -d postgres agent-a agent-b
bun run dev        # API on :3000, dashboard on :5173
```

For this, set `CORS_ORIGIN=http://localhost:5173` in `apps/server/.env`.

| Command               | What it does                                   |
| --------------------- | ---------------------------------------------- |
| `bun run up`          | Build and start everything in Docker           |
| `bun run down`        | Stop everything                                |
| `bun run logs`        | Follow logs                                    |
| `bun run dev`         | API + dashboard with hot reload                |
| `bun run demo`        | Scripted migration with a report               |
| `bun run test`        | Unit + database tests (needs Postgres, no KVM) |
| `bun run test:live`   | Failure tests against running agents           |
| `bun run check`       | Lint + format check                            |
| `bun run check-types` | Type-check every package                       |
| `bun run db:generate` | Create a SQL migration after schema changes    |

---

## Project layout

```
apps/
  server/          control plane: HTTP, auth, oRPC, boot recovery
  agent/           worker agent: drives Firecracker; Dockerfile builds the VM image
  guest/           programs inside the VM (Bun, compiled to binaries)
  web/             SvelteKit dashboard
packages/
  api/             oRPC routers, migration state machine, TCP proxy
  agent-contract/  typed contract between server and agents
  auth/            Better-Auth setup
  db/              Drizzle schema + SQL migrations
  config/          shared tsconfig
e2e/               demo + live reliability tests
```

---

## Configuration

Each app validates its env at startup with [varlock](https://varlock.dev) against its `.env.schema`.

**Server** (`apps/server/.env`)

| Variable                 | Default                                     | Purpose                          |
| ------------------------ | ------------------------------------------- | -------------------------------- |
| `DATABASE_URL`           | (required)                                  | Postgres connection              |
| `BETTER_AUTH_SECRET`     | (required)                                  | Session signing key              |
| `BETTER_AUTH_URL`        | (required)                                  | Public URL of the API            |
| `CORS_ORIGIN`            | (required)                                  | Dashboard URL                    |
| `AGENT_TOKEN`            | (required)                                  | Shared secret with the agents    |
| `WORKERS`                | `worker-a=http://127.0.0.1:7001,worker-b=…` | Name and URL of each worker      |
| `PROXY_PORT_BASE`        | `9100`                                      | First client-facing proxy port   |
| `ENABLE_FAULT_INJECTION` | `false`                                     | Allows the "demo failure" button |

**Agent** (`apps/agent/.env`)

| Variable            | Default     | Purpose                                        |
| ------------------- | ----------- | ---------------------------------------------- |
| `AGENT_TOKEN`       | (required)  | Must match the server                          |
| `AGENT_NAME`        | `worker-a`  | Name used in `WORKERS`                         |
| `AGENT_PORT`        | `7001`      | HTTP port                                      |
| `AGENT_INDEX`       | `0`         | Keeps names and subnets apart on a shared host |
| `AGENT_PUBLIC_HOST` | `127.0.0.1` | Address the server uses to reach VMs           |

---

## API

The dashboard, the demo, and any client share one typed oRPC router. Every call needs a signed-in user; non-browser clients send `Authorization: Bearer <token>`.

| Procedure                              | Does                                                  |
| -------------------------------------- | ----------------------------------------------------- |
| `regions`                              | Lists workers and whether they're online              |
| `sandboxes.create`                     | Boots a VM on a worker                                |
| `sandboxes.exec` / `writeFile`         | Runs a command / writes a file in the VM              |
| `sandboxes.expose`                     | Puts a VM port behind a stable proxy port             |
| `sandboxes.events`                     | Live stream of the VM's output                        |
| `sandboxes.pause` / `resume` / `reset` | VM lifecycle                                          |
| `migrations.start`                     | Starts a migration (repeat calls return the same one) |
| `migrations.watch`                     | Live migration progress                               |
| `migrations.cancel`                    | Cancels and rolls back                                |
| `migrations.list`                      | History with per-phase timings                        |

Interactive docs: http://localhost:3000/api-reference

```ts
const sandbox = await api.sandboxes.create({ region: "worker-a", cpu: 2, memoryMb: 512 });
const started = await api.migrations.start({ sandboxId: sandbox.id, destination: "worker-b" });
for await (const m of await api.migrations.watch({ id: started.id })) console.log(m.phase);
```

---

## Testing

- **`bun run test`** needs only Postgres (`bun run db:start`). It covers the migration state machine against a real database, the proxy keeping one client connection across a switch, the guest agent, and input validation.
- **`bun run test:live`** needs the agents running. It covers A→B, B→A under load, a destination killed mid-transfer, and an offline destination. It stops `agent-b` on purpose, so run `bun run up` afterwards.

---

## Running across real hosts

1. Run `agent-a` / `agent-b` from `docker-compose.yml` on separate KVM hosts with the same `AGENT_TOKEN`.
2. Set `AGENT_PUBLIC_HOST` on each to an address the server can reach.
3. List them in the server's `WORKERS`.

Snapshots travel agent-to-agent over HTTP, so nothing else changes.

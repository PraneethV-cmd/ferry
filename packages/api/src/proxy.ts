type Pipe = { upstream?: Bun.Socket };

export class Proxy {
  private target: { hostname: string; port: number } | null = null;
  private server?: Bun.TCPSocketListener<Pipe>;
  private readonly clients = new Set<Bun.Socket<Pipe>>();

  constructor(readonly port: number) {}

  listen() {
    this.server = Bun.listen<Pipe>({
      hostname: "0.0.0.0",
      port: this.port,
      socket: {
        open: (client) => {
          client.data = {};
          this.clients.add(client);
          void this.relay(client);
        },
        data: (client, chunk) => void client.data.upstream?.write(chunk),
        close: (client) => {
          this.clients.delete(client);
          client.data.upstream?.end();
        },
      },
    });
    return this.server.port;
  }

  close() {
    this.server?.stop(true);
  }

  setTarget(hostname: string, port: number) {
    this.target = { hostname, port };
    for (const client of this.clients) client.data.upstream?.terminate();
  }

  private async relay(client: Bun.Socket<Pipe>) {
    while (this.clients.has(client)) {
      if (!this.target) {
        await Bun.sleep(50);
        continue;
      }
      const closed = Promise.withResolvers<void>();
      const upstream = await Bun.connect({
        ...this.target,
        socket: {
          data: (_, chunk) => void client.write(chunk),
          close: () => closed.resolve(),
          error: () => closed.resolve(),
        },
      }).catch(() => null);
      if (upstream) {
        client.data.upstream = upstream;
        await closed.promise;
        client.data.upstream = undefined;
      }
      if (this.clients.has(client)) await Bun.sleep(100);
    }
  }
}

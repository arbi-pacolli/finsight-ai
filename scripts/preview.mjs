import http from "node:http";
import next from "next";
const app = next({
  dev: process.argv.includes("--dev"),
  hostname: "127.0.0.1",
});
await app.prepare();
const server = http.createServer(app.getRequestHandler());
// An OS-assigned ephemeral port avoids claiming an unregistered shared-VM port.
const port = process.env.PORT ? Number(process.env.PORT) : 0;
if (!Number.isInteger(port) || port < 0 || port > 65535)
  throw new Error("Invalid preview port.");
server.listen(port, "127.0.0.1", () =>
  console.log(`FINSIGHT_PREVIEW_PORT=${server.address().port}`),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => server.close(() => process.exit(0)));

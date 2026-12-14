import { Queue } from "bullmq";

const redisUrl = new URL(process.env.REDIS_URL ?? "redis://localhost:6379");

const connection = {
  host: redisUrl.hostname,
  port: Number(redisUrl.port || 6379),
};

const heartbeatQueue = new Queue("system-heartbeat", { connection });

heartbeatQueue.on("error", (err) => {
  console.error(JSON.stringify({ level: "error", service: "worker", msg: err.message }));
});

async function startWorker() {
  console.info(
    JSON.stringify({
      level: "info",
      service: "worker",
      msg: "Connecting BullMQ worker runtime",
      redisHost: connection.host,
      redisPort: connection.port,
    }),
  );
  await heartbeatQueue.waitUntilReady();
  console.info(
    JSON.stringify({
      level: "info",
      service: "worker",
      msg: "BullMQ worker runtime ready",
      redisHost: connection.host,
      redisPort: connection.port,
    }),
  );
}

const keepAlive = setInterval(() => {
  // Keeps the worker event loop alive until job processors are registered in Phase 2.
}, 60_000);

const shutdown = async () => {
  clearInterval(keepAlive);
  await heartbeatQueue.close();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

void startWorker().catch((err) => {
  console.error(
    JSON.stringify({
      level: "error",
      service: "worker",
      msg: err instanceof Error ? err.message : String(err),
    }),
  );
});

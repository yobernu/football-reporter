import { app } from "./app";

const port = Number(process.env.API_PORT ?? 3000);

app.listen(port, () => {
  console.info(JSON.stringify({ level: "info", service: "api", msg: "listening", port }));
});

const shutdown = async () => {
  await app.stop();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

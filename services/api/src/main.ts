import { API_ENV_REQUIREMENTS, EnvironmentError, assertEnvironment } from "@football-reporter/core";

// Before anything connects. A service that boots with a missing store or a weak session secret
// fails later, further from the cause, and in the secret's case may not visibly fail at all.
try {
  assertEnvironment(API_ENV_REQUIREMENTS);
} catch (error) {
  if (error instanceof EnvironmentError) {
    console.error(
      JSON.stringify({
        level: "fatal",
        service: "api",
        problems: error.problems,
        msg: error.message,
      }),
    );
    process.exit(1);
  }
  throw error;
}

const { app } = await import("./app");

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

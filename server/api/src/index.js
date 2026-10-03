import { createApp } from "./app.js";
import { config } from "./config.js";
import { startScheduler } from "./scheduler.js";

const server = createApp().listen(config.port, () => console.log(`jobsNow listening on :${config.port}`));
if (config.scheduler) startScheduler();

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => server.close(() => process.exit(0)));
}

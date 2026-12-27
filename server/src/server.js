import http from "node:http";
import mongoose from "mongoose";
import app from "./app.js";
import { env } from "./config.js";
import { attachSockets } from "./sockets/index.js";
import { stopRealtime } from "./services/social.js";
import { cleanupMedia } from "./routes/media.js";
import { Call, Setting, User } from "./models.js";

await mongoose.connect(env.MONGODB_URI);
await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
if (!(await Setting.findOne({ key: "migrated:previews_default_v1" }))) {
  await User.updateMany(
    { "notifications.previews": false },
    { $set: { "notifications.previews": true } },
  );
  await Setting.findOneAndUpdate(
    { key: "migrated:previews_default_v1" },
    { key: "migrated:previews_default_v1", value: true },
    { upsert: true },
  );
}
await Call.updateMany(
  {
    status: "ringing",
    createdAt: { $lt: new Date(Date.now() - 45_000) },
  },
  { status: "missed", endedAt: new Date() },
);
const server = http.createServer(app);
const io = attachSockets(server);
server.listen(env.PORT, () =>
  console.log(`Keep in Touch API listening on port ${env.PORT}`),
);
const job = setInterval(
  () => cleanupMedia().catch(() => console.error("Media cleanup failed")),
  3600000,
);
async function shutdown() {
  clearInterval(job);
  stopRealtime();
  await new Promise((resolve) => io.close(resolve));
  await mongoose.disconnect();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

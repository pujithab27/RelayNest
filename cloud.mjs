import { createServer } from "node:http";
import { handle } from "./server.mjs";
if (!process.env.BUCKET_NAME)
  throw new Error("Connect private S3 storage first");
createServer((req, res) => handle(req, res)).listen(
  Number(process.env.PORT || 3000),
  process.env.HOST || "127.0.0.1",
);

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { handle } from "./server.mjs";

// The local demo stores encrypted bytes in memory. It never calls S3.
const objects = new Map();
function fail(httpStatusCode) {
  throw { $metadata: { httpStatusCode } };
}
const memory = {
  async send({ constructor, input }) {
    const { Key, Body, Metadata, IfMatch } = input;
    const obj = objects.get(Key);
    if (constructor.name === "PutObjectCommand") {
      if (obj) fail(412);
      objects.set(Key, { Body, Metadata, ETag: randomUUID() });
      return {};
    }
    if (!obj) fail(404);
    if (IfMatch && IfMatch !== obj.ETag) fail(412);
    switch (constructor.name) {
      case "HeadObjectCommand":
        return { Metadata: obj.Metadata, ETag: obj.ETag };
      case "GetObjectCommand":
        return { Body: { transformToByteArray: () => obj.Body } };
      case "DeleteObjectCommand":
        objects.delete(Key);
        return {};
      default:
        fail(400);
    }
  },
};
const files = new Map([
  ["/", "text/html"],
  ["/transfer.js", "text/javascript"],
  ["/relaynest.svg", "image/svg+xml"],
]);
createServer(async (req, res) => {
  if (req.url.startsWith("/api/")) return handle(req, res, memory);
  if (!files.has(req.url)) {
    res.writeHead(404);
    return res.end();
  }
  const file = req.url === "/" ? "/index.html" : req.url;
  res.setHeader("Content-Type", files.get(req.url) + "; charset=utf-8");
  res.end(await readFile(new URL("./public" + file, import.meta.url)));
}).listen(3344, "127.0.0.1", () =>
  console.log("RelayNest http://127.0.0.1:3344"),
);

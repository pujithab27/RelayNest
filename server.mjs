import { randomBytes, randomInt, createHash } from "node:crypto";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

const client = new S3Client({
  region: process.env.BUCKET_REGION || "ap-southeast-2",
});
const Bucket = process.env.BUCKET_NAME;
const secret = () => randomBytes(24).toString("hex");
const hash = (x) => createHash("sha256").update(x).digest("hex");
const max = 1048576 + 1024;
const day = 86400000;

export async function handle(req, res, store = client) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const send = (status, obj = {}) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  try {
    if (req.url === "/api/share" && req.method === "POST") {
      if (req.headers["content-type"] !== "application/octet-stream")
        return send(415);
      const ttl = Number(req.headers["x-minutes"]);
      if (![15, 60, 1440].includes(ttl)) return send(400);
      let length = 0;
      const chunks = [];
      for await (const chunk of req) {
        length += chunk.length;
        if (length > max) return send(413);
        chunks.push(chunk);
      }
      if (length < 30) return send(400);
      const token = secret(),
        owner = secret(),
        expires = Date.now() + ttl * 60000;
      // Conditional writes bound the demo to 100 occupied slots per UTC day.
      const first = randomInt(100);
      for (let attempt = 0; attempt < 5; attempt++) {
        const id =
          Math.floor(Date.now() / day) + "-" + ((first + attempt) % 100);
        try {
          await store.send(
            new PutObjectCommand({
              Bucket,
              Key: "drops/" + id,
              Body: Buffer.concat(chunks),
              IfNoneMatch: "*",
              ContentType: "application/octet-stream",
              Metadata: {
                read: hash(token),
                owner: hash(owner),
                expires: String(expires),
              },
            }),
          );
          return send(201, { id, token, owner, expires });
        } catch (e) {
          if (e.$metadata?.httpStatusCode !== 412) throw e;
        }
      }
      return send(429);
    }
    const match = /^\/api\/share\/(\d{5}-\d{1,2})$/.exec(req.url);
    if (!match || !["GET", "DELETE"].includes(req.method)) return send(404);
    const token = req.headers["x-access"];
    if (!/^[a-f0-9]{48}$/.test(token || "")) return send(403);
    const ref = { Bucket, Key: "drops/" + match[1] };
    const head = await store.send(new HeadObjectCommand(ref));
    const meta = head.Metadata,
      removing = req.method === "DELETE";
    if (hash(token) !== meta[removing ? "owner" : "read"]) return send(403);
    if (removing) {
      await store.send(new DeleteObjectCommand({ ...ref, IfMatch: head.ETag }));
      return send(200);
    }
    if (!(Number(meta.expires) > Date.now())) return send(410);
    const object = await store.send(
      new GetObjectCommand({ ...ref, IfMatch: head.ETag }),
    );
    const bytes = await object.Body.transformToByteArray();
    res.writeHead(200, { "Content-Type": "application/octet-stream" });
    res.end(bytes);
  } catch (e) {
    if ([404, 412].includes(e.$metadata?.httpStatusCode)) return send(404);
    console.error("Storage request failed", e.name);
    send(503);
  }
}

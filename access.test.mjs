import assert from "node:assert/strict";
import { createServer } from "node:http";
process.env.NODE_ENV = "test";
const { handle } = await import("./server.mjs");
let item;
const store = {
  async send(command) {
    const kind = command.constructor.name;
    if (kind === "PutObjectCommand") {
      item = command.input;
      return {};
    }
    if (!item) throw { $metadata: { httpStatusCode: 404 } };
    if (kind === "HeadObjectCommand") return item;
    if (kind === "DeleteObjectCommand") {
      item = null;
      return {};
    }
    return { Body: { transformToByteArray: () => item.Body } };
  },
};
const server = createServer((req, res) => handle(req, res, store));
server.listen(0, "127.0.0.1", async () => {
  try {
    const base = "http://127.0.0.1:" + server.address().port + "/api/share";
    const put = (length) =>
      fetch(base, {
        method: "POST",
        headers: {
          "x-minutes": "15",
          "content-type": "application/octet-stream",
        },
        body: Buffer.alloc(length),
      });
    assert.equal((await put(1100000)).status, 413);
    const { id, token, owner } = await (await put(100)).json();
    const check = async (method, key, status) =>
      assert.equal(
        (await fetch(base + "/" + id, { method, headers: { "x-access": key } }))
          .status,
        status,
      );
    await check("GET", "bad", 403);
    await check("GET", owner, 403);
    await check("GET", token, 200);
    await check("DELETE", token, 403);
    item.Metadata.expires = "1";
    await check("GET", token, 410);
    await check("DELETE", owner, 200);
    await check("GET", token, 404);
    console.log("PASS size, access separation, expiry, revoke");
  } finally {
    server.close();
  }
});

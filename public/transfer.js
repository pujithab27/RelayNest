const $ = (id) => document.getElementById(id);
const show = (text) => ($("state").textContent = text);
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const utf = new TextEncoder();
const params = new URLSearchParams(location.hash.slice(1));
const incoming = location.hash.length > 1;
let file, share;
function choose(f) {
  file = f;
  $("name").textContent = f?.name || "Choose a file";
  show("");
}
$("file").onchange = (e) => choose(e.target.files[0]);
$("drop").ondragover = (e) => e.preventDefault();
$("drop").ondrop = (e) => {
  e.preventDefault();
  choose(e.dataTransfer.files[0]);
};
async function key(seed, pass, salt) {
  const material = await crypto.subtle.importKey(
    "raw",
    utf.encode(seed + ":" + pass),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
function allowed(name) {
  return /^[^\x00-\x1f/\\:\u202a-\u202e]{1,200}\.(txt|png|jpg|jpeg|pdf)$/i.test(
    name,
  );
}
async function send(pass) {
  if (!file || !allowed(file.name) || file.size > 1048576 || !file.size)
    return show("Choose a supported, nonempty file up to 1 MB.");
  if (pass && pass.length < 8) return show("Use at least 8 characters.");
  const seed = Array.from(random(32), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const salt = random(16),
    iv = random(12);
  const plain = await new Blob([file.name, "\n", file]).arrayBuffer();
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await key(seed, pass, salt),
    plain,
  );
  const response = await fetch("/api/share", {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Minutes": $("ttl").value,
    },
    body: new Blob([salt, iv, cipher]),
  });
  if (!response.ok)
    return show(
      response.status === 429
        ? "Demo is full. Try again tomorrow."
        : "Upload failed. Please try again.",
    );
  share = await response.json();
  $("url").value =
    location.origin +
    "/#" +
    new URLSearchParams({
      id: share.id,
      t: share.token,
      k: seed,
      p: pass ? "1" : "0",
    });
  $("expiry").textContent =
    "Expires " + new Date(share.expires).toLocaleString();
  $("ready").hidden = false;
  for (const el of ["go", "send", "passlabel"]) $(el).hidden = true;
  $("pass").value = "";
  show("");
}
async function receive(pass) {
  const id = params.get("id");
  if (!/^\d{5}-\d{1,2}$/.test(id)) return show("Invalid link.");
  const r = await fetch("/api/share/" + id, {
    headers: { "X-Access": params.get("t") },
  });
  if (!r.ok) return show("Link expired, revoked or unavailable.");
  const data = new Uint8Array(await r.arrayBuffer());
  const k = await key(params.get("k"), pass, data.slice(0, 16));
  let plain;
  try {
    plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: data.slice(16, 28) },
        k,
        data.slice(28),
      ),
    );
  } catch {
    return show("Incorrect password or damaged link.");
  }
  const split = plain.indexOf(10);
  const name = new TextDecoder().decode(plain.slice(0, split));
  if (split < 1 || !allowed(name)) return show("Unsupported file.");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([plain.slice(split + 1)], { type: "application/octet-stream" }),
  );
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  show("Download started.");
}
if (incoming) {
  $("send").hidden = true;
  $("receive").hidden = false;
  $("go").textContent = "Decrypt & download";
  $("caption").textContent = "Password";
  $("passlabel").hidden = params.get("p") !== "1";
}
$("go").onclick = async () => {
  $("go").disabled = true;
  show("Working…");
  try {
    await (incoming ? receive : send)($("pass").value);
  } catch {
    show("Transfer unavailable. Try again.");
  } finally {
    $("go").disabled = false;
  }
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("url").value);
    show("Link copied.");
  } catch {
    $("url").select();
    show("Press Ctrl+C to copy.");
  }
};
$("revoke").onclick = async () => {
  try {
    const r = await fetch("/api/share/" + share.id, {
      method: "DELETE",
      headers: { "X-Access": share.owner },
    });
    if (!r.ok) throw Error();
    for (const id of ["copy", "revoke", "url"]) $(id).disabled = true;
    $("url").value = "";
    $("expiry").textContent = "Link revoked.";
    show("");
  } catch {
    show("Could not revoke the link. Try again.");
  }
};

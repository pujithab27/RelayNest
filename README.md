# RelayNest

[![Verify](https://github.com/pujithab27/RelayNest/actions/workflows/verify.yml/badge.svg)](https://github.com/pujithab27/RelayNest/actions/workflows/verify.yml)

**Send a small file without creating an account.** The browser encrypts the filename and bytes before upload. The sender can set an expiry, add a password and revoke the link while the sender tab remains open.

[Live production site](https://relaynest.amplify.app) · [Browser encryption](public/transfer.js) · [API](server.mjs) · [Access tests](access.test.mjs)



## Try a transfer in two browser windows

1. Choose a sample TXT, PNG, JPG or PDF file up to 1 MiB. Select 15 minutes, 1 hour or 24 hours.
2. Enter an optional password of at least eight characters. Create the link and keep the sender tab open.
3. Open the link in a private window. Try an incorrect password, then the correct one.
4. Revoke the link in the sender tab and retry the download. Previously downloaded copies remain available.

Use synthetic files only. This portfolio demo has not received an independent security audit.

## Run without AWS

With Node.js 24 and npm installed, run these commands from the repository root.

```sh
npm ci --ignore-scripts
npm test
npm start
```

Open [localhost:3344](http://127.0.0.1:3344). The local server uses a process-local memory store. Restarting clears files. Links work on the same machine. No AWS credentials are needed.

## Architecture

```mermaid
flowchart LR
  S[Sender browser] -->|Encrypted bytes and TTL| API[Node.js API]
  API -->|Conditional write| B[(Private S3 bucket)]
  API -->|Read token and revoke token| S
  S -. Share link with key fragment .-> R[Recipient browser]
  R -->|Read token| API
  B -->|Encrypted bytes| API
  API -->|Encrypted bytes| R
  S -->|Revoke token| API
```

The [local entry point](local.mjs) and [AWS entry point](cloud.mjs) share one request handler. On AWS, Amplify serves static assets and routes `/api` to Node.js. The S3 integration supplies the bucket name and region at runtime. The browser receives no AWS keys.

| Request | Required input | Result |
| --- | --- | --- |
| POST /api/share | Encrypted bytes and X-Minutes | ID, read token, revoke token and expiry |
| GET /api/share/:id | Read token in X-Access | Encrypted payload if unexpired |
| DELETE /api/share/:id | Revoke token in X-Access | Removes the object |

## Design decisions

- **Encryption in the browser.** Web Crypto derives an AES-256-GCM key using PBKDF2-SHA-256 with 600,000 iterations, a random 16-byte salt, a random 32-byte link secret and an optional password. Each upload uses a fresh 12-byte IV.
- **Separate permissions.** The API generates two independent 24-byte tokens and stores their SHA-256 hashes in object metadata. The recipient link excludes the revoke token. Refreshing the sender page loses that token.
- **Short-lived access.** The API checks expiry before serving a file. S3 lifecycle cleanup is asynchronous. An expired link can stop working before storage is reclaimed.
- **Bounded demo storage.** Conditional writes prevent accidental replacement of occupied slots. There are 100 slots per UTC day and five placement attempts per upload. Uploads can fail before every slot fills. This limits occupied slots, not traffic or costs.

## Privacy and limitations

The URL fragment contains the read token and link secret. The browser sends the read token to the API as a header. The secret and password stay in the browser during normal operation. Anyone with an unprotected link can decrypt its file. Share passwords separately. Browser history, clipboard access and compromised client code are outside the protection this design provides.

A password is checked by decryption in the browser. A link holder can attempt guesses offline. The server sees approximate payload size and timing. File extensions are checked in the UI only. This demo has no malware scanning, user accounts or per-user rate limits.

## Verification

`npm test` exercises size rejection, token separation, expiry and revocation against a storage double. A separate two-window browser check verified password rejection, byte-for-byte recovery and refusal after revocation.

## Interface

The responsive dark interface uses green accents, visible keyboard focus and reduced-motion support. Upload a supported file, choose an expiry and optionally protect it with a password. The recipient decrypts the file in their browser. Keep the sender tab open to revoke access.

## Transfer workspace

The interface presents choose, protect and share stages, an animated transfer illustration, and distinct encryption/upload status messages. The activity bar is indeterminate; it does not claim upload percentage.

## Background

[Prince Kumar’s file-sharing app](https://github.com/PrinceInScripts/pastebox-file-sharing-platform) inspired the use case. This standalone, AI-assisted edition implements a different browser encryption flow, a three-route API and interchangeable local and cloud storage. The original React and MongoDB application is outside this repository.

## Workflow improvements

Unsupported uploads receive early feedback. Active links display a countdown, copying is disabled after expiry, and revocation stops the countdown.
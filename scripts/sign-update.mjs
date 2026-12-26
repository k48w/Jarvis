// Offline release step. The public key is compiled separately into the client.
import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const [, , file, tag] = process.argv;
if (!/^v\d+\.\d+\.\d+$/.test(tag) || !/^[\w.-]+\.exe$/.test(basename(file)))
  throw new Error("Expected a Windows installer and a stable version tag");
const key = createPrivateKey(process.env.JARVIS_SIGNING_KEY_PEM);
const publicKey = createPublicKey(key).export({ format: "jwk" });
if (publicKey.crv !== "Ed25519" ||
    Buffer.from(publicKey.x, "base64url").toString("base64") !== process.env.JARVIS_UPDATE_PUBLIC_KEY)
  throw new Error("Publisher key mismatch");
const url = 'https://github.com/k48w/Jarvis/releases/download/' + tag + '/' + basename(file);
const digest = createHash("sha256").update(readFileSync(file)).digest("hex").toUpperCase();
const manifest = ["jarvis-update-v1", url, digest, ""].join("\n");
writeFileSync(file + ".sig", sign(null, Buffer.from(manifest), key), { flag: "wx" });

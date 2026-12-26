import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createHash, verify } from "node:crypto";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test("offline release signature binds the official URL and exact contents", () => {
  const dir = mkdtempSync(join(tmpdir(), "jarvis-qa-"));
  try {
    const file = join(dir, "Example.exe");
    const contents = Buffer.from("inert fixture");
    writeFileSync(file, contents);
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const raw = Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url").toString("base64");
    const attempt = (tag, key) => spawnSync(process.execPath, ["scripts/sign-update.mjs", file, tag], {
      env: { JARVIS_UPDATE_PUBLIC_KEY: key, JARVIS_SIGNING_KEY_PEM: privateKey.export({ type: "pkcs8", format: "pem" }).toString() }
    }).status;
    assert.notEqual(attempt("v9.0.0", "wrong"), 0);
    assert.notEqual(attempt("v9.0.0-rc", raw), 0);
    assert.equal(attempt("v9.0.0", raw), 0);
    assert.notEqual(attempt("v9.0.0", raw), 0);
    const sig = readFileSync(file + ".sig");
    const digest = createHash("sha256").update(contents).digest("hex").toUpperCase();
    const manifest = ["jarvis-update-v1", "https://github.com/k48w/Jarvis/releases/download/v9.0.0/Example.exe", digest, ""].join("\n");
    assert.ok(verify(null, Buffer.from(manifest), publicKey, sig));
    assert.ok(!verify(null, Buffer.from(manifest + "x"), publicKey, sig));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

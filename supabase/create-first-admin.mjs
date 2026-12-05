import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

const defaultProjectUrl = "https://ftizasuihhdxyhiugbrh.supabase.co";
let hideInput = false;
const terminal = new Writable({
  write(chunk, encoding, done) {
    if (hideInput) done();
    else process.stdout.write(chunk, encoding, done);
  },
});
const input = createInterface({ input: process.stdin, output: terminal, terminal: true });
input.on("SIGINT", () => {
  input.close();
  process.exitCode = 130;
});

async function ask(prompt, secret = false) {
  if (!secret) return (await input.question(prompt)).trim();
  process.stdout.write(prompt);
  hideInput = true;
  try {
    return await input.question("");
  } finally {
    hideInput = false;
    process.stdout.write("\n");
  }
}

function isServerKey(key) {
  if (key.startsWith("sb_secret_")) return true;
  try {
    return JSON.parse(Buffer.from(key.split(".")[1], "base64url")).role === "service_role";
  } catch {
    return false;
  }
}

async function createFirstAdmin() {
  if (!process.stdin.isTTY) throw new Error("Run this setup in an interactive terminal.");

  const projectUrl = (await ask("Supabase project URL [" + defaultProjectUrl + "]: ") || defaultProjectUrl)
    .replace(/\/+$/, "");
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(projectUrl)) {
    throw new Error("Enter the HTTPS project URL from Supabase.");
  }
  const email = (await ask("First admin email: ")).toLowerCase();
  if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email) || email.length > 254) {
    throw new Error("Enter an email address you control.");
  }
  const name = await ask("Display name [YAPAC Administrator]: ") || "YAPAC Administrator";
  if (name.length > 100) throw new Error("Enter a display name of at most 100 characters.");
  const key = (await ask("Supabase secret API key or legacy service_role key (hidden): ", true)).trim();
  if (!isServerKey(key)) throw new Error("Use a project owner server key copied from Supabase API Keys.");

  async function post(path, body) {
    const response = await fetch(projectUrl + path, {
      method: "POST",
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      if (path.includes("/rpc/") && response.status === 404) {
        throw new Error("Run the updated supabase/01-schema.sql in this project first.");
      }
      throw new Error(data?.msg || data?.message || "Supabase returned HTTP " + response.status + ".");
    }
    return data;
  }

  const role = () => post("/rest/v1/rpc/yapac_bootstrap_first_admin", {
    requested_email: email, requested_name: name,
  });
  if (await role()) {
    console.log("Admin access is ready for " + email + ". Sign in with its existing password.");
    return;
  }

  const password = await ask("New admin password (hidden, 12 or more characters): ", true);
  if (password.length < 12 || Buffer.byteLength(password) > 72) {
    throw new Error("Use an admin password between 12 and 72 UTF-8 bytes.");
  }
  if (await ask("Repeat the password (hidden): ", true) !== password) {
    throw new Error("The passwords do not match.");
  }
  await post("/auth/v1/admin/users", { email, password, email_confirm: true });
  if (!await role()) throw new Error("The Auth account was created. Rerun this script to assign its admin role.");
  console.log("Admin account created for " + email + ". Sign in with the password you entered.");
}

try {
  await createFirstAdmin();
} catch (error) {
  if (!process.exitCode) {
    console.error(error.message);
    process.exitCode = 1;
  }
} finally {
  input.close();
}

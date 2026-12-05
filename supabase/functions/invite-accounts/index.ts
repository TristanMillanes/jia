import { createClient } from "npm:@supabase/supabase-js@2.89.0";

const disciplines = new Set(["dance", "music", "theater", "culture"]);

interface AccountRow {
  email: string;
  full_name: string;
  program: string;
  discipline: string;
}

function parseRows(value: unknown): AccountRow[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) {
    throw new Error("Upload between 1 and 20 accounts per CSV.");
  }
  const seen = new Set<string>();
  return value.map((row) => {
    if (row === null || typeof row !== "object") throw new Error("Each account needs four fields.");
    const email = String(row.email ?? "").trim().toLowerCase();
    const full_name = String(row.full_name ?? "").trim();
    const program = String(row.program ?? "").trim();
    const discipline = String(row.discipline ?? "").trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)
      || !full_name || full_name.length > 100 || !program || program.length > 100
      || !disciplines.has(discipline)) {
      throw new Error("Check the email, name, program, and discipline on each row.");
    }
    if (seen.has(email)) throw new Error("Use each email only once per upload.");
    seen.add(email);
    return { email, full_name, program, discipline };
  });
}

Deno.serve(async (request) => {
  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const siteUrl = Deno.env.get("YAPAC_SITE_URL");
  if (!projectUrl || !serviceKey || !siteUrl) {
    return Response.json({ error: "Account invitations need the YAPAC_SITE_URL configuration." }, { status: 503 });
  }

  const redirect = new URL(siteUrl);
  const origin = request.headers.get("Origin");
  if (origin && origin !== redirect.origin) return new Response(null, { status: 403 });
  const cors = {
    "Access-Control-Allow-Origin": redirect.origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-supabase-api-version",
    Vary: "Origin",
  };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const reply = (body: object, status = 200) => Response.json(body, { status, headers: cors });
  if (request.method !== "POST") return reply({ error: "Use POST for account invitations." }, 405);

  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return reply({ error: "Sign in first." }, 401);
  const admin = createClient(projectUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: identity, error: identityError } = await admin.auth.getUser(authorization.slice(7));
  if (identityError || !identity.user?.email_confirmed_at) return reply({ error: "Sign in with a confirmed account." }, 401);
  const { data: officer, error: officerError } = await admin.from("yapac_officers")
    .select("user_id").eq("user_id", identity.user.id).maybeSingle();
  if (officerError) return reply({ error: "The officer role could not be checked." }, 503);
  if (!officer) return reply({ error: "Only YAPAC officers can send account invitations." }, 403);

  let rows: AccountRow[];
  const raw = await request.text();
  if (raw.length > 24000) return reply({ error: "The upload is too large." }, 413);
  try {
    rows = parseRows(JSON.parse(raw).accounts);
  } catch (error) {
    return reply({ error: error instanceof SyntaxError ? "Invalid upload." : (error as Error).message }, 400);
  }

  const results = [];
  for (const row of rows) {
    const { email, ...profile } = row;
    const { error } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: redirect.href,
      data: { ...profile, yapac_signup: true },
    });
    if (error) {
      const existing = error.code === "email_exists" || error.code === "user_already_exists";
      results.push({ email, status: existing ? "existing" : "failed",
        message: existing ? "An account already exists." : error.message });
    } else {
      results.push({ email, status: "invited", message: "Invitation sent. Account is pending approval." });
    }
  }

  return reply({ results });
});

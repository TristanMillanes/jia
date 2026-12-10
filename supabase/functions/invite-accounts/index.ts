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
    return Response.json({ error: "Account management needs the YAPAC_SITE_URL configuration." }, { status: 503 });
  }

  // Configure the exact production origin(s), separated by commas, without wildcards.
  let allowedOrigins: string[];
  try { allowedOrigins = siteUrl.split(",").map(value => new URL(value.trim()).origin); }
  catch { return Response.json({ error: "YAPAC_SITE_URL must contain valid site URLs." }, { status: 503 }); }
  const origin = request.headers.get("Origin");
  if (origin && !allowedOrigins.includes(origin)) return new Response(null, { status: 403 });
  const cors = {
    "Access-Control-Allow-Origin": origin ?? allowedOrigins[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-supabase-api-version",
    Vary: "Origin",
  };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const reply = (body: object, status = 200) => Response.json(body, { status, headers: { ...cors, "Cache-Control": "no-store" } });
  if (request.method !== "POST") return reply({ error: "Use POST for account management." }, 405);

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
  if (!officer) return reply({ error: "Only YAPAC administrators can manage accounts." }, 403);

  // Use server-generated high-entropy temporary passwords; never send email.
  const temporaryPassword = () => "Yp!" + Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, "0")).join("");
  let body;
  let rows: AccountRow[];
  const raw = await request.text();
  if (raw.length > 24000) return reply({ error: "The upload is too large." }, 413);
  try {
    body = JSON.parse(raw);
    if (body.action === "reset") {
      const userId = String(body.user_id ?? "");
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(userId)) return reply({ error: "Invalid account." }, 400);
      // Never let this endpoint change an admin password, including the caller's.
      const { data: targetOfficer, error: targetError } = await admin.from("yapac_officers").select("user_id").eq("user_id", userId).maybeSingle();
      if (targetError) return reply({error:"Unable to verify the target member's system role."},503);
      if (targetOfficer || userId === identity.user.id) return reply({ error: "Admin password resets must be handled in the Supabase dashboard." }, 403);
      const { data: application, error: applicationError } = await admin.from("yapac_applications").select("email").eq("user_id", userId).maybeSingle();
      if (applicationError) return reply({error:"Unable to find the member profile."},503);
      if (!application) return reply({error:"Member account not found."},404);
      const {data: target,error: lookupError}=await admin.auth.admin.getUserById(userId);
      if(lookupError || !target.user || target.user.id!==userId || !target.user.email)
        return reply({error:"The linked sign-in account could not be verified."},404);
      const password = temporaryPassword();
      const {data:updated,error}=await admin.auth.admin.updateUserById(userId,{password});
      if(error || updated?.user?.id!==userId) {
        console.warn("Password reset failed",error?.code ?? "missing_user",error?.status ?? 0);
        return reply({error:"Auth rejected the password reset. " + (error?.code ? "Error: "+error.code+"." : "No confirmed account update.")},502);
      }
      return reply({result:{email:updated.user.email ?? target.user.email,status:"reset",message:"Password successfully replaced in Supabase Auth. Use this temporary password at the next sign-in.",password}});
    }
    rows = parseRows(body.accounts);
  } catch (error) {
    return reply({ error: error instanceof SyntaxError ? "Invalid upload." : (error as Error).message }, 400);
  }

  const results = [];
  for (const row of rows) {
    const { email, ...profile } = row;
    const password = temporaryPassword();
    const { error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { ...profile, yapac_signup: true },
    });
    if (error) {
      const existing = error.code === "email_exists" || error.code === "user_already_exists";
      results.push({ email, status: existing ? "existing" : "failed",
        message: existing ? "An account already exists." : error.message });
    } else {
      results.push({ email, status: "created", message: "Created · pending approval.", password });
    }
  }

  return reply({ results });
});

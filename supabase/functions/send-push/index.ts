import { timingSafeEqual } from "node:crypto";
import webpush from "npm:web-push@3.6.7";

type Outcome = "sent" | "gone" | "retry" | "failed";

interface VapidDetails {
  subject: string;
  publicKey: string;
  privateKey: string;
}

interface Delivery {
  delivery_id: number;
  claim_id: string;
  announcement_id: string | null;
  dispatch_id?: string;
  notification_type?: "announcement" | "attendance" | "event" | "account" | "inbox";
  event_id?: string | null;
  notification_route?: string | null;
  notification_body?: string | null;
  title: string;
  endpoint: string;
  p256dh: string;
  auth_secret: string;
}

function isAuthorized(request: Request, secret: string): boolean {
  const provided = request.headers.get("X-YAPAC-Job-Secret") ?? "";
  if (!/^[a-f0-9]{64}$/.test(provided) || !/^[a-f0-9]{64}$/.test(secret)) return false;
  const encoder = new TextEncoder();
  return timingSafeEqual(encoder.encode(provided), encoder.encode(secret));
}

function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash) return false;
    const host = url.hostname;
    return host === "fcm.googleapis.com"
      || host === "android.googleapis.com"
      || host.endsWith(".push.services.mozilla.com")
      || host.endsWith(".push.apple.com")
      || host.endsWith(".notify.windows.com");
  } catch {
    return false;
  }
}

async function rpc(projectUrl: string, serviceKey: string, name: string, args: object) {
  const response = await fetch(projectUrl + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(name + " returned " + response.status);
  return response.text();
}

async function deliver(job: Delivery, vapidDetails: VapidDetails): Promise<Outcome> {
  if (!isPushEndpoint(job.endpoint)) { console.warn("Unsupported push provider endpoint"); return "failed"; }
  const dispatchId = job.dispatch_id ?? job.announcement_id;
  if (!dispatchId) return "failed";
  const type = job.notification_type ?? "announcement";
  const bodies = { attendance: "Open My Attendance to see your record.", account: "Your administrator approved your account. Open YAPAC to access the portal.", event: "Open YAPAC to see the latest event details.", announcement: "Open YAPAC to read the campus update.", inbox: "Open YAPAC to see your new notification." };

  try {
    await webpush.sendNotification({
      endpoint: job.endpoint,
      keys: { p256dh: job.p256dh, auth: job.auth_secret },
    }, JSON.stringify({
      title: "YAPAC · " + job.title,
      body: job.notification_body || (bodies[type] ?? bodies.announcement),
      type,
      eventId: job.event_id,
      route: job.notification_route,
      announcementId: job.announcement_id,
      dispatchId,
    }), {
      vapidDetails,
      TTL: 7 * 24 * 60 * 60,
      topic: dispatchId.replaceAll("-", ""),
      urgency: "high",
      timeout: 5500,
    });
    return "sent";
  } catch (error) {
    const status = Number((error as { statusCode?: number }).statusCode ?? 0);
    if (status === 404 || status === 410) return "gone";
    if (!status || status === 408 || status === 429 || status >= 500) return "retry";
    console.warn("Push provider rejected a delivery with HTTP", status);
    return status === 401 || status === 403 ? "retry" : "failed";
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (!isAuthorized(request, Deno.env.get("YAPAC_PUSH_JOB_SECRET") ?? "")) {
    return new Response(null, { status: 403 });
  }

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const subject = Deno.env.get("YAPAC_VAPID_SUBJECT");
  const publicKey = Deno.env.get("YAPAC_VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("YAPAC_VAPID_PRIVATE_KEY");

  if (!projectUrl || !serviceKey || !subject?.startsWith("mailto:")
    || !publicKey || !privateKey || publicKey.length !== 87 || privateKey.length !== 43) {
    return Response.json({ error: "Push worker configuration is incomplete." }, { status: 500 });
  }

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    const jobs: Delivery[] = JSON.parse(await rpc(projectUrl, serviceKey, "yapac_claim_push_jobs", {}));
    const summary = { sent: 0, gone: 0, retry: 0, failed: 0, finalizeErrors: 0 };
    const concurrency = 10;
    for (let start = 0; start < jobs.length; start += concurrency) {
      await Promise.all(jobs.slice(start, start + concurrency).map(async (job) => {
        const outcome = await deliver(job, { subject, publicKey, privateKey });
        summary[outcome]++;
        try {
          await rpc(projectUrl, serviceKey, "yapac_finish_push_job", {
            target_id: job.delivery_id,
            target_claim: job.claim_id,
            outcome,
          });
        } catch {
          summary.finalizeErrors++;
        }
      }));
    }
    console.log("YAPAC push dispatch", summary);
    return Response.json(summary);
  } catch {
    console.error("YAPAC could not claim pending push deliveries.");
    return Response.json({ error: "The push queue could not be read." }, { status: 502 });
  }
});

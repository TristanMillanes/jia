import { config } from "./config.js";

function getMode() {
  try {
    const url = new URL(config.supabaseUrl);
    const clientKey = /^(sb_publishable_|eyJ)[A-Za-z0-9_.-]+$/.test(config.supabasePublishableKey);
    if (!["https:", "http:"].includes(url.protocol) || !clientKey || !window.supabase) return "setup";
    if (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return "setup";
    return "live";
  } catch {
    return "setup";
  }
}

const hashParameters = new URLSearchParams(location.hash.slice(1));
const authQuery = new URLSearchParams(location.search);
export const emailReturn = {
  type: hashParameters.get("type"),
  error: hashParameters.get("error_description") || authQuery.get("error_description"),
};
export const mode = getMode();
export const client = mode === "live" ? window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey) : null;
export const appUrl = new URL("./", location.href).href;
export const pushConfigured = /^[A-Za-z0-9_-]{87}$/.test(config.vapidPublicKey);

const table = {
  events: "yapac_events",
  announcements: "yapac_announcements",
  applications: "yapac_applications",
  officers: "yapac_officers",
  push: "yapac_push_subscriptions",
  attendance: "yapac_attendance_sessions",
  attendanceRecords: "yapac_attendance_records",
};

// Fail closed: if the hosted Auth project would send a confirmation email,
 // do not submit signup. The public Auth settings response contains no secrets.
export async function requireNoEmailConfirmation() {
  const response = await fetch(config.supabaseUrl.replace(/\/$/, "") + "/auth/v1/settings", {
    headers: { apikey: config.supabasePublishableKey },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Cannot verify registration settings. Please try again or contact the admin.");
  const settings = await response.json();
  if (settings.mailer_autoconfirm !== true || settings.disable_signup === true || settings.external?.email !== true) {
    throw new Error("Registration is paused. The admin must enable signup and turn off Confirm email in Supabase before members can register.");
  }
}

export async function checked(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

async function list(tableName, makeQuery, columns = "*") {
  const collected = [];
  const pageSize = 200;
  for (let start = 0; ; start += pageSize) {
    const page = await checked(makeQuery(client.from(tableName).select(columns)).range(start, start + pageSize - 1));
    collected.push(...page);
    if (page.length < pageSize) return collected;
  }
}

export async function memberContent() {
  const [events, announcements] = await Promise.all([
    list(table.events, (query) => query.eq("is_published", true).order("starts_at").order("id")),
    list(table.announcements, (query) => query.eq("is_published", true)
      .order("published_at", { ascending: false }).order("id")),
  ]);
  return { events, announcements };
}

export async function accountAccess(userId) {
  const [officer, application] = await Promise.all([
    checked(client.from(table.officers).select("display_name").eq("user_id", userId).maybeSingle()),
    checked(client.from(table.applications).select("*").eq("user_id", userId).maybeSingle()),
  ]);
  return { officer, application };
}

export function sendAccountRequest(payload) {
  return checked(client.from(table.applications).insert(payload).select().single());
}

export function officerRecords(section) {
  if (section === "roles") return rpcList("yapac_account_directory", {});
  if (section === "approvals") return list(table.applications, (query) =>
    query.eq("status", "pending").order("created_at", { ascending: false }).order("user_id"));
  const query = (request) => request.order(section === "attendance" ? "attendance_date" : "created_at", { ascending: false })
    .order(section === "applications" ? "user_id" : "id");
  return list(table[section], query);
}

export function attendanceFor(userId) {
  return list(table.attendanceRecords, (query) => query.eq("user_id", userId)
    .order("recorded_at", { ascending: false }).order("id"),
  "id,status,remarks,recorded_at,session:yapac_attendance_sessions(title,attendance_date,meeting_id,event_id)");
}

export function uploadAttendance(requestId, activity, rows, mode = "post") {
  return checked(client.rpc("yapac_upload_attendance", {
    request_id: requestId, activity_kind: activity.kind, activity_id: activity.id,
    entries: rows, submission_mode: mode,
  }));
}

export function changeActivityStatus(activity, nextStatus) {
  return checked(client.rpc("yapac_set_activity_status", {
    activity_kind: activity.kind, activity_id: activity.id,
    expected_update: activity.updated_at, next_status: nextStatus,
  }));
}

async function rpcList(name, args) {
  const rows = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const page = await checked(client.rpc(name, args).range(offset, offset + pageSize - 1));
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

export const activePeople = () => rpcList("yapac_active_people", {});
export const accountDirectory = () => rpcList("yapac_account_directory", {});
export function setAccountRole(userId, role) {
  return checked(client.rpc("yapac_set_account_role", { target_user: userId, next_role: role }));
}
export const attendanceActivities = (personId = null) => rpcList("yapac_activity_options", { for_person: personId });
export const attendanceRoster = (activity) => rpcList("yapac_activity_roster", {
  activity_kind: activity.kind, activity_id: activity.id,
});

export async function noticeRecipients(noticeId) {
  const recipients = await list("yapac_notice_recipients",
    (query) => query.eq("notice_id", noticeId).order("user_id"), "user_id");
  return recipients.map((person) => person.user_id);
}

const meetingFiles = "yapac-meeting-notices";
const wordDocumentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export async function uploadNoticeDocument(file, kind) {
  if (!file?.size || file.size > 8 * 1024 * 1024) throw new Error("Choose a file no larger than 8 MB.");
  const extension = file.name.toLowerCase().split(".").at(-1);
  const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  const pdf = extension === "pdf" && new TextDecoder().decode(header) === "%PDF-";
  const docx = kind === "minutes" && extension === "docx"
    && header[0] === 0x50 && header[1] === 0x4b && header[2] === 0x03 && header[3] === 0x04;
  if (!pdf && !docx) throw new Error(kind === "minutes" ? "Choose a valid PDF or DOCX file." : "Choose a valid PDF file.");
  const path = crypto.randomUUID() + "." + (pdf ? "pdf" : "docx");
  await checked(client.storage.from(meetingFiles).upload(path, file, {
    contentType: pdf ? "application/pdf" : wordDocumentType, upsert: false,
  }));
  return path;
}

export function removeNoticeDocument(path) {
  return checked(client.storage.from(meetingFiles).remove([path]));
}

export function downloadNoticeDocument(path) {
  return checked(client.storage.from(meetingFiles).download(path));
}

export async function saveOfficerRecord(section, payload, existing, recipients = []) {
  if (section === "announcements") {
    return checked(client.rpc("yapac_save_notice", {
      target_id: existing?.id ?? null, expected_update: existing?.updated_at ?? null,
      notice: payload, people: recipients,
    }).single());
  }
  const records = client.from(table[section]);
  if (!existing) return checked(records.insert(payload).select().single());
  const result = await checked(records.update(payload).eq("id", existing.id)
    .eq("updated_at", existing.updated_at).select().maybeSingle());
  if (!result) throw new Error("This record changed. Refresh the list and open it again.");
  return result;
}

export async function reviewApplication(application, status, role, position) {
  const updated = await checked(client.from(table.applications).update({
    status, member_role: role, member_position: position,
  }).eq("user_id", application.user_id).eq("status", application.status)
    .eq("member_role", application.member_role)
    [application.member_position == null ? "is" : "eq"]("member_position", application.member_position ?? null).select().maybeSingle());
  if (!updated) throw new Error("This application changed. Refresh the list and try again.");
  return updated;
}

async function accountAdmin(body) {
  const session = await checked(client.auth.getSession());
  if (!session?.session?.access_token) throw new Error("Your admin session has expired. Sign in again.");
  const { data, error } = await client.functions.invoke("invite-accounts", {body,headers:{Authorization:"Bearer " + session.session.access_token}});
  if (error) {
    if (error.context instanceof Response) {
      const failure = await error.context.json().catch(() => null);
      if (failure?.error) throw new Error(failure.error);
    }
    if (error.name === "FunctionsFetchError") throw new Error("Account server is unreachable. Ask the admin to check invite-accounts deployment and YAPAC_SITE_URL.");
    throw error;
  }
  return data;
}
export async function createAccounts(accounts) {
  return (await accountAdmin({ accounts })).results;
}

export async function adminResetPassword(user_id) {
  const result = (await accountAdmin({action:"reset",user_id}))?.result;
  if(result?.status!=="reset"||!result.password)throw new Error("The server did not confirm the password reset.");
  return result;
}

export function supportsPush() {
  return window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function activeWorker() {
  const registration = await navigator.serviceWorker.getRegistration();
  if (registration?.active) return registration;
  let timer;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("The app is still loading. Reload and try again.")), 6500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function normalizeKey(key) {
  return key?.replace(/=+$/, "");
}

function vapidBytes() {
  return Uint8Array.from(atob(config.vapidPublicKey.replaceAll("-", "+").replaceAll("_", "/") + "="),
    (character) => character.charCodeAt(0));
}

const pushPreferenceKey = "yapac-push:" + config.supabaseUrl;
function preference() { try { return localStorage.getItem(pushPreferenceKey); } catch { return null; } }
function rememberPreference(userId) { try { if(userId) localStorage.setItem(pushPreferenceKey,userId); else localStorage.removeItem(pushPreferenceKey); } catch {} }
function matchingKey(subscription) {
  const key=subscription?.options?.applicationServerKey;
  if(!key)return true;
  const actual=new Uint8Array(key),expected=vapidBytes();
  return actual.length===expected.length && actual.every((byte,i)=>byte===expected[i]);
}
async function registerSubscription(subscription) {
  const serialized=subscription.toJSON();
  await checked(client.from(table.push).upsert({
    endpoint:subscription.endpoint,p256dh:normalizeKey(serialized.keys.p256dh),
    auth_secret:normalizeKey(serialized.keys.auth),
  },{onConflict:"endpoint"}));
}
export async function localPushStatus() {
  const registration=await activeWorker();
  const subscription=await registration.pushManager.getSubscription();
  if(!subscription)return {local:false,registered:false};
  const row=await checked(client.from(table.push).select("endpoint").eq("endpoint",subscription.endpoint).maybeSingle());
  return {local:true,registered:Boolean(row)&&matchingKey(subscription),endpoint:subscription.endpoint};
}
export async function enableDeviceNotifications(userId,renew=false) {
  const permission=await Notification.requestPermission();
  if(permission!=="granted")throw new Error("Allow notifications in your device or browser settings first.");
  const registration=await activeWorker(),manager=registration.pushManager;
  let subscription=await manager.getSubscription();
  if(subscription && (renew||!matchingKey(subscription)||(preference()&&preference()!==userId))){
    await disableDeviceNotifications();subscription=null;
  }
  if(!subscription)subscription=await manager.subscribe({userVisibleOnly:true,applicationServerKey:vapidBytes()});
  try { await registerSubscription(subscription); }
  catch(error){
    if(!["42501","23505"].includes(error?.code))throw error;
    await subscription.unsubscribe();
    subscription=await manager.subscribe({userVisibleOnly:true,applicationServerKey:vapidBytes()});
    await registerSubscription(subscription);
  }
  rememberPreference(userId);
  if(renew)await checked(client.rpc("yapac_catch_up_push",{device_endpoint:subscription.endpoint})).catch(()=>{});
}
export async function repairDeviceNotifications(userId) {
  if(!pushConfigured||!supportsPush())return {status:"unsupported"};
  if(Notification.permission==="denied")return {status:"blocked"};
  if(Notification.permission!=="granted")return {status:"off"};
  if(navigator.onLine===false)return {status:"offline"};
  const registration=await activeWorker(),selected=preference();
  let subscription=await registration.pushManager.getSubscription();
  if(selected && selected!==userId)return {status:"off"};
  if(subscription&&!matchingKey(subscription))return {status:"repair"};
  let restored=false;
  if(!subscription&&selected===userId){
    try {subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:vapidBytes()});}
    catch{return {status:"repair"};}
    restored=true;
  }
  if(!subscription)return {status:"off"};
  const row=await checked(client.from(table.push).select("endpoint").eq("endpoint",subscription.endpoint).maybeSingle());
  if(!row&&selected!==userId)return {status:"repair"};
  if(!row){
    if(!restored){
      // A provider may have expired the old endpoint even if the browser still holds it.
      await subscription.unsubscribe();
      try{subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:vapidBytes()});}
      catch{return {status:"repair"};}
    }
    await registerSubscription(subscription);
    await checked(client.rpc("yapac_catch_up_push",{device_endpoint:subscription.endpoint})).catch(()=>{});
  }
  rememberPreference(userId);
  return {status:"active",endpoint:subscription.endpoint};
}
export async function disableDeviceNotifications() {
  rememberPreference(null);
  const registration=await navigator.serviceWorker.getRegistration();
  const subscription=await registration?.pushManager?.getSubscription();
  if(!subscription)return;
  await subscription.unsubscribe();
  try {await checked(client.from(table.push).delete().eq("endpoint",subscription.endpoint));}catch{}
}
export async function requestPushTest() {
  const current=await localPushStatus();
  if(!current.registered)throw new Error("Enable or repair phone notifications first.");
  return checked(client.rpc("yapac_test_push",{device_endpoint:current.endpoint}));
}
export function pushTestStatus(endpoint) {
  return checked(client.rpc("yapac_push_test_status",{device_endpoint:endpoint}));
}
export function sendReminder(request_key,headline,message) {
  return checked(client.rpc("yapac_send_reminder",{request_key,headline,message}));
}

// Durable notifications are independent of browser push permission.
export function notificationSnapshot() {
  return checked(client.rpc("yapac_notification_snapshot"));
}
export function markNotificationsRead({modules = null, through, id = null, destination = null}) {
  return checked(client.rpc("yapac_mark_notifications_read", {
    module_keys: modules, through_id: through, only_id: id, destination,
  }));
}
export function organizationChart() {
  return rpcList("yapac_organization_chart", {});
}

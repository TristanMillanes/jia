import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import * as views from "../dist/views.js";
const read = (file) => fs.readFileSync(new URL("../" + file, import.meta.url), "utf8");
const userId = "11111111-1111-4111-8111-111111111111";
const application = {user_id: userId, full_name: "Alex <Santos>", email:"alex@example.com", member_code:"2026-001", status:"pending", member_role:"member", requested_role:"org_officer", requested_position:"President", created_at:"2026-12-05"};
const state = {officer:null,session:{user:{id:userId,email:application.email}},application,content:{events:[],announcements:[]},officerData:{},officerError:{},accountSearch:""};
const signup = views.authForm("signup");
assert.match(signup,/No email verification is required/);
assert.doesNotMatch(signup,/name="requested_(role|position)"/);
assert.doesNotMatch(views.authForm("reset"),/Send reset link/);
assert.match(views.approvalGate(state),/Pending approval/);
assert.match(views.approvalGate(state),/Enable approval alerts/);
const approved = {...state,application:{...application,status:"approved"}};
assert.match(views.home(approved),/Hello, Alex!/);
assert.match(views.home(approved),/dashboard-metrics/);
assert.match(views.accountPage(approved),/Account settings/);
const admin={...state,officer:{display_name:"Admin"},officerData:{approvals:[application],applications:[application]}};
const approvals=views.officerPage(admin,"approvals");
assert.match(approvals,/Assigned role/);
assert.match(approvals,/value="member" selected/);
assert.doesNotMatch(approvals,/value="org_officer" selected/);
assert.match(approvals,/Alex &lt;Santos&gt;/);
assert.match(approvals,/id="approval-count">1/);
assert.match(views.officerResults(admin,"applications"),/Reset password/);
assert.match(views.uploadForm(),/No email is sent/);
assert.match(views.credentialsResult([{email:"alex@example.com",password:"Yp!123",message:"Created"}]),/readonly value="Yp!123"/);
assert.match(views.attendancePage(approved),/My Attendance/);
assert.equal(views.chatPage,undefined);
assert.match(views.home(approved),/Manage alerts/);
assert.match(views.officerPage(admin,"announcements"),/Send a reminder to everyone/);
assert.doesNotMatch(views.officerPage(approved,"announcements"),/Create reminder/);
assert.match(views.catalog("events","all",state.content),/Events/);
const app=read("dist/app.js"), schema=read("supabase/01-schema.sql"), edge=read("supabase/functions/invite-accounts/index.ts");
assert.doesNotMatch(app,/resetPasswordForEmail|emailRedirectTo:/);
assert.ok(app.indexOf("await api.requireNoEmailConfirmation()") < app.indexOf("api.client.auth.signUp("));
assert.match(read("dist/backend.js"),/settings.mailer_autoconfirm !== true/);
assert.doesNotMatch(edge,/inviteUserByEmail/);
assert.match(edge,/email_confirm: true/);
assert.match(edge,/targetOfficer \|\| userId === identity.user.id/);
assert.match(schema,/revoke insert \(requested_role, requested_position\)/);
assert.match(schema,/function yapac_private\.enqueue_approval/);
assert.match(schema,/function yapac_private\.enqueue_event/);
assert.match(schema,/yapac_private\.member_push_access\(subscriber\.user_id\)/);
assert.match(read("supabase/config.toml"),/enable_confirmations = false/);
// Exercise the actual service worker's push and click handlers with a controlled browser mock.
const handlers = {};
let notification, opened;
const self = {
 registration:{scope:"https://example.test/",showNotification:async(title, options)=>{notification={title,...options};}},
 clients:{matchAll:async()=>[],openWindow:async(url)=>{opened=url;}},
 addEventListener:(event,handler)=>handlers[event]=handler,
};
vm.runInNewContext(read("dist/sw.js"),{self,URL,Set,encodeURIComponent});
for (const [type, payload, expected] of [
 ["account",{}, "#account"], ["attendance",{}, "#attendance"],
 ["event",{eventId:userId}, "#event/"+userId],
 ["announcement",{announcementId:userId}, "#notice/"+userId],
]){
 let task;
 handlers.push({data:{json:()=>({type,title:"YAPAC test",...payload})},waitUntil:p=>{task=p;}});
 await task;
 assert.equal(notification.data.type,type);
 handlers.notificationclick({notification:{data:notification.data,close(){}},waitUntil:p=>{task=p;}});
 await task;
 assert.equal(new URL(opened).hash,expected);
}
console.log("PASS: auth and approval templates, admin roles, escaping, private reset controls, member pages, queue checks, and 4 service-worker notification routes.");

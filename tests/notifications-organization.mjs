import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { officerPositions, notificationCount, safeNotificationRoute } from "../dist/content.js";
import * as views from "../dist/views.js";
const read = (file) => fs.readFileSync(new URL("../" + file, import.meta.url), "utf8");
const state = {
  officer:null, session:{user:{id:"1"}}, application:{status:"approved"},
  organization:{loaded:true,records:[
    {position:"President",full_name:"Alex <Santos>",email:"secret@example.com"},
    {position:"Secretary",full_name:"Jamie Reyes"},
    {position:"Secretary",full_name:"Second Person"},
    {position:"Special committee",full_name:"Morgan Flores"},
  ]},
};
const chart = views.organizationPage(state);
assert.match(chart,/organization-header.webp/);
assert.match(chart,/Alex &lt;Santos&gt;/);
assert.match(chart,/Jamie Reyes/);
assert.match(chart,/Second Person/);
assert.match(chart,/Special committee/);
assert.doesNotMatch(chart,/secret@example.com/);
assert.doesNotMatch(chart,/Manage officer assignments/);
assert.equal((chart.match(/class="org-position(?: |")/g)||[]).length,officerPositions.length+1);
assert.equal((chart.match(/<h3>Not existing<\/h3>/g)||[]).length,officerPositions.length-2);
assert.match(views.organizationPage({...state,officer:{display_name:"Admin"}}),/Manage officer assignments/);
assert.match(views.organizationPage({...state,organization:{error:true}}),/Unable to load officer accounts/);
assert.equal(notificationCount({"chat-general":2,"chat-rehearsals":3}, "chat"),5);
assert.equal(notificationCount({approvals:4},"admin-approvals"),4);
assert.equal(notificationCount({minutes:1,meetings:2,announcements:3},"admin-notices"),6);
assert.equal(safeNotificationRoute("chat/rehearsals"),"chat/rehearsals");
assert.equal(safeNotificationRoute("https://evil.example"),"home");
const inbox = views.notificationCenter({counts:{"chat-general":3},items:[{id:6,module:"chat-general",route:"chat/general",title:"<script>",body:"New chat message",created_at:"2026-12-05T00:00:00Z",read_at:null}]});
assert.match(inbox,/3 unread notifications/);assert.match(inbox,/Mark all as read/);assert.match(inbox,/href="#chat\/general"/);
assert.match(inbox,/&lt;script&gt;/);assert.doesNotMatch(inbox,/<script>/);
assert.match(views.chatPage(state,"general"),/data-notification-key="chat-rehearsals"/);
const notice={id:"44444444-4444-4444-8444-444444444444",kind:"meeting",title:"Meeting",body:"Agenda",attachment_path:"a.pdf",activity_status:"planned",meeting_at:"2026-12-05T10:00:00Z",published_at:"2026-12-05T00:00:00Z"};
assert.match(views.detail("notice",notice,false),/View notice PDF/);
assert.match(views.detail("notice",notice,false),/data-action="view-notice-document"/);
assert.doesNotMatch(views.detail("notice",notice,false),/Download notice/);
const migration=read("supabase/04-notifications-organization.sql");
assert.match(migration,/a.status = 'approved' and a.member_role = 'org_officer'/);
assert.match(migration,/returns table \(position text, full_name text\)/);
assert.match(migration,/n.user_id = auth.uid\(\)/);
assert.match(migration,/array_remove\(yapac_private.notification_members\(\),new.sender_id\)/);
assert.match(migration,/item.read_at is null and yapac_private.inbox_visible\(item\)/);
assert.match(migration,/n.id <= through_id/);
assert.match(read("dist/app.js"),/URL.createObjectURL\(new Blob\(\[file\],\{type:"application\/pdf"\}\)\)/);
const handlers={};let notification,opened;
const self={
  registration:{scope:"https://example.test/",showNotification:async(title,options)=>{notification={title,...options};}},
  clients:{matchAll:async()=>[],openWindow:async(url)=>{opened=url;}},
  addEventListener:(event,handler)=>handlers[event]=handler,
};
vm.runInNewContext(read("dist/sw.js"),{self,URL,Set,encodeURIComponent});
for(const [route, expected] of [["chat/general","#chat/general"],["chat/rehearsals","#chat/rehearsals"],["officer/approvals","#officer/approvals"],["organization","#organization"],["https://evil.example","#home"]]){
  let task;
  handlers.push({data:{json:()=>({type:"inbox",title:"New update",route})},waitUntil:p=>{task=p;}});
  await task;
  handlers.notificationclick({notification:{data:notification.data,close(){}},waitUntil:p=>{task=p;}});
  await task;assert.equal(new URL(opened).hash,expected);
}
console.log("PASS: live officer chart, all 14 positions, duplicate/off-list assignments, missing positions, privacy, inbox/badges, protected PDF action, migration guards, and 5 notification routes.");

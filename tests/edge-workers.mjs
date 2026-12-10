import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import crypto from "node:crypto";
import * as nodeModule from "node:module";
if (!nodeModule.stripTypeScriptTypes) { console.log("SKIP edge mock tests: Node 22+ required"); process.exit(0); }
const read=file=>fs.readFileSync(new URL("../"+file,import.meta.url),"utf8");
function load(file,context){
  let handler;
  const src=nodeModule.stripTypeScriptTypes(read(file).replace(/^import .*;\s*$/gm,""),{mode:"transform"});
  vm.runInNewContext(src,{Request,Response,URL,TextEncoder,AbortSignal,crypto:crypto.webcrypto,console,Deno:{env:{get:k=>context.env[k]},serve:fn=>handler=fn},...context});
  return handler;
}
const actor="11111111-1111-4111-8111-111111111111",target="22222222-2222-4222-8222-222222222222";
let adminAllowed=true, targetIsAdmin=false, updateError=null, updates=[];
const admin={
  auth:{getUser:async()=>({data:{user:{id:actor,email_confirmed_at:"now"}},error:null}),admin:{
    getUserById:async()=>({data:{user:{id:target,email:"member@example.test"}},error:null}),
    updateUserById:async(id,params)=>{updates.push({id,params});return updateError?{data:null,error:updateError}:{data:{user:{id,email:"member@example.test"}},error:null}},
  }},
  from:table=>({select:()=>({eq:(field,id)=>({maybeSingle:async()=>({data:table==="yapac_officers"?(id===actor?(adminAllowed?{user_id:actor}:null):(targetIsAdmin?{user_id:target}:null)):{email:"member@example.test"},error:null})})})}),
};
const invite=load("supabase/functions/invite-accounts/index.ts",{env:{SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"mock",YAPAC_SITE_URL:"https://example.test"},createClient:()=>admin});
const resetRequest=(origin="https://example.test")=>new Request("https://example.supabase.co/functions/v1/invite-accounts",{method:"POST",headers:{Origin:origin,Authorization:"Bearer mock","Content-Type":"application/json"},body:JSON.stringify({action:"reset",user_id:target})});
let response=await invite(resetRequest()); assert.equal(response.status,200);
let body=await response.json();assert.equal(body.result.status,"reset");assert.equal(updates[0].id,target);assert.equal(updates[0].params.password,body.result.password);
assert.ok(body.result.password.length>=12);assert.equal(response.headers.get("Cache-Control"),"no-store");
adminAllowed=false;response=await invite(resetRequest());assert.equal(response.status,403);assert.equal(updates.length,1);
adminAllowed=true;targetIsAdmin=true;response=await invite(resetRequest());assert.equal(response.status,403);assert.equal(updates.length,1);
targetIsAdmin=false;updateError={code:"validation_failed",status:422};response=await invite(resetRequest());assert.equal(response.status,502);assert.ok(!(await response.json()).result);
response=await invite(resetRequest("https://wrong.example"));assert.equal(response.status,403);
let sent=[],finished=[],providerError=null;
const job={delivery_id:1,claim_id:actor,dispatch_id:target,announcement_id:target,notification_type:"announcement",title:"Reminder: Rehearsal",notification_body:"Please arrive early",endpoint:"https://fcm.googleapis.com/fcm/send/xyz",p256dh:"A".repeat(87),auth_secret:"B".repeat(22)};
const secret="a".repeat(64);
const push=load("supabase/functions/send-push/index.ts",{
  env:{SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"mock",YAPAC_PUSH_JOB_SECRET:secret,YAPAC_VAPID_SUBJECT:"mailto:admin@example.test",YAPAC_VAPID_PUBLIC_KEY:"A".repeat(87),YAPAC_VAPID_PRIVATE_KEY:"B".repeat(43)},
  timingSafeEqual:crypto.timingSafeEqual,
  webpush:{setVapidDetails(){},sendNotification:async(subscription,payload,options)=>{sent.push({subscription,payload:JSON.parse(payload),options});if(providerError)throw providerError;}},
  fetch:async(url,options)=>{if(url.endsWith("/yapac_claim_push_jobs"))return new Response(JSON.stringify([job]));finished.push(JSON.parse(options.body));return new Response("");},
});
const pushRequest=key=>new Request("https://example.supabase.co/functions/v1/send-push",{method:"POST",headers:{"X-YAPAC-Job-Secret":key}});
response=await push(pushRequest("wrong"));assert.equal(response.status,403);assert.equal(sent.length,0);
response=await push(pushRequest(secret));assert.equal(response.status,200);assert.equal(sent[0].payload.body,"Please arrive early");assert.equal(sent[0].options.TTL,604800);assert.equal(finished.at(-1).outcome,"sent");
providerError={statusCode:410};await push(pushRequest(secret));assert.equal(finished.at(-1).outcome,"gone");
providerError={statusCode:503};await push(pushRequest(secret));assert.equal(finished.at(-1).outcome,"retry");
providerError={statusCode:403};await push(pushRequest(secret));assert.equal(finished.at(-1).outcome,"retry");
console.log("PASS: edge handler authentication, member-only password reset, real Auth update call, failed-reset handling, queued Web Push payload, expiry/retry classification (mocked).");

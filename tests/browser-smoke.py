"""Optional browser smoke test using Playwright/Chromium and an entirely mocked backend."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import sys, tempfile, os

MOCK = """
(() => {
const memberId="11111111-1111-4111-8111-111111111111";
const targetId="22222222-2222-4222-8222-222222222222";
const notice={id:"33333333-3333-4333-8333-333333333333",kind:"update",title:"Campus announcement",body:"Welcome to our annual celebration.",is_published:true,published_at:"2026-12-10T08:00:00Z",activity_status:"planned",audience:"all"};
const member={user_id:targetId,email:"member@example.test",full_name:"Avery Santos",status:"approved",member_role:"member",member_position:null,program:"Bachelor of Arts",committee:"Music",discipline:"music",created_at:"2026-11-30T00:00:00Z"};
const event={id:"44444444-4444-4444-8444-444444444444",title:"Cultural performance",category:"music",description:"Annual event",venue:"Campus auditorium",starts_at:"2027-01-10T08:00:00Z",activity_status:"planned",is_published:true};
let registered=true;
let subscription={endpoint:"https://fcm.googleapis.com/fcm/send/mock",options:{},unsubscribe:async()=>{subscription=null;return true},toJSON:()=>({keys:{p256dh:"A".repeat(87),auth:"B".repeat(22)}})};
Object.defineProperty(Notification,"permission",{configurable:true,get:()=>"granted"});
Notification.requestPermission=async()=>"granted";
const sw={active:true,pushManager:{getSubscription:async()=>subscription,subscribe:async()=>{subscription={endpoint:"https://fcm.googleapis.com/fcm/send/newmock",options:{},unsubscribe:async()=>{subscription=null;return true},toJSON:()=>({keys:{p256dh:"A".repeat(87),auth:"B".repeat(22)}})};return subscription}}};
navigator.serviceWorker.getRegistration=async()=>sw;
navigator.serviceWorker.register=async()=>sw;
window.__calls=[];
const session={user:{id:memberId,email:"admin@example.test"},access_token:"mock-token"};
const reply=data=>Promise.resolve({data,error:null});
const getRows=table=>table==="yapac_announcements"?[notice]:table==="yapac_events"?[event]:table==="yapac_applications"?[member]:[];
const client={auth:{onAuthStateChange:fn=>setTimeout(()=>fn("INITIAL_SESSION",session),0),getSession:()=>reply({session}),signOut:()=>reply(null)},from:table=>{
const q={select:()=>q,eq:()=>q,order:()=>q,range:()=>reply(getRows(table)),maybeSingle:()=>reply(table==="yapac_officers"?(window.__admin?{display_name:"Portal Admin"}:null):table==="yapac_applications"?{...member,user_id:memberId}:table==="yapac_push_subscriptions"?(registered?{endpoint:subscription?.endpoint}:null):null),upsert:()=>{registered=true;return reply(null)},delete:()=>{registered=false;return q},then:(resolve,reject)=>reply(null).then(resolve,reject)};return q;},
rpc:(name,args)=>{window.__calls.push({name,args});const data=name==="yapac_notification_snapshot"?{counts:{announcements:2},items:[{id:1,module:"announcements",title:"Update",body:"New campus update",route:"announcements",created_at:"2026-12-10T00:00:00Z"}],watermark:1}:name==="yapac_send_reminder"?{members:24,devices:18}:name==="yapac_test_push"?{status:"queued",requested_at:new Date().toISOString()}:name==="yapac_push_test_status"?null:[];const promise=reply(data);promise.range=()=>reply(data);return promise;},
functions:{invoke:(name,options)=>{window.__calls.push({name,options});return reply({result:{email:"member@example.test",status:"reset",message:"Password successfully replaced",password:"Yp!temporary-test-only"}})}}
};
window.supabase={createClient:()=>client};
})();
"""

def run(base):
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None,headless=True,args=["--no-sandbox"])
        for width in [320,390,768,1024,1440]:
            page=browser.new_page(viewport={"width":width,"height":900}, service_workers="block")
            page.add_init_script("window.__admin="+("true" if width==1440 else "false")+";")
            page.route("**/vendor/supabase.js",lambda route:route.fulfill(body=MOCK,content_type="application/javascript"))
            # All reads/writes are mocks; forbid external calls.
            page.route("https://*.supabase.co/**",lambda route:route.abort())
            errors=[]
            page.on("pageerror",lambda err:errors.append(str(err)))
            page.goto(base,wait_until="domcontentloaded")
            page.locator(".dashboard-intro").wait_for()
            if page.locator("#app-dialog").is_visible(): page.get_by_role("button",name="Later",exact=True).click()
            page.get_by_text("Enabled on this device",exact=True).wait_for(timeout=9000)
            assert page.locator("[data-unread-total]").inner_text()=="2"
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), f"Overflow at {width}px"
            assert not page.locator("a[href='#chat']").count()
            if width in [390,1440]:
                page.screenshot(path=str(Path(tempfile.gettempdir())/("yapac-dashboard-"+str(width)+".png")),full_page=True)
                page.get_by_role("button",name="Manage alerts").click()
                page.get_by_role("button",name="Send test notification").wait_for()
                page.get_by_role("button",name="Send test notification").click()
                page.get_by_text("Test queued. Wait for the phone alert.",exact=True).wait_for()
                assert page.evaluate("window.__calls.some(c=>c.name==='yapac_test_push')")
                page.get_by_role("button",name="Close dialog").click()
            if width==1440:
                page.goto(base+"#officer/announcements")
                page.get_by_role("button",name="Create reminder").click()
                page.locator("[name=headline]").fill("Rehearsal on Friday")
                page.locator("[name=message]").fill("Please arrive early.")
                page.get_by_role("button",name="Review and send").click()
                page.get_by_role("button",name="Send reminder",exact=True).click()
                page.get_by_text("Reminder published · 24 members/admins · 18 registered devices queued.").wait_for()
                assert page.evaluate("window.__calls.some(c=>c.name==='yapac_send_reminder'&&c.args.headline==='Rehearsal on Friday')")
                page.goto(base+"#officer/applications")
                page.get_by_role("button",name="Reset password",exact=True).click()
                page.get_by_role("button",name="Reset password",exact=True).last.click()
                page.get_by_text("Password reset successful").wait_for()
                assert page.locator("input[readonly]").input_value()=="Yp!temporary-test-only"
                assert page.evaluate("window.__calls.some(c=>c.name==='invite-accounts'&&c.options.body.action==='reset'&&c.options.body.user_id==='22222222-2222-4222-8222-222222222222')")
            assert not errors, (width, errors)
            print("PASS browser", width)
            page.close()
        browser.close()
if __name__=="__main__":
    run(sys.argv[1] if len(sys.argv)>1 else "http://127.0.0.1:18764/")

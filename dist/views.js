import {
  accountStatuses, activityKey, activityStatuses, asLocalInput, attendanceIsOpen, attendanceStatuses,
  clock, dateTime, day, disciplines, escapeHTML as html,
  formatManila, memberRoles, noticeKinds, officerPositions, notificationModules, notificationIcons, safeNotificationRoute,
} from "./content.js";

export const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
export const action = (label, name, style = "outline") =>
  `<button class="button button-${style}" type="button" data-action="${name}">${label}</button>`;
export const feedback = '<p class="form-feedback" role="status"></p>';
export const empty = (message) => `<p class="empty">${html(message)}</p>`;
const linkTo = (route, label, style = "primary") =>
  `<a class="button button-${style}" href="#${route}">${label}</a>`;

function title(name, description = "", actions = "") {
  return `<div class="page-heading"><div><h1>${name}</h1>${description ? `<p>${description}</p>` : ""}</div>${actions}</div>`;
}

function panel(heading, message, controls = "") {
  return `<section class="page-panel"><h2>${heading}</h2><p>${message}</p>${controls}</section>`;
}

function section(label, url, body, linkLabel) {
  return `<section class="section-panel">
    <div class="section-head"><h2>${label}</h2><a href="${url}">${linkLabel}</a></div>
    <div class="stack">${body}</div>
  </section>`;
}

function activityBadge(status) {
  const key = Object.hasOwn(activityStatuses, status) ? status : "planned";
  return `<span class="status-label ${key}">${activityStatuses[key]}</span>`;
}

function activityChangeButton(kind, id) {
  return `<button type="button" class="button button-outline" data-action="change-activity-status"
    data-kind="${kind}" data-id="${html(id)}">Change status</button>`;
}

function eventRow(event) {
  const date = formatManila(event.starts_at, { day: "numeric" });
  const month = formatManila(event.starts_at, { month: "short" });
  return `<a class="event-row" href="#event/${encodeURIComponent(event.id)}">
    <div class="date-tile" aria-hidden="true"><small>${month}</small><b>${date}</b></div>
    <div class="row-content"><h3>${html(event.title)}</h3>
      <p class="meta"><time datetime="${html(event.starts_at)}">${dateTime(event.starts_at)}</time> · ${html(disciplines[event.category])}</p>
      <p class="meta">${icon("map")}${html(event.venue)}</p>
    </div>
    ${activityBadge(event.activity_status)}
  </a>`;
}

function announcementRow(notice) {
  return `<a class="notice-row" href="#notice/${encodeURIComponent(notice.id)}">
    <span class="notice-icon">${icon(notice.kind === "meeting" ? "calendar" : "notice")}</span>
    <div class="row-content"><p class="section-tag">${html(noticeKinds[notice.kind])}</p>
      <h3>${html(notice.title)}</h3><p class="meta">${notice.kind === "meeting" ? dateTime(notice.meeting_at) : day(notice.published_at)}</p>
    </div>
    ${notice.kind === "meeting" ? activityBadge(notice.activity_status) : ""}
  </a>`;
}

export function home(state) {
  const upcoming = state.content.events.filter((event) => attendanceIsOpen(event.activity_status)
    && (event.activity_status === "ongoing" || new Date(event.ends_at ?? event.starts_at) >= Date.now()));
  const eventList = upcoming.slice(0, 2).map(eventRow).join("") || empty("There are no upcoming events.");
  const notices = state.content.announcements.slice(0, 3).map(announcementRow).join("") || empty("There are no published announcements.");
  const name = state.officer?.display_name || state.application?.full_name || "YAPAC member";
  const firstName = name.trim().split(/\s+/)[0];
  const meetings = state.content.announcements.filter((item) => item.kind === "meeting" && attendanceIsOpen(item.activity_status));
  const metrics = [
    ["calendar", "Upcoming events", upcoming.length, "events"],
    ["notice", "Meeting notices", meetings.length, "announcements/meeting"],
    ["bell", "Published updates", state.content.announcements.length, "announcements"],
  ];
  return `<div class="workspace-intro"><div><span class="section-tag">MEMBER DASHBOARD</span><p>Southern Luzon State University · Lucena Campus</p></div><span class="workspace-date">${html(formatManila(new Date(),{weekday:"short",month:"short",day:"numeric",year:"numeric"}))}</span></div><section class="dashboard-intro">
    <div class="hero-content"><p class="hero-kicker"><span></span> YAPAC MEMBER WORKSPACE</p>
      <h1>Hello, ${html(firstName)}!</h1>
      <p>Your stage, your community. Stay on top of campus activities and connect with YAPAC.</p>
      <div class="button-row">${linkTo("attendance", icon("attendance") + " My attendance", "gold")}
        ${state.officer ? linkTo("officer", "Admin desk", "ghost") : linkTo("announcements/meeting", "Meeting notices", "ghost")}</div>
    </div>
    <div class="hero-art" aria-hidden="true"><span class="hero-orbit orbit-one"></span><span class="hero-orbit orbit-two"></span><img src="./assets/yapac-seal.png" alt=""></div>
  </section>
  <div class="dashboard-metrics">${metrics.map(([symbol, label, count, link]) => `<a href="#${link}" class="metric-card"><span class="metric-symbol">${icon(symbol)}</span><div><p>${label}</p><strong>${count}</strong></div><span class="metric-arrow" aria-hidden="true">↗</span></a>`).join("")}</div>
  <div class="alert-dashboard">
    <div class="dashboard-quick"><div><span class="quick-icon">${icon("bell")}</span><div><span class="section-tag">STAY CONNECTED</span><strong>Phone notifications</strong><p data-push-label>Checking this device…</p></div></div>${action("Manage alerts","notifications","primary")}</div>
    <button class="dashboard-inbox" type="button" data-action="notification-center"><span class="quick-icon">${icon("notice")}</span><span><strong data-unread-total>0</strong><small>Unread updates</small></span><span class="metric-arrow">↗</span></button>
  </div>
  <section class="quick-access"><div class="section-head"><h2>Quick access</h2><span class="meta">Your essentials</span></div><div class="quick-access-grid">
    <a href="#announcements/meeting"><span class="quick-icon">${icon("calendar")}</span><strong>Meeting notices</strong><span>↗</span></a>
    <a href="#announcements/minutes"><span class="quick-icon">${icon("notice")}</span><strong>Meeting minutes</strong><span>↗</span></a>
    <a href="#organization"><span class="quick-icon">${icon("accounts")}</span><strong>Organization</strong><span>↗</span></a>
    <a href="#account"><span class="quick-icon">${icon("user")}</span><strong>My account</strong><span>↗</span></a>
  </div></section>
  <div class="section-grid">
    ${section("Upcoming events", "#events", eventList, "View all →")}
    ${section("Announcements", "#announcements", notices, "View all →")}
  </div>
  <section class="dashboard-org-link"><div><span class="section-tag">YAPAC LEADERSHIP</span><h2>Meet your organization officers</h2><p>View the current officer lineup and assigned positions for A.Y. 2026–2027.</p></div>${linkTo("organization", "View organization chart", "outline")}</section><section class="dashboard-disciplines"><div class="section-head"><h2>Explore performing arts</h2></div><div class="discipline-grid">${Object.entries(disciplines).map(([key,label])=>`<a class="discipline-card" href="#events/${key}">${icon(key)}<span>${html(label)}</span></a>`).join("")}</div></section>
  `;
}

export function siteStatus(connection) {
  if (connection === "loading") return '<aside class="site-status" role="status">Loading campus updates…</aside>';
  if (connection === "offline") return `<aside class="site-status" role="status"><strong>Connection unavailable</strong><span>Reconnect to load member updates.</span><button class="text-button" data-action="refresh-content" type="button">Retry</button></aside>`;
  return "";
}

export function catalog(sectionName, filter, content, search = "") {
  const isEvents = sectionName === "events";
  const labels = isEvents ? disciplines : noticeKinds;
  const group = isEvents ? "event category" : "announcement type";
  const buttons = Object.entries({ all: "All", ...labels }).map(([key, label]) =>
    `<button type="button" class="filter" data-filter="${key}" aria-pressed="${key === filter}">${label}</button>`).join("");
  return `${isEvents ? title("Events", "Browse performances, workshops, and campus activities.") :
    filter === "meeting" ? title("Meeting Notices", "Your assigned meeting notices and campus meetings.") :
    filter === "minutes" ? title("Minutes of Meeting") : title("Announcements")}
    <div class="filter-bar">
      <div class="filters" role="group" aria-label="Filter by ${group}">${buttons}</div>
      <label class="filter-search">${icon("search")}<input type="search" id="catalog-search"
        value="${html(search)}" placeholder="Search ${sectionName}" aria-label="Search ${sectionName}"></label>
    </div>
    <div id="catalog-results" class="list-results">${catalogResults(sectionName, filter, content, search)}</div>`;
}

export function catalogResults(sectionName, filter, content, search) {
  const isEvents = sectionName === "events";
  const keyword = search.toLowerCase().trim();
  const list = content[sectionName].filter((item) => {
    const kind = item.category ?? item.kind;
    return (filter === "all" || filter === kind)
      && [item.title, item.venue, item.description ?? item.body]
        .some((value) => String(value ?? "").toLowerCase().includes(keyword));
  });
  if (!list.length) return empty("No " + sectionName + " match this view.");
  if (!isEvents) return `<div class="stack">${list.map(announcementRow).join("")}</div>`;
  const now = Date.now();
  const pastEvent = (event) => event.activity_status === "completed" || event.activity_status === "cancelled"
    || (event.activity_status !== "ongoing" && new Date(event.ends_at ?? event.starts_at) < now);
  const past = list.filter(pastEvent).reverse();
  const upcoming = list.filter((event) => !pastEvent(event));
  const eventGroup = (label, entries) => entries.length
    ? `<h2 class="list-head">${label}</h2><div class="stack">${entries.map(eventRow).join("")}</div>` : "";
  return eventGroup("Upcoming", upcoming) + eventGroup("Past events", past);
}

export function detail(kind, record, loading) {
  const isEvent = kind === "event";
  const group = isEvent ? ["events", "events"] : {
    meeting: ["announcements/meeting", "meeting notices"],
    minutes: ["announcements/minutes", "minutes"],
  }[record?.kind] ?? ["announcements", "announcements"];
  const back = `<a class="back-link" href="#${group[0]}">Back to ${group[1]}</a>`;
  if (!record) return back + panel(loading ? "Loading…" : "Unavailable", loading
    ? "Looking up this campus update." : "This item is unavailable or was unpublished.", action("Refresh", "refresh-content"));
  const category = isEvent ? disciplines[record.category] : noticeKinds[record.kind];
  const detailDate = isEvent ? record.starts_at : record.meeting_at;
  const location = record.venue;
  const when = detailDate ? `<div><dt>${record.ends_at ? "Starts" : "Date and time"} (PHT)</dt><dd>${dateTime(detailDate)}</dd></div>` : "";
  const ending = record.ends_at ? `<div><dt>Ends (PHT)</dt><dd>${dateTime(record.ends_at)}</dd></div>` : "";
  const where = location ? `<div><dt>Venue</dt><dd>${html(location)}</dd></div>` : "";
  const facts = when || where ? `<dl class="detail-facts">${when}${ending}${where}</dl>` : "";
  const print = record.kind === "meeting" ? action(icon("print") + " Print notice", "print-notice", "primary") : "";
  const save = isEvent ? action(icon("calendar") + " Add to calendar", "download-event", "primary") : "";
  const attachment = record.attachment_path
    ? action(record.kind === "minutes" ? "Download minutes" : "View notice PDF", record.kind === "meeting" ? "view-notice-document" : "download-document", "primary") : "";
  return `<article class="content-width">${back}<div class="page-panel details">
    <p class="section-tag">${html(category)}${record.notice_no ? " · " + html(record.notice_no) : ""}</p>
    <div class="detail-heading"><h1>${html(record.title)}</h1>
      ${isEvent || record.kind === "meeting" ? activityBadge(record.activity_status) : ""}
    </div>
    ${isEvent ? "" : `<p class="meta">Published ${day(record.published_at)}${record.audience === "selected" ? " · By invitation" : ""}</p>`}
    ${facts}<p class="detail-body">${html(record.description ?? record.body)}</p>
    <div class="button-row">${attachment}${print}${save}${action(icon("link") + " Copy link", "copy-link")}</div>
  </div></article>`;
}

export function printableNotice(notice) {
  return `<img src="./assets/yapac-seal.png" width="64" height="64" alt="YAPAC logo">
    <h1>${html(notice.title)}</h1>
    ${notice.notice_no ? `<p><strong>${html(notice.notice_no)}</strong></p>` : ""}
    <p>${dateTime(notice.meeting_at)} (PHT)</p><p>${html(notice.venue)}</p>
    <div class="detail-body">${html(notice.body)}</div>`;
}

const refreshAccount = () => action("Refresh status", "refresh-account");

export function approvalGate(state) {
  let content;
  if (state.accessLoading) content = panel("Checking access", "Loading your account and approval status…");
  else if (state.accessError) content = panel("Account status unavailable", "Check your connection and refresh your account status.", refreshAccount());
  else content = requestStatus(state);
  return content + `<div class="gate-actions">${action("Sign out", "signout")}</div>`;
}

function requestStatus(state) {
  if (state.officer) return panel("Admin account", "Manage records, publish updates, and review account requests.",
    linkTo("officer", "Open Admin Desk"));
  const application = state.application;
  if (!application) return `<section class="form-card"><h2>Request a YAPAC account</h2>
    <p>Submit your member details. An administrator will verify your identity and assign your role.</p>
    <form data-form="application">
      ${profileFields()}
      <label class="field">Message <span class="form-note">Optional</span><textarea name="message" maxlength="500"></textarea></label>
      <p class="form-note">Only administrators can approve accounts and assign roles. Your name appears beside your messages once approved.</p>
      ${feedback}<div>${submit("Submit request")}</div>
    </form></section>`;
  const status = application.status;
  const description = {
    pending: "Your registration is complete. An administrator will verify your details and assign your role. This screen refreshes automatically.",
    approved: "Account role: User. Member classification: " + roleLabel(application) + ". You can view your attendance, read campus updates, and enable phone notifications.",
    declined: "Your request was declined. Contact a YAPAC officer on campus if you need to discuss it.",
    suspended: "Your account is suspended. Contact a YAPAC officer about reactivating your access.",
  };
  const controls = status === "approved"
    ? `<div class="button-row">${linkTo("announcements", "Campus updates")}${action("Notifications", "notification-center")}</div>`
    : status === "pending" ? `<div class="button-row">${refreshAccount()}${action("Enable approval alerts", "notifications", "primary")}${action("Install app", "install")}</div>` : refreshAccount();
  return `<section class="page-panel"><div class="approval-state ${html(status)}"><span class="metric-symbol">${icon(status === "approved" ? "user" : "notice")}</span><span class="status-label ${html(status)}">${html(accountStatuses[status])}</span></div><h2>${html(accountStatuses[status])}${status === "pending" ? " approval" : status === "approved" ? " · User account" : " account"}</h2><p>${html(description[status])}</p>${controls}</section>`;
}

export function accountPage(state, isJoin = false) {
  const heading = isJoin
    ? title("Join YAPAC", "Get involved in dance, music, theater, and cultural presentations at SLSU Lucena.")
    : title("Your account", state.session ? html(state.session.user.email) : "Manage your YAPAC access.");
  const accountControls = !isJoin ? panel("Account settings", "Manage your password and notification preferences.",
    `<div class="button-row">${action("Change password", "update-password")}${action("Phone alerts", "notifications")}${action("Notifications", "notification-center")}${action("Sign out", "signout")}</div>`) : "";
  return heading + `<div class="account-grid">${requestStatus(state)}${accountControls}</div>`;
}

function personBadge(name) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase();
  return `<span class="person-badge" aria-hidden="true">${html(initials)}</span>`;
}

export function attendancePage(state) {
  const name = state.officer?.display_name ?? state.application?.full_name ?? "YAPAC Member";
  const role = state.officer ? "Admin" : "User · " + roleLabel(state.application);
  const program = state.application?.committee || state.application?.program;
  const heading = title("My Attendance", "", action("Refresh", "refresh-attendance"));
  return heading + `<section class="attendance-profile">${personBadge(name)}
    <div><h2>${html(name)}</h2><p class="meta">${html(role)}${program ? " · " + html(program) : ""}</p></div>
  </section>` + attendanceHistory(state.attendance, state.attendanceError);
}

export function individualAttendancePage(state, personId) {
  const back = '<a class="back-link" href="#officer/attendance/people">Back to member attendance</a>';
  if (!state.officer) return panel("Admin access required", "Open My Attendance to view your personal record.");
  if (!state.attendanceDirectory) return back + empty(state.officerError.attendance ? "The member list could not be loaded." : "Loading member portal…");
  const person = state.attendanceDirectory.find((entry) => entry.user_id === personId);
  if (!person) return back + empty("This member portal is unavailable.");
  const profile = state.attendanceProfiles.get(personId);
  const actions = viewButtons(person);
  return back + title("Attendance portal", "", actions)
    + `<section class="attendance-profile">${personBadge(person.full_name)}
      <div><h2>${html(person.full_name)}</h2><p class="meta">${html(person.program ?? person.member_role)} · ${html(person.email)}</p></div>
    </section>` + attendanceHistory(profile?.records, profile?.error);
}

function viewButtons(person) {
  return `<div class="button-row">${action("Refresh", "refresh-member-attendance")}
    <button class="button button-primary" type="button" data-action="post-member-attendance" data-id="${html(person.user_id)}">Record attendance</button>
  </div>`;
}

function attendanceHistory(entries, error) {
  if (error) return empty("Attendance could not be loaded. Use Refresh to try again.");
  if (!entries) return '<p role="status" class="meta">Loading attendance…</p>';
  if (!entries.length) return empty("No attendance records yet.");

  const counts = Object.keys(attendanceStatuses).map((status) => `<div class="attendance-metric">
    <span class="status-label ${status}">${attendanceStatuses[status]}</span>
    <strong>${entries.filter((record) => record.status === status).length}</strong>
  </div>`).join("");
  const records = entries.map((record) => {
    const session = record.session;
    const label = attendanceStatuses[record.status];
    const date = session?.attendance_date ? day(session.attendance_date + "T00:00:00+08:00") : "";
    const type = session?.meeting_id ? "Meeting" : session?.event_id ? "Event" : "";
    return `<tr><td data-label="Activity"><strong>${html(session?.title ?? "Meeting or activity")}</strong>
      ${type ? `<div class="meta">${type}</div>` : ""}</td>
      <td data-label="Date">${date}</td><td data-label="Status"><span class="status-label ${html(record.status)}">${html(label)}</span></td>
      <td data-label="Remarks">${record.remarks ? html(record.remarks) : "—"}</td></tr>`;
  }).join("");
  return `<div class="attendance-metrics">${counts}</div>
    <div class="table-wrap" tabindex="0" aria-label="Attendance history">
      <table class="attendance-table attendance-history"><thead><tr><th scope="col">Activity</th><th scope="col">Date</th>
        <th scope="col">Status</th><th scope="col">Remarks</th></tr></thead><tbody>${records}</tbody></table>
    </div>`;
}

const adminTabs = Object.freeze({
  announcements: "Announcements", events: "Events", approvals: "Account Approval",
  applications: "Account Management", roles: "Roles & Access", attendance: "Attendance",
});

export function officerPage(state, sectionName, attendanceView = {}) {
  const headingText = { approvals: "Account Approval", applications: "Account Management", roles: "Roles & Access", attendance: "Member Attendance" }[sectionName] ?? "Admin Desk";
  const description = {
    approvals: "Verify each applicant, then choose their membership classification and approve or decline their access.",
    applications: "Manage member access, assign classifications, and create accounts without sending emails.",
    roles: "Assign system access separately from a member’s organizational role. Users access member features; Admins manage the portal.",
    attendance: "Choose a scheduled meeting or event, or open a member’s attendance history.",
  }[sectionName] ?? (state.officer ? "Signed in as " + html(state.officer.display_name) + "." : "Manage YAPAC records and access.");
  const heading = title(headingText, description);
  if (!state.officer) return heading + panel("Admin access required", "An admin account can open the Admin Desk.", linkTo("account", "Back to your account"));

  const tabs = Object.entries(adminTabs).map(([key, label]) =>
    `<a href="#officer/${key}" class="tab" data-notification-key="${key === "announcements" ? "admin-notices" : key === "attendance" ? "admin-attendance" : key}"${key === sectionName ? ' aria-current="page"' : ""}>${label}</a>`).join("");
  const add = {
    applications: action(icon("upload") + " Upload accounts CSV", "upload-accounts", "primary"),
    roles: "",
    attendance: action(icon("upload") + " Upload attendance CSV", "upload-attendance", "primary"),
    events: action("New event", "new-record", "primary"),
    announcements: action("New announcement", "new-record") + action("New meeting notice", "new-meeting") + action("Upload minutes", "new-minutes", "primary"),
    approvals: "",
  }[sectionName];
  const search = ["applications", "roles"].includes(sectionName) ? `<label class="filter-search">${icon("search")}
    <input type="search" id="account-search" value="${html(state.accountSearch)}" placeholder="Search accounts" aria-label="Search accounts">
  </label>` : sectionName === "attendance" && attendanceView.byPerson ? `<label class="filter-search">${icon("search")}
    <input type="search" id="attendance-search" value="${html(state.attendanceSearch)}" placeholder="Find a member" aria-label="Search member attendance">
  </label>` : "";

  return heading + `<section class="broadcast-card"><span class="broadcast-icon">${icon("bell")}</span><div><span class="section-tag">ADMIN BROADCAST</span><h2>Send a reminder to everyone</h2><p>Publish an update and queue phone alerts for approved members and admins with enabled devices.</p></div>${action("Create reminder","new-reminder","gold")}</section>${sectionName === "approvals" ? `<div class="admin-summary"><span class="metric-symbol">${icon("accounts")}</span><div><p class="meta">AWAITING REVIEW</p><strong id="approval-count">${state.officerData.approvals?.length ?? "—"}</strong></div><p>Verify a student’s identity before approving their account. Only administrators assign roles.</p></div>` : ""}<div class="admin-tools">
    <nav class="tab-list" aria-label="Admin sections">${tabs}</nav>
  </div><section class="section-panel">
    <div class="admin-tools">${search}<div class="button-row">${action("Refresh", "refresh-officer")}${add}</div></div>
    ${sectionName === "attendance" ? `<nav class="tab-list attendance-tabs" aria-label="Attendance view">
      <a class="tab" href="#officer/attendance"${!attendanceView.byPerson ? ' aria-current="page"' : ""}>By meeting or event</a>
      <a class="tab" href="#officer/attendance/people"${attendanceView.byPerson ? ' aria-current="page"' : ""}>By person</a>
    </nav>` : ""}
    <div id="officer-results">${officerResults(state, sectionName, attendanceView)}</div>
  </section>`;
}

export function officerResults(state, sectionName, attendanceView = {}) {
  if (state.officerError[sectionName]) return empty("The list could not be loaded. Use Refresh to try again.");
  const records = state.officerData[sectionName];
  if (!records) return '<p class="meta" role="status">Loading records…</p>';
  if (sectionName === "roles") return accountRoleDirectory(state, records);
  if (sectionName === "attendance") {
    return attendanceView.byPerson ? attendanceDirectory(state, records)
      : activityAttendance(state.attendanceActivities, attendanceView.activity, attendanceView.roster);
  }
  if (!records.length) {
    const message = { approvals: "There are no pending requests.", applications: "There are no member accounts.", attendance: "There are no attendance uploads." };
    return empty(message[sectionName] ?? "There are no records yet.");
  }
  if (sectionName === "applications" || sectionName === "approvals") {
    const query = state.accountSearch.toLowerCase().trim();
    const approvedView = sectionName === "approvals";
    const visible = approvedView ? records : records.filter((record) =>
      [record.full_name, record.email, record.member_code, record.committee, record.program].some((value) => String(value ?? "").toLowerCase().includes(query)));
    if (!visible.length) return empty("No accounts match your search.");
    const choices = approvedView ? { pending: "Choose decision", approved: "Approve", declined: "Decline" } : accountStatuses;
    return `<div class="admin-list">${visible.map((record) => `
      <article class="admin-row account-review-card">
        <div class="review-identity">${personBadge(record.full_name)}<div class="row-content"><h3>${html(record.full_name)}</h3>
          <p class="meta">${[record.email, record.member_code, record.committee || record.program].filter(Boolean).map(html).join(" · ")}</p>
          <p class="meta">${approvedView ? "Awaiting admin assignment" : html(roleLabel(record))}</p>
          ${record.message ? `<p class="application-note">${html(record.message)}</p>` : ""}
        </div></div>
        <span class="status-label ${html(record.status)}">${html(accountStatuses[record.status])}</span>
        <form class="application-controls" data-form="review" data-section="${sectionName}" data-id="${html(record.user_id)}">
          <div class="form-grid">
            <label class="field">Decision<select name="status" aria-label="Status for ${html(record.full_name)}">${options(choices, record.status)}</select></label>
            ${roleFields("member_role", "member_position", memberRoles,
              approvedView ? "member" : record.member_role,
              approvedView ? "" : record.member_position, "Assigned role")}
          </div>
          ${submit("Save decision", "primary")}
        </form>
        ${!approvedView ? `<button type="button" class="button button-outline" data-action="admin-reset-password" data-id="${html(record.user_id)}">Reset password</button>` : ""}
      </article>`).join("")}</div>`;
  }
  return `<div class="admin-list">${records.map((record) => `
    <article class="admin-row">
      <div class="row-content"><h3>${html(record.title)}</h3>
        <p class="meta">${record.category ? html(disciplines[record.category]) + " · " + dateTime(record.starts_at) : html(noticeKinds[record.kind])}</p></div>
      <div class="button-row">
      <span class="status-label${record.is_published ? " live" : ""}">${record.is_published ? "Published" : "Draft"}${record.audience === "selected" ? " · Selected" : ""}</span>
      ${record.category || record.kind === "meeting" ? activityBadge(record.activity_status) + activityChangeButton(record.category ? "event" : "meeting", record.id) : ""}
      <button type="button" class="button button-outline" data-action="edit-record" data-id="${html(record.id)}">Edit</button>
    </div></article>`).join("")}</div>`;
}

function activityOptions(activities, current = "", onlyOpen = false) {
  return [["meeting", "Meeting notices"], ["event", "Events"]].map(([kind, label]) => {
    const options = activities.filter((activity) => activity.kind === kind).map((activity) => {
      const key = activityKey(activity);
      const status = activityStatuses[activity.activity_status];
      const available = !onlyOpen || attendanceIsOpen(activity.activity_status);
      return `<option value="${html(key)}"${key === current ? " selected" : ""}${available ? "" : " disabled"}>
        ${html(activity.title)} · ${dateTime(activity.starts_at)} · ${html(status)}
      </option>`;
    }).join("");
    return options ? `<optgroup label="${label}">${options}</optgroup>` : "";
  }).join("");
}

function attendancePicker(activities) {
  return `<label class="field">Meeting or event
    <select name="activity" required>
      <option value="">Choose a meeting or event</option>${activityOptions(activities, "", true)}
    </select>
  </label>`;
}

function activityAttendance(activities, activity, roster) {
  if (!activities?.length) return empty("Publish a meeting notice or event to open its attendance roster.");
  const picker = `<label class="field activity-picker">Meeting or event
    <select id="attendance-activity">${activityOptions(activities, activity ? activityKey(activity) : "")}</select>
  </label>`;
  if (!activity) return picker + empty("Choose a published meeting or event.");
  const open = attendanceIsOpen(activity.activity_status);
  const heading = `<div class="activity-heading">
    <div><h2>${html(activity.title)}</h2><p class="meta">${dateTime(activity.starts_at)} PHT</p></div>
    <div class="button-row">${activityBadge(activity.activity_status)}${activityChangeButton(activity.kind, activity.id)}</div>
  </div>`;
  if (!roster) return picker + heading + '<p role="status" class="meta">Loading attendance roster…</p>';
  if (roster.error) return picker + heading + empty("Could not load this roster. Use Refresh to try again.");
  if (!roster.people.length) return picker + heading + empty(open ? "There are no approved invitees for this activity." : "No attendance was posted for this activity.");
  const statuses = { unmarked: "Unmarked", ...attendanceStatuses };
  const rows = roster.people.map((person) => `<tr data-attendance-person="${html(person.email)}">
    <td data-label="Person"><strong>${html(person.full_name)}</strong><div class="meta">${html(person.member_role)}</div></td>
    <td data-label="Attendance">${open ? `<select name="roster_status" aria-label="Attendance for ${html(person.full_name)}">${options(statuses, person.status)}</select>`
      : `<span class="status-label ${html(person.status)}">${html(statuses[person.status])}</span>`}</td>
    <td data-label="Remarks">${open ? `<input name="roster_remarks" aria-label="Remarks for ${html(person.full_name)}" maxlength="200"
      value="${html(person.remarks)}" placeholder="Optional">` : html(person.remarks || "—")}</td>
  </tr>`).join("");
  const table = `<div class="table-wrap" tabindex="0" aria-label="Activity attendance roster">
    <table class="attendance-table attendance-roster"><thead><tr><th scope="col">Person</th>
      <th scope="col">Attendance</th><th scope="col">Remarks</th></tr></thead><tbody>${rows}</tbody></table>
  </div>`;
  const future = asLocalInput(activity.starts_at).slice(0, 10) > asLocalInput(new Date().toISOString()).slice(0, 10);
  return picker + heading + (open ? `<form data-form="activity-attendance" data-activity="${html(activityKey(activity))}">
    ${table}${feedback}
    <div class="activity-footer">
      <p class="form-note">${future ? "Finalization opens on the scheduled date (PHT)." : "Finalize to post attendance and mark this activity Completed."}</p>
      <div class="button-row"><button type="submit" name="mode" value="draft" class="button button-outline">Save draft</button>
        <button type="submit" name="mode" value="finalize" class="button button-primary"${future ? " disabled" : ""}>Finalize attendance</button></div>
    </div>
  </form>` : table);
}

export function activityStatusForm(activity) {
  const choices = { planned: "Planned", ongoing: "Ongoing", cancelled: "Cancelled" };
  const attendanceLink = activity.is_published === false ? "" :
    `<div class="button-row"><a href="#officer/attendance/${html(activityKey(activity))}">Open attendance</a></div>`;
  return `<form data-form="activity-status">
    <p>${html(activity.title)} · ${dateTime(activity.starts_at)}</p>
    <div>${activityBadge(activity.activity_status)}</div>
    ${select("New status", "activity_status", choices, choices[activity.activity_status] ? activity.activity_status : "ongoing")}
    <p class="form-note">Use Finalize attendance to mark the activity Completed.</p>
    ${attendanceLink}
    ${feedback}<div>${submit("Save status")}</div>
  </form>`;
}

function attendanceDirectory(state, uploads) {
  const keyword = state.attendanceSearch.trim().toLowerCase();
  const list = (state.attendanceDirectory ?? []).filter((person) =>
    [person.full_name, person.email, person.program].some((value) => String(value ?? "").toLowerCase().includes(keyword)));
  const cards = list.map((person) => `<a class="person-card" href="#officer/attendance/${encodeURIComponent(person.user_id)}">
    ${personBadge(person.full_name)}
    <div><h3>${html(person.full_name)}</h3><p class="meta">${html(person.program ?? person.member_role)}</p></div>
  </a>`).join("");
  const activityList = uploads.map((upload) => `<li>${html(upload.title)} · ${day(upload.attendance_date + "T00:00:00+08:00")}</li>`).join("");
  return (cards ? `<div class="person-grid">${cards}</div>` : empty("No members match this view."))
    + (activityList ? `<details class="attendance-uploads"><summary>Recorded activities</summary><ul>${activityList}</ul></details>` : "");
}

function options(values, selected = "") {
  return Object.entries(values).map(([key, name]) =>
    `<option value="${html(key)}"${key === selected ? " selected" : ""}>${html(name)}</option>`).join("");
}

function field(label, name, attributes, value = "") {
  return `<label class="field">${label}<input name="${name}" ${attributes} value="${html(value)}"></label>`;
}

function select(label, name, values, selected = "", includePlaceholder = false) {
  const prefix = includePlaceholder ? '<option value="">Choose one</option>' : "";
  return `<label class="field">${label}<select name="${name}" required>${prefix}${options(values, selected)}</select></label>`;
}

function accountRoleDirectory(state, records) {
  const query = state.accountSearch.toLowerCase().trim();
  const visible = records.filter((record) =>
    [record.full_name, record.email, record.account_role, record.account_status, record.member_role, record.member_position]
      .some((value) => String(value ?? "").toLowerCase().includes(query)));
  if (!visible.length) return empty(records.length ? "No accounts match your search." : "There are no approved user accounts yet.");
  return `<div class="admin-list">${visible.map((record) => {
    const isSelf = record.user_id === state.session?.user?.id;
    const canChange = Boolean(record.can_change_role) && !isSelf;
    const accountRole = record.account_role === "admin" ? "Admin" : "User";
    const memberRole = record.member_position || memberRoles[record.member_role] || "Member";
    const note = isSelf
      ? "You cannot change your own admin access."
      : !record.can_change_role
        ? record.account_status === "admin_only"
          ? "No member profile is attached; role changes are locked to protect admin access."
          : `Account status: ${html(accountStatuses[record.account_status] || record.account_status)}. Approve this account before promoting it to Admin.`
        : `${html(memberRole)} · ${html(accountStatuses[record.account_status] || "Approved")}`;
    return `<article class="admin-row role-admin-row">
      <div class="row-content">
        <h3>${html(record.full_name)}</h3>
        <p class="meta">${html(record.email)}</p>
        <p class="meta">Member classification: ${html(memberRole)}</p>
        <p class="form-note">${note}</p>
      </div>
      <span class="status-label ${record.account_role === "admin" ? "live" : "approved"}">${accountRole}</span>
      <form class="application-controls role-controls" data-form="accountRole" data-id="${html(record.user_id)}">
        <label class="field">Account role
          <select name="account_role" aria-label="Account role for ${html(record.full_name)}" ${canChange ? "" : "disabled"}>
            <option value="user"${record.account_role === "user" ? " selected" : ""}>User</option>
            <option value="admin"${record.account_role === "admin" ? " selected" : ""}>Admin</option>
          </select>
        </label>
        <button type="submit" class="button button-outline" ${canChange ? "" : "disabled"}>Save role</button>
      </form>
    </article>`;
  }).join("")}</div>`;
}

function roleLabel(application) {
  return application?.member_position || memberRoles[application?.member_role] || "Member";
}

function roleFields(roleName, positionName, choices, role = "member", position = "", label = "Requested role") {
  const officer = role === "org_officer";
  const positions = Object.fromEntries(officerPositions.map((name) => [name, name]));
  if (position && !Object.hasOwn(positions, position)) positions[position] = position;
  return `<label class="field">${label}
    <select name="${roleName}" data-role-select required>${options(choices, role)}</select>
  </label>
  <label class="field" data-position-field${officer ? "" : " hidden"}>Officer position
    <select name="${positionName}"${officer ? " required" : " disabled"}><option value="">Choose a position</option>
      ${options(positions, position ?? "")}
    </select>
  </label>`;
}

function profileFields() {
  return `${field("Full name", "full_name", 'autocomplete="name" maxlength="100" required')}
    ${field("Student ID / Member code", "member_code", 'maxlength="40" required')}
    ${field("Committee / section", "committee", 'maxlength="80" placeholder="Optional"')}`;
}

export function submit(label, style = "primary") {
  return `<button type="submit" class="button button-${style}">${label}</button>`;
}

function passwordField(label, name, autocomplete, min) {
  return `<label class="field">${label}<span class="password-field"><input name="${name}" type="password" minlength="${min}" maxlength="72" autocomplete="${autocomplete}" required><button type="button" data-action="toggle-password" aria-pressed="false">Show</button></span></label>`;
}
export function authForm(type, note) {
  const email = field("Email / sign-in ID", "email", 'type="email" autocomplete="email" maxlength="254" required');
  const password = (newPassword) => field(newPassword ? "New password" : "Password", "password",
    `type="password" autocomplete="${newPassword ? "new-password" : "current-password"}" maxlength="128" ${newPassword ? 'minlength="8"' : ""} required`);
  if (type === "signup") return `<form data-form="signup" id="signup-form" method="post">
    ${profileFields()}${email}
    ${passwordField("Create password", "password", "new-password", 12)}
    ${passwordField("Confirm password", "confirm", "new-password", 12)}
    <p class="form-note">Use at least 12 characters. No email verification is required. Your email is only your sign-in ID; the admin approves access and assigns your role.</p>
    ${feedback}${submit("Create account and request approval")}</form>`;
  if (type === "reset") return `<div class="info-callout"><strong>Ask your YAPAC administrator</strong><p>Bring your student ID or member code so an administrator can verify your identity and issue a temporary password. No reset email is sent.</p></div>`;
  if (type === "password") return `<form data-form="password">${note ? `<p>${html(note)}</p>` : ""}
    ${password(true)}<p class="form-note">Use at least 8 characters.</p>${feedback}<div>${submit("Save password")}</div></form>`;

}

export function recordEditor(sectionName, record = {}, people = [], recipients = []) {
  const events = sectionName === "events";
  const venue = field("Venue", "venue", "maxlength=160" + (events ? " required" : ""), record.venue);
  const bodyField = events ? "description" : "body";
  const extra = events
    ? `${select("Arts discipline", "category", disciplines, record.category ?? "", true)}
      <div class="form-grid">${field("Starts (PHT)", "starts_at", 'type="datetime-local" required', asLocalInput(record.starts_at))}
        ${field("Ends (PHT)", "ends_at", 'type="datetime-local"', asLocalInput(record.ends_at))}</div>${venue}`
    : `${select("Announcement type", "kind", noticeKinds, record.kind ?? "update")}
      <div id="meeting-fields" class="stack" hidden>
        <div class="form-grid"><div id="notice-number-field">${field("Notice number", "notice_no", "maxlength=40", record.notice_no)}</div>
          ${field("Meeting date and time (PHT)", "meeting_at", 'type="datetime-local"', asLocalInput(record.meeting_at))}</div>${venue}
        <label class="field"><span id="attachment-label">Attachment</span>
          <input type="file" name="notice_document" accept=".pdf,application/pdf" aria-describedby="attachment-help">
          <span class="form-note" id="attachment-help"></span>
        </label>${record.attachment_path ? '<p class="form-note">A file is attached. Choose another file to replace it.</p>' : ""}
      </div>
      <fieldset class="recipient-settings" id="recipient-settings" hidden>
        <legend>Recipients</legend>
        ${select("Send to", "audience", { all: "All approved members", selected: "Selected people" }, record.audience ?? "all")}
        <div id="recipient-picker" class="stack" hidden>
          ${field("Find a person", "recipient_search", 'type="search" autocomplete="off"')}
          <p class="meta" id="recipient-count" role="status"></p>
          <div class="recipient-list">
            ${people.map((person) => `<label class="recipient-option" data-recipient-option>
              <input name="recipients" type="checkbox" value="${html(person.user_id)}"${recipients.includes(person.user_id) ? " checked" : ""}>
              <span><strong>${html(person.full_name)}</strong><small>${html(person.email)}</small></span>
            </label>`).join("") || empty("No approved accounts are available.")}
          </div>
        </div>
      </fieldset>`;
  return `<form data-form="record">
    ${field("Title", "title", "maxlength=120 required", record.title)}
    ${extra}
    <label class="field">${events ? "Description" : "Announcement text"}<textarea name="${bodyField}" maxlength="4000"${events ? " required" : ""}>${html(record[bodyField])}</textarea></label>
    <label><input type="checkbox" name="published"${record.is_published ? " checked" : ""}> Published</label>
    ${feedback}<div>${submit("Save " + (events ? "event" : "announcement"))}</div>
  </form>`;
}

export function uploadForm() {
  return `<form data-form="upload-accounts">
    <p>Upload up to 20 accounts. Each new account receives a temporary password shown only in the result. Share it privately after verifying identity. All accounts start pending admin approval. No email is sent.</p>
    <a href="./assets/accounts-template.csv" download>Download CSV template</a>
    <label class="field">Accounts CSV<input type="file" name="accounts_csv" accept=".csv,text/csv" required></label>
    <p class="form-note">For discipline, use dance, music, theater, or culture.</p>
    <div id="upload-preview"></div>${feedback}
    <div><button type="submit" class="button button-primary" disabled>Create accounts</button></div>
  </form>`;
}

export function attendanceUploadForm(activities) {
  if (!activities.some((activity) => attendanceIsOpen(activity.activity_status))) {
    return empty("Publish a Planned or Ongoing meeting notice or event to upload attendance.");
  }
  return `<form data-form="upload-attendance">
    ${attendancePicker(activities)}
    <a href="./assets/attendance-template.csv" download>Download attendance CSV template</a>
    <label class="field">Attendance CSV<input type="file" name="attendance_csv" accept=".csv,text/csv" required></label>
    <p class="form-note">Use Present, Late, Absent, or Excused. Uploads post the listed records and notify those members on enabled devices.</p>
    <div id="upload-preview"></div>${feedback}
    <div><button type="submit" class="button button-primary" disabled>Upload and notify</button></div>
  </form>`;
}

export function attendanceEntryForm(person, activities) {
  if (!activities.some((activity) => attendanceIsOpen(activity.activity_status))) {
    return empty("There are no open meeting notices or events for this member.");
  }
  return `<form data-form="post-member-attendance">
    <p>${html(person.full_name)} · ${html(person.email)}</p>
    ${attendancePicker(activities)}
    ${select("Status", "attendance_status", attendanceStatuses, "", true)}
    ${field("Remarks", "remarks", 'maxlength="200"')}
    ${feedback}<div>${submit("Save and notify")}</div>
  </form>`;
}

// Credentials appear only in the authenticated admin's result dialog, never in browser storage.
export function credentialsResult(results) {
  return `<p class="form-note">Share temporary passwords privately, only after verifying identity. Ask each member to change their password after signing in. Closing this dialog removes the displayed passwords.</p>
  <div class="credential-results">${results.map((item) => `<article class="credential-card"><strong>${html(item.email)}</strong><p class="meta">${html(item.message)}</p>${item.password ? `<label class="field">Temporary password<input readonly value="${html(item.password)}" autocomplete="off" spellcheck="false"></label>` : ""}</article>`).join("")}</div>`;
}

export function organizationPage(state) {
  const org = state.organization;
  const heading = title("Organization Chart", "Youth Alliance for Performing Arts and Culture · A.Y. 2026–2027", action("Refresh", "refresh-organization"));
  if (org?.error) return heading + panel("Unable to load officer accounts", "Check your connection or ask the administrator to apply the organization-chart database update.", action("Retry", "refresh-organization"));
  if (!org?.loaded) return heading + '<p class="meta" role="status">Loading current officer accounts…</p>';
  const records = org.records ?? [];
  const standard = new Set(officerPositions.map(position => position.toLocaleLowerCase()));
  const positions = new Map(officerPositions.map(position => [position.toLocaleLowerCase(), []]));
  const extras = new Map();
  for (const record of records) {
    const position = String(record.position || "").trim();
    const key = position.toLocaleLowerCase();
    if (standard.has(key)) positions.get(key).push(record);
    else if (position) {
      if (!extras.has(position)) extras.set(position, []);
      extras.get(position).push(record);
    }
  }
  const filled = [...positions.values()].filter(list => list.length).length;
  const card = (position, people, featured = false) => `<article class="org-position${featured ? " org-president" : ""}${people.length ? "" : " org-vacant"}">
    <p class="org-position-title">${html(position)}</p>
    ${people.length ? people.map(person => `<div class="org-person"><span class="org-avatar" aria-hidden="true">${icon("user")}</span><h3>${html(person.full_name)}</h3><span class="org-state"><i></i> Active officer</span></div>`).join("") : `<div class="org-person"><span class="org-avatar" aria-hidden="true">${icon("user")}</span><h3>Not existing</h3><span class="org-state vacant"><i></i> No approved officer account</span></div>`}
  </article>`;
  const tiers = [
    ["Executive leadership", ["President"]],
    ["Vice President", ["Vice President"]],
    ["Executive officers", ["Secretary", "Assistant Secretary", "Treasurer", "Auditor"]],
    ["Committee officers", ["Legal Matters", "Project Manager", "Public Information Officer", "Layout Artist"]],
    ["Year representatives", ["1st Year Representative", "2nd Year Representative", "3rd Year Representative", "4th Year Representative"]],
  ];
  return heading + `<section class="org-shell" aria-label="YAPAC organization chart">
    <div class="org-header-art"><img src="./assets/organization-header.webp" alt="Southern Luzon State University Lucena Campus · Youth Alliance for Performing Arts and Culture · A.Y. 2026–2027"></div>
    <div class="org-intro"><div><p class="org-kicker">THE PEOPLE BEHIND THE ARTS</p><h2>YAPAC Officers</h2><p>Official account-based organization chart</p></div>
      <div class="org-summary"><span><strong>${records.length}</strong> Active accounts</span><span><strong>${filled}/${officerPositions.length}</strong> Positions filled</span></div>
    </div>
    <div class="org-chart">${tiers.map(([label, names], i) => `<section class="org-tier ${names.length === 1 ? "org-single" : ""}"><h3 class="org-tier-label">${html(label)}</h3><div class="org-tier-grid">${names.map(position => card(position, positions.get(position.toLocaleLowerCase()), i === 0)).join("")}</div></section>`).join("")}
      ${extras.size ? `<section class="org-tier"><h3 class="org-tier-label">Other assigned positions</h3><div class="org-tier-grid">${[...extras].map(([position, people])=>card(position, people)).join("")}</div></section>` : ""}
    </div>
    <p class="org-footnote">${icon("accounts")} Automatically updated from approved member accounts. Positions are assigned by the administrator.${state.officer ? ' <a href="#officer/applications">Manage officer assignments →</a>' : ""}</p>
  </section>`;
}

export function reminderForm() {
  return `<div class="reminder-preview"><span class="quick-icon">${icon("bell")}</span><div><strong>Broadcast to all members</strong><p>Approved members and administrators will see this reminder in Announcements. Registered devices receive a phone alert. The reminder title and message preview may appear on lock screens.</p></div></div>
  <form data-form="reminder"><label class="field">Reminder title<input name="headline" required maxlength="100" placeholder="e.g. General assembly tomorrow"></label>
  <label class="field">Message<textarea name="message" required maxlength="1000" rows="5" placeholder="What should everyone know?"></textarea></label>
  <p class="form-note">Do not include private information.</p>${feedback}<div class="button-row">${action("Cancel","close-dialog")}<button type="submit" class="button button-primary">Review and send</button></div></form>`;
}

export function notificationCenter(snapshot, hasError = false) {
  const total = Object.values(Object.fromEntries(Object.entries(snapshot?.counts ?? {}).filter(([key])=>!key.startsWith("chat-")))).reduce((sum,n)=>sum+Number(n),0);
  const items = (snapshot?.items ?? []).filter(item=>!String(item.module).startsWith("chat-"));
  return `<div class="inbox-summary"><div><span class="section-tag">YOUR UPDATES</span><h3>${total} unread notification${total === 1 ? "" : "s"}</h3></div>
    <div class="button-row">${action("Phone alerts", "notifications")}${total ? action("Mark all as read", "read-all-notifications", "primary") : ""}</div></div>
    ${hasError ? `<p class="form-feedback">The notification center could not load. Ask your admin to apply the latest database update, or retry.</p>${action("Retry", "refresh-notifications")}` : ""}
    <div class="inbox-list">${items.length ? items.map(item => `<a class="inbox-item${item.read_at ? "" : " unread"}" data-notification-id="${html(item.id)}" href="#${html(safeNotificationRoute(item.route))}">
      <span class="inbox-icon">${icon(notificationIcons[item.module] || "bell")}</span><div class="inbox-copy">
      <span class="inbox-module">${html(notificationModules[item.module] || "YAPAC")}</span><strong>${html(item.title)}</strong><p>${html(item.body)}</p><time>${html(dateTime(item.created_at))}</time></div>${item.read_at ? "" : '<span class="unread-dot" aria-label="Unread"></span>'}
    </a>`).join("") : '<p class="empty">No notifications yet. New updates will appear here even if phone alerts are turned off.</p>'}</div>
    <p class="meta">Recent 60 updates · Open an update to mark it read.</p>`;
}

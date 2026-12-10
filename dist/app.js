import {
  accountStatuses, activityKey, activityStatuses, asTimestamp, attendanceStatuses,
  disciplines, escapeHTML as html, eventCalendar, memberRoles, noticeKinds,
  parseAccountsCsv, parseAttendanceCsv, notificationCount,
} from "./content.js";
import { config } from "./config.js";
import * as api from "./backend.js";
import * as view from "./views.js";

const main = document.querySelector("main");
const appView = document.getElementById("app-view");
const gate = document.getElementById("access-gate");
const signInPanel = document.getElementById("signin-panel");
const accountGate = document.getElementById("account-gate-status");
const signInForm = document.getElementById("signin-form");
const signInSubmit = document.getElementById("signin-submit");
const signupPanel = document.getElementById("signup-panel");
const accessTabs = document.getElementById("access-tabs");
const confirmDialog = document.getElementById("confirm-dialog");
const setupMessage = "Connect your Supabase project to save changes. Follow README.md in the ZIP.";
const dialog = document.querySelector("dialog");
const dialogContent = document.getElementById("dialog-content");
const toastElement = document.getElementById("toast");
const menu = document.getElementById("main-nav-links");
const menuButton = document.querySelector(".menu-toggle");
const contentViews = new Set(["home", "events", "announcements", "event", "notice"]);
const allViews = new Set([...contentViews, "account", "join", "officer", "attendance", "organization"]);
const adminSections = ["announcements", "events", "approvals", "applications", "roles", "attendance"];
const blankContent = () => ({ events: [], announcements: [] });
try {
  localStorage.removeItem("yapac-public:" + api.appUrl + ":" + config.supabaseUrl);
} catch {
  // The app does not store member records in browser storage.
}

const state = {
  mode: api.mode,
  content: blankContent(),
  connection: api.client ? "loading" : "ready",
  authReady: !api.client,
  session: null,
  officer: null,
  application: null,
  accessLoading: false,
  accessError: false,
  officerData: {},
  officerError: {},
  search: { events: "", announcements: "" },
  attendance: null,
  attendanceError: false,
  attendanceDirectory: null,
  attendanceActivities: [],
  activityRoster: null,
  attendanceProfiles: new Map(),
  attendanceSearch: "",
  accountSearch: "",
  notifications: { counts: {}, items: [], watermark: 0 },
  notificationError: false,
  pushStatus: "checking",
  organization: { loaded: false, records: [], error: false },
};
const uuidPattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let route = readRoute();
let pendingInstall;
let pendingContent;
let pendingAttendance;
let lastContentLoad = 0;
let accessVersion = 0;
let toastTimer;
let dialogKind = "";
let editContext = null;
let csvRows = [];
let attendanceRequest = null;
let activityStatusContext = null;
let rosterRequest = null;
let authReturnHandled = false;
const officerRequests = new Map();
const attendanceRequests = new Map();
let signingUp = false;
let pendingConfirmation;
let dirtyForm;
let notificationRequest;
let notificationMarking = false;
let organizationRequest;
let noticePdfUrl;
let notificationEpoch = 0;
let pushSync = null;
let lastPushSync = 0;
let reminderRequest = null;

function readRoute() {
  const [name = "home", param = "", target = "", activityId = ""] = location.hash.slice(1).split("/");
  return {
    name: allViews.has(name) ? name : "home",
    param,
    personId: uuidPattern.test(target) ? target : "",
    byPerson: target === "people",
    activityKey: ["meeting", "event"].includes(target) && uuidPattern.test(activityId) ? target + "/" + activityId : "",
  };
}

function filterFor({ name, param } = route) {
  return Object.hasOwn(name === "events" ? disciplines : noticeKinds, param) ? param : "all";
}

const adminTab = () => adminSections.includes(route.param) ? route.param : "announcements";
const memberAccess = () => Boolean(state.session && !state.accessLoading && !state.accessError && (state.officer || state.application?.status === "approved"));

const personRoute = () => route.name === "officer" && adminTab() === "attendance" ? route.personId : "";

const isActivityAttendance = () => route.name === "officer" && adminTab() === "attendance" && !route.byPerson && !personRoute();

function attendanceView() {
  const activities = state.attendanceActivities;
  const activity = route.activityKey
    ? activities.find((item) => activityKey(item) === route.activityKey) ?? null
    : activities[0] ?? null;
  const roster = activity && state.activityRoster?.key === activityKey(activity) ? state.activityRoster : null;
  return { byPerson: route.byPerson, activity, roster };
}

function currentRecord() {
  const records = route.name === "event" ? state.content.events : state.content.announcements;
  return records.find((record) => record.id === route.param);
}

function renderPage(focus = false) {
  const allowed = memberAccess();
  const opening = !allowed || appView.hidden;
  document.body.classList.toggle("auth-locked", !allowed);
  document.getElementById("app-header").hidden = !allowed;
  document.getElementById("app-footer").hidden = !allowed;
  document.getElementById("mobile-bottom").hidden = !allowed;
  document.getElementById("signin-brand").hidden = allowed;
  gate.hidden = allowed;
  appView.hidden = !allowed;

  if (!allowed) {
    appView.replaceChildren();
    const showSignup = !state.session && state.mode === "live" && signingUp;
    document.getElementById("gate-title").textContent = state.session ? "Your account" : showSignup ? "Create your account" : "Sign in to YAPAC";
    document.getElementById("gate-subtitle").textContent = state.session ? "Track your access while the admin reviews your account." : showSignup ? "Register once. Your administrator handles approval and roles." : "Welcome back. Your campus community awaits.";
    accessTabs.hidden = Boolean(state.session) || state.mode !== "live";
    for (const tab of accessTabs.querySelectorAll("button")) {
      tab.setAttribute("aria-pressed", String((tab.dataset.action === "show-signup") === showSignup));
    }
    signInPanel.hidden = Boolean(state.session) || showSignup;
    signupPanel.hidden = !showSignup;
    if (showSignup && !signupPanel.firstChild) signupPanel.innerHTML = view.authForm("signup");
    accountGate.hidden = !state.session;
    accountGate.innerHTML = state.session ? view.approvalGate(state) : "";
    document.getElementById("signin-help").hidden = state.mode !== "live";
    const note = document.getElementById("signin-note");
    note.hidden = state.authReady && state.mode !== "setup";
    note.textContent = state.mode === "setup" ? "Check the Supabase settings in config.js." : "Checking your saved session…";
    signInSubmit.disabled = !state.authReady || state.mode === "setup";
    if (focus) {
      animateEntry(gate);
      main.focus({ preventScroll: true });
    }
    return;
  }

  const pages = {
    home: () => view.home(state),
    events: () => view.catalog("events", filterFor(), state.content, state.search.events),
    announcements: () => view.catalog("announcements", filterFor(), state.content, state.search.announcements),
    event: () => view.detail("event", currentRecord(), state.connection === "loading"),
    notice: () => view.detail("notice", currentRecord(), state.connection === "loading"),
    join: () => view.accountPage(state, true),
    account: () => view.accountPage(state),
    officer: () => personRoute() ? view.individualAttendancePage(state, personRoute()) : view.officerPage(state, adminTab(), attendanceView()),
    attendance: () => view.attendancePage(state),
    organization: () => view.organizationPage(state),
  };
  appView.innerHTML = (contentViews.has(route.name) ? view.siteStatus(state.connection) : "") + pages[route.name]();
  if (focus || opening) animateEntry(appView);

  const noticeSection = { meeting: "meetings", minutes: "minutes" };
  let navSection = { event: "events", notice: noticeSection[currentRecord()?.kind] ?? "announcements", join: "account" }[route.name] ?? route.name;
  if (route.name === "announcements") navSection = noticeSection[route.param] ?? "announcements";
  if (route.name === "officer" && ["approvals", "applications", "roles", "attendance"].includes(route.param)) navSection = "admin-" + route.param;
  document.querySelectorAll("[data-nav]").forEach((link) => {
    if (link.dataset.nav === navSection) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  document.getElementById("admin-nav").hidden = !state.officer;
  const activeLink = menu.querySelector("[aria-current=page]");
  document.getElementById("nav-page-name").textContent = activeLink?.dataset.navLabel || activeLink?.textContent.trim() || "Your workspace";
  paintNotificationBadges();
  paintPushStatus();

  if (focus) {
    window.scrollTo({ top: 0, behavior: "instant" });
    main.focus({ preventScroll: true });
  }
}

function clearMemberData() {
  notificationEpoch++;
  state.pushStatus = "checking";
  lastPushSync = 0;
  pushSync = null;
  reminderRequest = null;
  notificationRequest = null;
  notificationMarking = false;
  organizationRequest = null;
  state.notifications = {counts:{},items:[],watermark:0};
  state.notificationError = false;
  state.organization = {loaded:false,records:[],error:false};
  paintNotificationBadges();
  pendingContent = null;
  pendingAttendance = null;
  lastContentLoad = 0;
  state.content = blankContent();
  state.connection = api.client ? "loading" : "ready";
  state.officerData = {};
  state.officerError = {};
  state.attendance = null;
  state.attendanceError = false;
  state.attendanceDirectory = null;
  state.attendanceActivities = [];
  state.activityRoster = null;
  rosterRequest = null;
  state.attendanceProfiles.clear();
  attendanceRequests.clear();
  state.attendanceSearch = "";
  state.accountSearch = "";
  state.search = { events: "", announcements: "" };
  officerRequests.clear();
  document.getElementById("print-area").replaceChildren();
}

function showToast(message) {
  clearTimeout(toastTimer);
  toastElement.textContent = message;
  toastElement.hidden = false;
  toastTimer = setTimeout(() => { toastElement.hidden = true; }, 4600);
}

function errorMessage(error) {
  if (navigator.onLine === false) return "You are offline. Reconnect and try again.";
  if (error?.code === "23505") return "This record already exists. Refresh to see the current status.";
  if (error?.code === "42501") return "Your account does not have access to do that.";
  return error?.message || "The action could not be completed. Try again.";
}

function setFeedback(form, message, success = false) {
  const element = form.querySelector(".form-feedback");
  if (!element) return;
  element.textContent = message;
  element.classList.toggle("success", success);
}

const editedForms = new Set(["reminder", "record", "upload-accounts", "upload-attendance", "post-member-attendance", "activity-attendance", "activity-status", "signup", "application"]);
const offeredInstall = new Set();
let installCandidate;

function animateEntry(element) {
  if (!element.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  element.animate([{ opacity: 0, transform: "translateY(7px)" }, { opacity: 1, transform: "translateY(0)" }],
    { duration: 190, easing: "ease-out" });
}

function warnBeforeUnload(event) {
  event.preventDefault();
  event.returnValue = true;
}

function markDirty(field) {
  if (!editedForms.has(field.form?.dataset.form) || field.type === "search") return;
  dirtyForm = field.form;
  window.addEventListener("beforeunload", warnBeforeUnload);
}

function clearDirty(form = dirtyForm) {
  if (form !== dirtyForm) return;
  dirtyForm = null;
  window.removeEventListener("beforeunload", warnBeforeUnload);
}

function confirmAction(title, message, label, action) {
  pendingConfirmation = action;
  document.getElementById("confirm-title").textContent = title;
  document.getElementById("confirm-message").textContent = message;
  document.getElementById("confirm-button").textContent = label;
  if (!confirmDialog.open) confirmDialog.showModal();
}

function requestDialogClose() {
  if (dirtyForm && dialogContent.contains(dirtyForm)) {
    confirmAction("Discard changes?", "The changes in this form will be lost.", "Discard changes", closeDialog);
  } else {
    closeDialog();
  }
}

function offerInstall() {
  const userId = state.session?.user.id;
  if (!installCandidate || installCandidate !== userId || !memberAccess() || dialog.open || confirmDialog.open) return;
  installCandidate = null;
  if (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true) return;
  const storageKey = "yapac-install-offer:" + api.appUrl + ":" + userId;
  if (offeredInstall.has(storageKey)) return;
  try {
    if (localStorage.getItem(storageKey)) return;
    localStorage.setItem(storageKey, "seen");
  } catch {
    // Keep the offer once per session if storage is unavailable.
  }
  offeredInstall.add(storageKey);
  showDialog("install-offer", "Install YAPAC", '<p>Add YAPAC to your home screen for quick access to your portal.</p>'
    + '<div class="button-row">' + view.action("Later", "close-dialog") + view.action("Install app", "accept-install", "primary") + '</div>');
}

function releaseNoticePdf() {
  if (noticePdfUrl) URL.revokeObjectURL(noticePdfUrl);
  noticePdfUrl = null;
}
function showDialog(kind, title, content) {
  if (kind !== "notice-preview") releaseNoticePdf();
  dialog.classList.toggle("document-preview", kind === "notice-preview");
  if (dirtyForm && dialogContent.contains(dirtyForm)) clearDirty();
  dialogKind = kind;
  document.getElementById("dialog-title").textContent = title;
  dialogContent.innerHTML = content;
  if (!dialog.open) dialog.showModal();
}

function closeDialog() {
  if (dirtyForm && dialogContent.contains(dirtyForm)) clearDirty();
  dialogKind = "";
  if (dialog.open) dialog.close();
}

function closeMenu() {
  menu.classList.remove("open");
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.setAttribute("aria-label", "Open menu");
}

function openAuth(type, note) {
  if (!api.client) return;
  const titles = { signup: "Request a YAPAC account", reset: "Reset password", password: "Set your password" };
  showDialog("auth-" + type, titles[type], view.authForm(type, note));
}

async function refreshContent(force = false) {
  if (!api.client || !memberAccess()) return;
  const userId = state.session.user.id;
  if (pendingContent) {
    if (!force) return;
    await pendingContent.catch(() => {});
    if (!memberAccess() || state.session.user.id !== userId) return;
  }
  const request = api.memberContent();
  pendingContent = request;
  try {
    const content = await request;
    if (pendingContent !== request || !memberAccess()) return;
    state.content = content;
    state.connection = "ready";
    lastContentLoad = Date.now();
  } catch {
    if (pendingContent === request) state.connection = "offline";
  } finally {
    if (pendingContent === request) {
      pendingContent = null;
      if (memberAccess() && contentViews.has(route.name)) renderPage();
    }
  }
}

async function refreshAttendance() {
  if (!api.client || !memberAccess() || pendingAttendance) return;
  const request = api.attendanceFor(state.session.user.id);
  pendingAttendance = request;
  try {
    const records = await request;
    if (pendingAttendance !== request || !memberAccess()) return;
    state.attendance = records;
    state.attendanceError = false;
  } catch {
    if (pendingAttendance === request) state.attendanceError = true;
  } finally {
    if (pendingAttendance === request) {
      pendingAttendance = null;
      if (memberAccess() && route.name === "attendance") renderPage();
    }
  }
}

async function refreshMemberAttendance(personId) {
  if (!state.officer || !personId || attendanceRequests.has(personId)) return;
  const request = api.attendanceFor(personId);
  attendanceRequests.set(personId, request);
  try {
    const records = await request;
    if (attendanceRequests.get(personId) === request) state.attendanceProfiles.set(personId, { records });
  } catch {
    if (attendanceRequests.get(personId) === request) state.attendanceProfiles.set(personId, { error: true });
  } finally {
    if (attendanceRequests.get(personId) === request) {
      attendanceRequests.delete(personId);
      if (personRoute() === personId) renderPage();
    }
  }
}

async function refreshAccount({ quiet = false } = {}) {
  const userId = state.session?.user.id;
  if (!userId) return;
  const sequence = ++accessVersion;
  const original = [state.officer?.display_name, state.application?.status, state.application?.member_role, state.application?.member_position, state.accessError].join("|");
  const hadAccess = memberAccess();
  const wasOfficer = Boolean(state.officer);
  if (!quiet && !hadAccess) {
    state.accessLoading = true;
    renderPage();
  }
  try {
    const access = await api.accountAccess(userId);
    if (sequence !== accessVersion) return;
    state.officer = access.officer;
    state.application = access.application;
    state.accessError = false;
  } catch {
    if (sequence !== accessVersion) return;
    state.officer = null;
    state.application = null;
    state.accessError = true;
  }
  state.accessLoading = false;
  const allowed = memberAccess();
  if (hadAccess && !allowed) {
    clearMemberData();
    closeDialog();
  }
  if (wasOfficer && !state.officer) {
    state.officerData = {};
    state.officerError = {};
    state.attendanceDirectory = null;
    state.attendanceActivities = [];
    state.activityRoster = null;
    rosterRequest = null;
    state.attendanceProfiles.clear();
    attendanceRequests.clear();
    officerRequests.clear();
    closeDialog();
  }
  const changed = original !== [state.officer?.display_name, state.application?.status, state.application?.member_role, state.application?.member_position, state.accessError].join("|");
  if (!quiet || changed) renderPage();
  if (allowed && !hadAccess) {
    void refreshContent();
    void refreshNotifications(true);
    if (!state.officer && state.application?.status === "approved") installCandidate = userId;
    offerInstall();
  }
  syncPrivateView();
  void syncPushDevice();
}

async function authChanged(event, session) {
  const previousId = state.session?.user.id;
  const currentId = session?.user.id;
  const initial = !state.authReady;
  state.authReady = true;
  state.session = session;
  if (initial || previousId !== currentId) {
    accessVersion++;
    clearMemberData();
    state.officer = null;
    state.application = null;
    state.accessError = false;
    state.accessLoading = Boolean(session);
    if (session || previousId) {
      clearDirty();
      signingUp = false;
      signInForm.reset();
      signupPanel.replaceChildren();
      confirmDialog.close();
      closeDialog();
    }
    renderPage();
    if (session) void refreshAccount();
  }
  if (session && event === "PASSWORD_RECOVERY") {
    authReturnHandled = true;
    location.hash = "#account";
    openAuth("password", "Choose the password you want to use for your YAPAC account.");
  } else if (session && !authReturnHandled && api.emailReturn.type === "invite") {
    authReturnHandled = true;
    location.hash = "#account";
    openAuth("password", "Your invitation is accepted. Set a password to sign in again.");
  }
}

function routeChanged() {
  if (location.hash === "#main-content") {
    main.focus();
    return;
  }
  const next = readRoute();
  route = next;
  closeMenu();
  renderPage(true);
  if (api.client && memberAccess() && contentViews.has(route.name)) {
    const missingDetail = ["event", "notice"].includes(route.name) && !currentRecord();
    if (missingDetail || Date.now() - lastContentLoad > 45000) void refreshContent();
  }
  if (state.session && ["account", "join", "officer", "attendance"].includes(route.name) && !state.accessLoading) {
    void refreshAccount({ quiet: true });
  }
  if (route.name === "attendance") void refreshAttendance();
  if (personRoute()) void refreshMemberAttendance(personRoute());
  if (route.name === "organization") void refreshOrganization();
  syncPrivateView();
  void refreshNotifications(true);
}

function syncPrivateView() {
  if (api.client && memberAccess() && route.name === "organization" && !state.organization.loaded && !state.organization.error) void refreshOrganization();
  if (api.client && route.name === "attendance" && memberAccess() && !state.attendance && !state.attendanceError) {
    void refreshAttendance();
  }
  const person = personRoute();
  if (isActivityAttendance() && state.officer) void refreshActivityRoster();
  if (state.officer && person && !state.attendanceProfiles.has(person)) void refreshMemberAttendance(person);
  const section = adminTab();
  if (route.name === "officer" && state.officer && !state.officerData[section] && !state.officerError[section]) {
    void refreshOfficer(section);
  }
}

async function refreshOfficer(section) {
  if (!api.client || !state.officer || officerRequests.has(section)) return;
  const userId = state.session.user.id;
  const marker = Symbol(section);
  officerRequests.set(section, marker);
  state.officerError[section] = false;
  try {
    const loadAttendance = section === "attendance";
    const [records, people, activities] = await Promise.all([
      api.officerRecords(section), loadAttendance ? api.activePeople() : null,
      loadAttendance ? api.attendanceActivities() : null,
    ]);
    if (state.session?.user.id === userId && state.officer && officerRequests.get(section) === marker) {
      state.officerData[section] = records;
      if (people) state.attendanceDirectory = people;
      if (activities) state.attendanceActivities = activities;
    }
  } catch {
    if (state.session?.user.id === userId) state.officerError[section] = true;
  } finally {
    if (officerRequests.get(section) === marker) officerRequests.delete(section);
  }
  if (section === "attendance" && personRoute()) renderPage();
  else renderOfficerResults(section);
  if (section === "attendance" && isActivityAttendance() && !state.officerError.attendance) await refreshActivityRoster(true);
}

function renderOfficerResults(section) {
  if (route.name !== "officer" || adminTab() !== section) return;
  const results = document.getElementById("officer-results");
  if (results) results.innerHTML = view.officerResults(state, section, attendanceView());
  paintNotificationBadges();
  const count = document.getElementById("approval-count");
  if (count && section === "approvals") count.textContent = state.officerData.approvals?.length ?? "—";
}

async function refreshActivityRoster(force = false) {
  if (!state.officer || !isActivityAttendance()) return;
  const { activity } = attendanceView();
  if (!activity) return;
  const key = activityKey(activity);
  if (rosterRequest?.key === key || (!force && state.activityRoster?.key === key)) return;
  const current = { key };
  rosterRequest = current;
  state.activityRoster = null;
  renderOfficerResults("attendance");
  try {
    const people = await api.attendanceRoster(activity);
    if (rosterRequest === current) state.activityRoster = { key, people };
  } catch {
    if (rosterRequest === current) state.activityRoster = { key, error: true };
  } finally {
    if (rosterRequest === current) {
      rosterRequest = null;
      renderOfficerResults("attendance");
    }
  }
}

function discardRosterChanges(action) {
  if (dirtyForm?.dataset.form !== "activity-attendance") return action();
  return confirmAction("Discard attendance changes?", "Save a draft first if you want to keep these edits.",
    "Discard changes", () => { clearDirty(); return action(); });
}

function selectAttendanceActivity(select) {
  const selected = select.value;
  const { activity } = attendanceView();
  if (activity && dirtyForm?.dataset.form === "activity-attendance") select.value = activityKey(activity);
  discardRosterChanges(() => { location.hash = "#officer/attendance/" + selected; });
}

function standalone() {
  return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

async function installApp() {
  closeMenu();
  if (standalone()) {
    showToast("YAPAC is already open as an app.");
    return;
  }
  if (pendingInstall) {
    const prompt = pendingInstall;
    pendingInstall = null;
    await prompt.prompt();
    return;
  }
  showDialog("install", "Install YAPAC", `<p>Open the deployed HTTPS website on your device.</p><ul class="install-steps">
    <li><strong>Android</strong> — In Chrome, open the menu and select <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
    <li><strong>iPhone or iPad</strong> — In Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. Open YAPAC from its new icon.</li>
    <li><strong>Desktop</strong> — In Chrome or Edge, look for the install icon in the address bar or the browser menu.</li>
  </ul>`);
}

function paintNotificationBadges() {
  const counts = Object.fromEntries(Object.entries(state.notifications.counts || {}).filter(([key])=>!key.startsWith("chat-")));
  const total = Object.values(counts).reduce((sum,n)=>sum + Number(n),0);
  document.querySelectorAll("[data-unread-total]").forEach(node=>node.textContent=total>99?"99+":String(total));
  if(memberAccess()&&navigator.setAppBadge){(total?navigator.setAppBadge(total):navigator.clearAppBadge?.())?.catch?.(()=>{});}
  document.querySelectorAll("[data-nav], [data-notification-key], .notification-button").forEach(node => {
    const key = node.dataset.notificationKey || node.dataset.nav;
    const count = key ? notificationCount(counts,key) : total;
    if (!node.dataset.navLabel) node.dataset.navLabel = node.textContent.trim();
    let badge = node.querySelector(".module-notification-badge");
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "module-notification-badge";
      node.append(badge);
    }
    badge.hidden = !count;
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.setAttribute("aria-label", count + " unread");
    if (node.classList.contains("notification-button")) node.setAttribute("aria-label", count ? "Notifications, " + count + " unread" : "Notifications");
  });
}

async function refreshOrganization() {
  if (!api.client || !memberAccess()) return;
  if (organizationRequest) return organizationRequest.catch(()=>{});
  const epoch = notificationEpoch;
  const request = api.organizationChart();
  organizationRequest = request;
  try {
    const records = await request;
    if (epoch === notificationEpoch && memberAccess()) state.organization = {loaded:true,records,error:false};
  } catch {
    if (epoch === notificationEpoch && memberAccess()) state.organization = {...state.organization,error:true};
  } finally {
    if (organizationRequest === request) {
      organizationRequest = null;
      if (route.name === "organization" && memberAccess()) renderPage();
    }
  }
}

function activeNotificationScope() {
  if (route.name === "attendance") return {modules:["attendance"]};
  if (route.name === "events") return {modules:["events"]};
  if (route.name === "event" && currentRecord()) return {modules:["events"],destination:"event/" + route.param};
  if (route.name === "announcements") return {modules:[route.param === "meeting" ? "meetings" : route.param === "minutes" ? "minutes" : "announcements"]};
  if (route.name === "notice" && currentRecord()) return {modules:[currentRecord().kind === "meeting" ? "meetings" : currentRecord().kind === "minutes" ? "minutes" : "announcements"],destination:"notice/" + route.param};
  if (route.name === "account" || route.name === "join") return {modules:["account"]};
  if (route.name === "organization") return {modules:["organization"]};
  if (route.name === "officer" && state.officer) {
    if (personRoute()) return null;
    const section = adminTab();
    return {modules:section === "announcements" ? ["announcements","meetings","minutes"] : section === "events" ? ["events"] : section === "attendance" ? ["admin-attendance"] : [section]};
  }
  return null;
}
async function markVisibleNotifications(snapshot) {
  if (notificationMarking || !memberAccess() || document.visibilityState !== "visible" || dialog.open || dirtyForm) return;
  const scope = activeNotificationScope();
  if (!scope || !scope.modules.some(key=>Number(snapshot.counts?.[key]) > 0)) return;
  if (scope.destination && !(snapshot.items || []).some(item=>item.route===scope.destination&&!item.read_at)) return;
  const epoch = notificationEpoch;
  const routeHash = location.hash;
  notificationMarking = true;
  try {
    let ready = true;
    if (contentViews.has(route.name)) {
      await refreshContent(true);
      ready = state.connection === "ready" && (!["notice","event"].includes(route.name) || Boolean(currentRecord()));
    } else if (route.name === "attendance") {
      if (pendingAttendance) await pendingAttendance.catch(()=>{});
      else await refreshAttendance();
      ready = Boolean(state.attendance) && !state.attendanceError;
    } else if (route.name === "organization") {
      await refreshOrganization();
      ready = state.organization.loaded && !state.organization.error;
    } else if (route.name === "officer") {
      // Do not reset an admin's editable attendance forms in the background.
      const section=adminTab();
      if (officerRequests.has(section)) return;
      await refreshOfficer(section);
      ready = Boolean(state.officerData[section]) && !state.officerError[section];
    } else if (route.name === "account" || route.name === "join") {
      await refreshAccount({quiet:true});
      ready = !state.accessError && !state.accessLoading;
    }
    if (!ready || epoch !== notificationEpoch || location.hash !== routeHash || !memberAccess() ||
      document.visibilityState !== "visible" || dialog.open || dirtyForm) return;
    await api.markNotificationsRead({...scope,through: snapshot.watermark});
    if (epoch === notificationEpoch) await refreshNotifications();
  } catch {
    // Badges stay unread and can be cleared after reconnection.
  } finally {
    if (epoch === notificationEpoch) notificationMarking = false;
  }
}

async function refreshNotifications(readVisible = false) {
  if (!api.client || !memberAccess()) return;
  const epoch = notificationEpoch;
  if (notificationRequest) {
    await notificationRequest.catch(()=>{});
    if (readVisible && epoch === notificationEpoch) void markVisibleNotifications(state.notifications);
    return;
  }
  const request = api.notificationSnapshot();
  notificationRequest = request;
  try {
    const snapshot = await request;
    if (epoch !== notificationEpoch || !memberAccess()) return;
    state.notifications = snapshot || {counts:{},items:[],watermark:0};
    state.notificationError = false;
  } catch {
    if (epoch === notificationEpoch) state.notificationError = true;
  } finally {
    if (notificationRequest === request) {
      notificationRequest = null;
      paintNotificationBadges();
      if (dialogKind === "notification-center" && dialog.open) dialogContent.innerHTML = view.notificationCenter(state.notifications,state.notificationError);
    }
  }
  if (readVisible && epoch === notificationEpoch && !state.notificationError) void markVisibleNotifications(state.notifications);
}

async function markNotificationRead(id = null) {
  if (!memberAccess()) return;
  const epoch = notificationEpoch, through = state.notifications.watermark;
  if (!through) return;
  try {
    await api.markNotificationsRead({through,id});
    if (epoch === notificationEpoch) await refreshNotifications();
  } catch(error) { showToast(errorMessage(error)); }
}
async function openNotificationCenter() {
  if (!memberAccess()) return notificationSettings();
  showDialog("notification-center","Notifications",view.notificationCenter(state.notifications,state.notificationError));
  await refreshNotifications();
}

const deviceLabels = {
  checking:"Checking this device…",active:"Enabled on this device",off:"Tap to enable phone alerts",
  blocked:"Blocked in your device settings",repair:"Reconnect your device",offline:"Offline · reconnect to check",
  unsupported:"Install the app or use a supported browser",error:"Unable to verify · tap to retry",setup:"Admin setup required",
};
function paintPushStatus() {
  document.querySelectorAll("[data-push-label]").forEach(node=>node.textContent=deviceLabels[state.pushStatus] || deviceLabels.checking);
  document.querySelectorAll("[data-push-dot]").forEach(node=>node.dataset.status=state.pushStatus);
}
const canPush = () => state.session && !state.accessLoading && !state.accessError && (memberAccess() || state.application?.status==="pending");
async function syncPushDevice(force = false) {
  if (!canPush()) return;
  if (pushSync) return pushSync;
  if (!force && Date.now()-lastPushSync<60000) return;
  const userId=state.session.user.id, epoch=notificationEpoch;
  const job=(async()=>{
    let status="setup";
    try { if(api.client&&api.pushConfigured)status=(await api.repairDeviceNotifications(userId)).status; }
    catch { status="error"; }
    if(epoch===notificationEpoch&&state.session?.user.id===userId){
      state.pushStatus=status;lastPushSync=Date.now();paintPushStatus();
    }
  })();
  pushSync=job;
  try{await job;}finally{if(pushSync===job)pushSync=null;}
}
function phoneStatusCard(status, detail="") {
  return '<div class="phone-status-card" data-status="'+status+'"><span class="phone-status-icon">'+view.icon("bell")+'</span><div><span class="section-tag">THIS DEVICE</span><h3>'+html(deviceLabels[status]||deviceLabels.checking)+'</h3><p>'+html(detail)+'</p></div></div>';
}
async function notificationSettings() {
  closeMenu();
  const show=body=>showDialog("notifications","Phone notifications",body);
  if(!canPush()){show("<p>Sign in with a pending or approved YAPAC account first.</p>");return;}
  if(!api.client||!api.pushConfigured){show(phoneStatusCard("setup","Ask your admin to configure the push worker."));return;}
  if(!api.supportsPush()){show(phoneStatusCard("unsupported","Android: open the HTTPS website in Chrome. iPhone/iPad: add YAPAC to your Home Screen, then open it from the app icon.")+view.action("Install app","install","primary"));return;}
  show(phoneStatusCard("checking","Verifying browser permission and server registration."));
  await syncPushDevice(true);
  if(dialogKind!=="notifications"||!dialog.open)return;
  const status=state.pushStatus;
  if(status==="active"){
    show(phoneStatusCard("active","Receive system alerts for reminders, announcements, meetings, events, account and attendance updates — even while the app is closed.")
      +'<div class="button-row">'+view.action("Send test notification","test-push","primary")+view.action("Turn off","disable-push")+'</div><div id="push-test-result" class="push-test-result" role="status">Send a test, then wait up to a minute or two. Leave the app to check background delivery.</div><p class="form-note">Offline alerts are requested for up to 7 days; actual delivery depends on your device, browser and settings.</p>');
    try{const info=await api.localPushStatus();const result=await api.pushTestStatus(info.endpoint);if(dialogKind==="notifications"&&dialog.open&&result)paintTestResult(result);}catch{}
    return;
  }
  const detail={blocked:"Allow notifications for YAPAC in your device/browser settings, then try again.",off:"Enable alerts to receive real phone notifications.",repair:"Your saved registration needs repair. Tap below to reconnect.",offline:"Connect to the internet and try again.",error:"Could not verify the device. Check your connection or ask your admin to check the push configuration."}[status]||"Enable notifications to continue.";
  show(phoneStatusCard(status,detail)+'<div class="button-row">'+view.action(status==="repair"?"Repair notifications":"Enable notifications","enable-push","primary")+view.action("Check again","notifications")+'</div>');
}
function paintTestResult(result) {
  const output=document.getElementById("push-test-result");
  if(!output)return;
  const age=Date.now()-new Date(result.requested_at).getTime();
  const messages={queued:age>180000?"Still queued. Ask the admin to check the push worker and cron schedule.":"Test queued. Wait for the phone alert.",sent:"Push provider accepted the test. Check your notification shade or lock screen. Provider acceptance is not proof of device display.",retry:"Delivery is being retried. Ask your admin to check VAPID keys and worker logs if this persists.",gone:"This subscription expired. Enable notifications again.",failed:"The server/provider rejected the test. Check worker configuration and logs."};
  output.textContent=messages[result.outcome||result.status]||"Test requested.";
}
async function sendPushTest(button){
  button.disabled=true;
  try{
    paintTestResult(await api.requestPushTest());showToast("Test queued. Check your phone shortly.");
    const user=state.session?.user.id,endpoint=(await api.localPushStatus()).endpoint;
    for(let i=0;i<8;i++){
      await new Promise(resolve=>setTimeout(resolve,15000));
      if(dialogKind!=="notifications"||!dialog.open||state.session?.user.id!==user)break;
      const result=await api.pushTestStatus(endpoint);
      if(result)paintTestResult(result);
      if(["sent","gone","failed"].includes(result?.outcome))break;
    }
  }catch(error){showToast(errorMessage(error));}finally{button.disabled=false;}
}
async function changePush(button,enable){
  button.disabled=true;
  try{
    if(enable)await api.enableDeviceNotifications(state.session.user.id,state.pushStatus==="repair");
    else {await pushSync;await api.disableDeviceNotifications();}
    await pushSync;
    await syncPushDevice(true);
    showToast(enable?"Device registered for phone alerts. Send a test to verify.":"Phone alerts turned off on this device.");
    if(dialogKind==="notifications")await notificationSettings();
  }catch(error){showToast(errorMessage(error));}finally{button.disabled=false;}
}

async function editRecord(id, initialKind = "update", button) {
  if (!state.officer) return;
  const section = adminTab();
  const existing = state.officerData[section]?.find((record) => record.id === id);
  if (id && !existing) return;
  const user = state.session.user.id;
  if (button) button.disabled = true;
  try {
    const [people, recipients] = section === "events" ? [[], []] : await Promise.all([
      api.activePeople(), existing?.audience === "selected" ? api.noticeRecipients(existing.id) : [],
    ]);
    if (!state.officer || state.session.user.id !== user || adminTab() !== section) return;
    editContext = { section, existing };
    const name = section === "events" ? "event" : noticeKinds[existing?.kind ?? initialKind];
    showDialog("record", (existing ? "Edit " : "New ") + name, view.recordEditor(section, existing ?? { kind: initialKind }, people, recipients));
    updateNoticeFields(dialogContent.querySelector("form"));
  } finally {
    if (button) button.disabled = false;
  }
}

function updateNoticeFields(form) {
  const kind = form.elements.kind?.value;
  if (!kind) return;
  const meeting = kind === "meeting";
  const minutes = kind === "minutes";
  form.querySelector("#meeting-fields").hidden = !meeting && !minutes;
  form.querySelector("#notice-number-field").hidden = !meeting;
  form.querySelector("#recipient-settings").hidden = !meeting;
  form.querySelector("#recipient-picker").hidden = !meeting || form.elements.audience.value !== "selected";
  form.elements.notice_document.accept = minutes ? ".pdf,.docx" : ".pdf,application/pdf";
  form.querySelector("#attachment-label").textContent = minutes ? "Minutes document" : "Notice of Meeting PDF";
  form.querySelector("#attachment-help").textContent = (minutes ? "PDF or DOCX" : "PDF") + " · up to 8 MB";
  const count = form.querySelectorAll('input[name="recipients"]:checked').length;
  form.querySelector("#recipient-count").textContent = count + " selected";
}

async function commitSignout() {
  if (!api.client || !state.session) return;
  await pushSync;
  if (api.supportsPush()) await api.disableDeviceNotifications().catch(() => {});
  await navigator.clearAppBadge?.().catch?.(()=>{});
  await api.checked(api.client.auth.signOut({ scope: "local" }));
  await authChanged("SIGNED_OUT", null);
  closeMenu();
  location.hash = "";
  renderPage(true);
  setFeedback(signInForm, "");
  showToast("Signed out.");
}

function personById(id) {
  return state.attendanceDirectory?.find((person) => person.user_id === id);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCurrentEvent() {
  const event = currentRecord();
  if (!event) return;
  downloadBlob(new Blob([eventCalendar(event)], { type: "text/calendar;charset=utf-8" }), "YAPAC-event.ics");
}

async function viewCurrentNotice(button) {
  const record = currentRecord();
  if (!api.client || !memberAccess() || record?.kind !== "meeting" || !record.attachment_path?.endsWith(".pdf")) return;
  const epoch = notificationEpoch, savedRoute = location.hash;
  releaseNoticePdf();
  showDialog("notice-preview","Meeting notice",'<p role="status">Loading the protected PDF…</p>');
  button.disabled = true;
  try {
    const file = await api.downloadNoticeDocument(record.attachment_path);
    if (epoch !== notificationEpoch || !memberAccess() || location.hash !== savedRoute || dialogKind !== "notice-preview" || !dialog.open) return;
    noticePdfUrl = URL.createObjectURL(new Blob([file],{type:"application/pdf"}));
    dialogContent.innerHTML = '<div class="pdf-preview-heading"><strong>' + html(record.title) + '</strong><a class="button button-outline" target="_blank" rel="noopener" href="' + html(noticePdfUrl) + '">Open PDF viewer ↗</a></div>' +
      '<iframe class="notice-pdf-frame" title="Meeting notice PDF" src="' + html(noticePdfUrl) + '"></iframe><p class="form-note">If the preview is blank on your device, use Open PDF viewer.</p>';
  } catch(error) {
    if (dialogKind === "notice-preview" && dialog.open) dialogContent.innerHTML = '<p class="form-feedback">' + html(errorMessage(error)) + '</p>';
  } finally { button.disabled = false; }
}
async function downloadCurrentNotice(button) {
  const record = currentRecord();
  const path = record?.attachment_path;
  if (!api.client || !memberAccess() || !path) return;
  button.disabled = true;
  try {
    const file = await api.downloadNoticeDocument(path);
    const name = record.kind === "minutes" ? "YAPAC-meeting-minutes" : "YAPAC-meeting-notice";
    if (memberAccess()) downloadBlob(file, name + (path.endsWith(".docx") ? ".docx" : ".pdf"));
  } finally {
    button.disabled = false;
  }
}

async function printCurrentNotice() {
  const notice = currentRecord();
  if (!notice || notice.kind !== "meeting") return;
  const area = document.getElementById("print-area");
  area.innerHTML = view.printableNotice(notice);
  await area.querySelector("img").decode().catch(() => {});
  window.print();
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(location.href);
    showToast("Link copied.");
  } catch {
    showDialog("share", "Share this update", '<label class="field">Link<input readonly value="' + html(location.href) + '"></label>');
    dialogContent.querySelector("input").select();
  }
}

function openActivityStatus(button) {
  const { kind, id } = button.dataset;
  if (!state.officer || !["meeting", "event"].includes(kind)) return;
  const section = kind === "meeting" ? "announcements" : "events";
  const record = isActivityAttendance() ? state.attendanceActivities.find((item) => item.kind === kind && item.id === id)
    : state.officerData[section]?.find((item) => item.id === id);
  if (!record) return;
  discardRosterChanges(() => {
    if (isActivityAttendance()) renderOfficerResults("attendance");
    activityStatusContext = { ...record, kind, starts_at: record.starts_at ?? record.meeting_at };
    showDialog("activity-status", "Change activity status", view.activityStatusForm(activityStatusContext));
  });
}

function selectedActivity(value) {
  const [kind, id] = String(value ?? "").split("/");
  if (!["meeting", "event"].includes(kind) || !uuidPattern.test(id ?? "")) {
    throw new Error("Choose a published meeting or event.");
  }
  return { kind, id };
}

function submitAttendance(activity, rows, mode = "post") {
  const input = JSON.stringify([activity.kind, activity.id, mode, rows]);
  if (attendanceRequest?.input !== input) attendanceRequest = { input, id: crypto.randomUUID() };
  return api.uploadAttendance(attendanceRequest.id, activity, rows, mode);
}

const actions = {
  menu: () => {
    const open = menu.classList.toggle("open");
    menuButton.setAttribute("aria-expanded", String(open));
    menuButton.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  },
  "close-dialog": requestDialogClose,
  install: installApp,
  notifications: notificationSettings,
  "notification-center": openNotificationCenter,
  "refresh-notifications": () => refreshNotifications(),
  "read-all-notifications": () => markNotificationRead(),
  "refresh-organization": refreshOrganization,
  "test-push":sendPushTest,
  "new-reminder":()=>{if(state.officer){closeMenu();showDialog("reminder","New reminder",view.reminderForm());}},
  "enable-push": (button) => changePush(button, true),
  "disable-push": (button) => changePush(button, false),
  "show-signin": () => {
    if (dirtyForm && signupPanel.contains(dirtyForm)) {
      confirmAction("Leave sign-up?", "Your unsaved sign-up details will be cleared.", "Leave sign-up", () => {
        clearDirty();
        signupPanel.replaceChildren();
        signingUp = false;
        renderPage(true);
      });
    } else {
      signingUp = false;
      renderPage(true);
    }
  },
  "show-signup": () => { signingUp = true; renderPage(true); },
  "accept-install": () => { closeDialog(); return installApp(); },
  "cancel-confirm": () => confirmDialog.close(),
  "accept-confirm": async (button) => {
    const action = pendingConfirmation;
    if (!action) return;
    button.disabled = true;
    try {
      await action();
      confirmDialog.close();
    } catch (error) {
      document.getElementById("confirm-message").textContent = errorMessage(error);
    } finally {
      button.disabled = false;
    }
  },
  "reset-password": () => openAuth("reset"),
  "admin-reset-password": (button) => {
    if (!state.officer) return;
    const account = state.officerData.applications?.find((entry) => entry.user_id === button.dataset.id);
    if (!account) return;
    confirmAction("Issue a temporary password?", "Verify " + account.full_name + "'s identity first. This replaces their current password. Share the new password privately.", "Reset password", async () => {
      const result = await api.adminResetPassword(account.user_id);
      if(state.officer)showDialog("password-result", "Password reset successful", view.credentialsResult([result]));
    });
  },
  "toggle-password": (button) => {
    const field = button.parentElement.querySelector("input");
    if (!field) return;
    const show = field.type === "password";
    field.type = show ? "text" : "password";
    button.textContent = show ? "Hide" : "Show";
    button.setAttribute("aria-pressed", String(show));
  },
  "update-password": () => openAuth("password"),
  "refresh-content": () => refreshContent(true),
  "refresh-account": () => refreshAccount(),
  "refresh-attendance": refreshAttendance,
  "refresh-officer": () => discardRosterChanges(() => refreshOfficer(adminTab())),
  "change-activity-status": openActivityStatus,
  "new-record": (button) => editRecord(undefined, "update", button),
  "new-meeting": (button) => editRecord(undefined, "meeting", button),
  "new-minutes": (button) => editRecord(undefined, "minutes", button),
  "edit-record": (button) => editRecord(button.dataset.id, "update", button),
  "refresh-member-attendance": () => refreshMemberAttendance(personRoute()),
  "post-member-attendance": async (button) => {
    const person = state.officer && personById(button.dataset.id);
    if (!person) return;
    const activities = await api.attendanceActivities(person.user_id);
    if (!state.officer || personRoute() !== person.user_id) return;
    attendanceRequest = null;
    showDialog("post-member-attendance", "Record attendance", view.attendanceEntryForm(person, activities));
    const form = dialogContent.querySelector("form");
    if (form) form.dataset.personId = person.user_id;
  },
  "upload-accounts": () => {
    if (!state.officer) return;
    csvRows = [];
    showDialog("upload-accounts", "Upload accounts", view.uploadForm());
  },
  "upload-attendance": () => discardRosterChanges(async () => {
    if (!state.officer) return;
    const activities = await api.attendanceActivities();
    if (!state.officer) return;
    csvRows = [];
    attendanceRequest = null;
    if (isActivityAttendance()) renderOfficerResults("attendance");
    showDialog("upload-attendance", "Upload attendance", view.attendanceUploadForm(activities));
  }),
  "download-event": downloadCurrentEvent,
  "download-document": downloadCurrentNotice,
  "view-notice-document": viewCurrentNotice,
  "print-notice": printCurrentNotice,
  "copy-link": copyLink,
  signout: () => confirmAction("Sign out of YAPAC?",
    dirtyForm ? "Your unsaved changes will be lost. You will return to sign-in." : "You will return to the sign-in screen.",
    "Sign out", commitSignout),
};

function profileFrom(values) {
  const full_name = values.get("full_name").trim();
  const member_code = values.get("member_code").trim();
  const committee = values.get("committee").trim();
  if (!full_name || !member_code) throw new Error("Enter your full name and student ID or member code.");
  return { full_name, member_code, committee };
}

async function submitRecord(values) {
  if (!editContext || !state.officer) return;
  if (!api.client) throw new Error(setupMessage);
  const { section, existing } = editContext;
  const title = values.get("title").trim();
  const is_published = values.has("published");
  if (!title) throw new Error("Enter a title.");
  const base = { title, is_published };
  let payload;
  let uploadedPath;
  let recipients = [];
  if (section === "events") {
    const starts_at = asTimestamp(values.get("starts_at"));
    const ends_at = asTimestamp(values.get("ends_at"));
    const description = values.get("description").trim();
    const venue = values.get("venue").trim();
    if (!starts_at || !description || !venue) throw new Error("Enter the start time, venue, and description.");
    if (ends_at && ends_at <= starts_at) throw new Error("The end time must be after the start time.");
    payload = { ...base, category: values.get("category"), starts_at, ends_at, description, venue };
  } else {
    const kind = values.get("kind");
    const meeting = kind === "meeting";
    const minutes = kind === "minutes";
    const hasDocument = meeting || minutes;
    const audience = meeting ? values.get("audience") : "all";
    recipients = audience === "selected" ? values.getAll("recipients") : [];
    if (audience === "selected" && !recipients.length) throw new Error("Select at least one invited person.");
    const venue = hasDocument ? values.get("venue").trim() || null : null;
    const meeting_at = hasDocument ? asTimestamp(values.get("meeting_at")) : null;
    const file = hasDocument ? values.get("notice_document") : null;
    const oldAttachment = existing?.attachment_path;
    const attachment = hasDocument && (minutes || oldAttachment?.endsWith(".pdf")) ? oldAttachment : null;
    const body = values.get("body").trim() || (file?.size || attachment ? "The document is attached." : "");
    if (!body) throw new Error("Enter the announcement text or attach the document.");
    if (is_published && meeting && (!venue || !meeting_at)) throw new Error("Add the meeting date, time, and venue before publishing.");
    if (file?.size) uploadedPath = await api.uploadNoticeDocument(file, kind);
    payload = { ...base, kind, body, venue, meeting_at, audience,
      notice_no: meeting ? values.get("notice_no").trim() || null : null,
      attachment_path: uploadedPath ?? attachment ?? null,
    };
  }
  let record;
  try {
    record = await api.saveOfficerRecord(section, payload, existing, recipients);
  } catch (error) {
    if (uploadedPath) await api.removeNoticeDocument(uploadedPath).catch(() => {});
    throw error;
  }
  if (existing?.attachment_path && existing.attachment_path !== record.attachment_path) {
    void api.removeNoticeDocument(existing.attachment_path).catch(() => {});
  }
  if (state.officer) {
    state.officerData[section] = [record, ...(state.officerData[section] ?? []).filter((item) => item.id !== record.id)]
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    renderOfficerResults(section);
  }
  if (dialogKind === "record") closeDialog();
  showToast(record.is_published ? "Published." : "Draft saved.");
  void refreshContent(true);
}

const forms = {
  reminder:async(values)=>{
    if(!state.officer)throw new Error("Admin access required.");
    const title=String(values.get("headline")||"").trim(),message=String(values.get("message")||"").trim();
    if(!title||!message)throw new Error("Enter a title and message.");
    const key=JSON.stringify([title,message]);
    if(reminderRequest?.key!==key)reminderRequest={key,id:crypto.randomUUID()};
    const requestId=reminderRequest.id;
    confirmAction("Send to everyone?","This will publish the reminder and queue alerts for all eligible registered devices. An alert already sent cannot be recalled.","Send reminder",async()=>{
      const result=await api.sendReminder(requestId,title,message);
      reminderRequest=null;closeDialog();
      showToast("Reminder published · "+result.members+" members/admins · "+result.devices+" registered devices queued.");
      void refreshContent(true);void refreshOfficer(adminTab());void refreshNotifications();
    });
  },
  signin: async (values) => {
    const email = values.get("email").trim();
    const password = values.get("password");
    if (!api.client) throw new Error("Connect your Supabase project to sign in.");
    const result = await api.checked(api.client.auth.signInWithPassword({ email, password }));
    await authChanged("SIGNED_IN", result.session);
  },
  signup: async (values) => {
    const password = values.get("password");
    if (password !== values.get("confirm")) throw new Error("The passwords do not match.");
    if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
      throw new Error("Use a password between 12 characters and 72 UTF-8 bytes.");
    }
    await api.requireNoEmailConfirmation();
    const data = await api.checked(api.client.auth.signUp({
      email: values.get("email").trim(), password,
      options: { data: { ...profileFrom(values), yapac_signup: true } },
    }));
    signingUp = false;
    signupPanel.replaceChildren();
    renderPage(true);
    if (data.session) {
      await authChanged("SIGNED_IN", data.session);
      location.hash = "#account";
    } else {
      showDialog("setup-required", "Registration setup required", "<p>The account server has not disabled email confirmation yet. Contact your administrator to complete account setup without email verification.</p>");
    }
  },
  password: async (values) => {
    await api.checked(api.client.auth.updateUser({ password: values.get("password") }));
    closeDialog();
    showToast("Password saved.");
  },
  application: async (values) => {
    const user = state.session?.user.id;
    const result = await api.sendAccountRequest({ ...profileFrom(values), message: values.get("message").trim() });
    if (state.session?.user.id !== user) return;
    state.application = result;
    renderPage();
    showToast("Account request submitted.");
  },
  record: submitRecord,
  review: async (values, form) => {
    if (!state.officer) return;
    if (!api.client) throw new Error(setupMessage);
    const application = state.officerData[form.dataset.section]?.find((item) => item.user_id === form.dataset.id);
    const status = values.get("status");
    const role = values.get("member_role");
    const position = role === "org_officer" ? values.get("member_position") : null;
    if (!application || !Object.hasOwn(accountStatuses, status) || !Object.hasOwn(memberRoles, role)) return;
    if (status === "pending" && form.dataset.section === "approvals") throw new Error("Choose Approve or Decline.");
    if (role === "org_officer" && !position) throw new Error("Choose the officer position.");
    if (status === application.status && role === application.member_role && position === application.member_position) return;
    const updated = await api.reviewApplication(application, status, role, position);
    state.attendanceDirectory = null;
    delete state.officerData.attendance;
    if (!state.officer) return;
    if (state.officerData.applications) {
      state.officerData.applications = state.officerData.applications.map((item) => item.user_id === updated.user_id ? updated : item);
    }
    if (state.officerData.approvals) {
      state.officerData.approvals = state.officerData.approvals.filter((item) => item.user_id !== updated.user_id);
      if (updated.status === "pending") state.officerData.approvals.unshift(updated);
    }
    renderOfficerResults(adminTab());
    showToast("Account status saved.");
  },
  accountRole: async (values, form) => {
    if (!state.officer || !api.client) throw new Error("Admin access is required.");
    const account = state.officerData.roles?.find((item) => item.user_id === form.dataset.id);
    const nextRole = values.get("account_role");
    if (!account || !["admin", "user"].includes(nextRole)) return;
    if (account.account_role === nextRole) return;
    await api.setAccountRole(account.user_id, nextRole);
    if (!state.officer) return;
    state.officerData.roles = await api.accountDirectory();
    state.attendanceDirectory = null;
    delete state.officerData.attendance;
    renderOfficerResults("roles");
    showToast("Account role updated.");
  },
  "upload-accounts": async () => {
    if (!state.officer || !csvRows.length) return;
    if (!api.client) throw new Error(setupMessage);
    const results = await api.createAccounts(csvRows);
    if (dialogKind === "upload-accounts" && state.officer) {
      showDialog("upload-result", "Account creation results", view.credentialsResult(results));
    }
    csvRows = [];
    await Promise.all([refreshOfficer("applications"), refreshOfficer("approvals")]);
  },
  "upload-attendance": async (values) => {
    if (!state.officer || !csvRows.length) return;
    const activity = selectedActivity(values.get("activity"));
    const result = await submitAttendance(activity, csvRows);
    if (dialogKind === "upload-attendance") closeDialog();
    csvRows = [];
    state.attendanceProfiles.clear();
    await refreshOfficer("attendance");
    showToast(result.record_count + " attendance record(s) posted. Phone alerts queued for enabled devices.");
  },
  "post-member-attendance": async (values, form) => {
    const person = state.officer && personById(form.dataset.personId);
    if (!person) throw new Error("This member portal is unavailable.");
    const activity = selectedActivity(values.get("activity"));
    const rows = [{ email: person.email, status: values.get("attendance_status"), remarks: values.get("remarks").trim() }];
    await submitAttendance(activity, rows);
    closeDialog();
    await refreshMemberAttendance(person.user_id);
    void refreshOfficer("attendance");
    if (person.user_id === state.session?.user.id) void refreshAttendance();
    showToast("Attendance saved. Phone alert queued for enabled devices.");
  },
  "activity-status": async (values) => {
    const activity = activityStatusContext;
    if (!state.officer || !activity) return;
    const nextStatus = values.get("activity_status");
    const changed = await api.changeActivityStatus(activity, nextStatus);
    const section = activity.kind === "meeting" ? "announcements" : "events";
    if (state.officerData[section]) {
      state.officerData[section] = state.officerData[section].map((record) => record.id === changed.id ? changed : record);
    }
    closeDialog();
    renderOfficerResults(section);
    if (isActivityAttendance()) await refreshOfficer("attendance");
    else delete state.officerData.attendance;
    void refreshContent(true);
    showToast("Status set to " + activityStatuses[nextStatus] + ".");
  },
  "activity-attendance": async (_values, form, submitter) => {
    const { activity, roster } = attendanceView();
    if (!state.officer || !activity || !roster?.people || activityKey(activity) !== form.dataset.activity) return;
    const mode = submitter?.value === "finalize" ? "finalize" : "draft";
    const initial = new Map(roster.people.map((person) => [person.email, person]));
    let rows = Array.from(form.querySelectorAll("[data-attendance-person]"), (row) => ({
      email: row.dataset.attendancePerson, status: row.querySelector('[name="roster_status"]').value,
      remarks: row.querySelector('[name="roster_remarks"]').value.trim(),
    }));
    if (mode === "draft") {
      rows = rows.filter((row) => {
        const saved = initial.get(row.email);
        return row.status !== saved.status || row.remarks !== saved.remarks;
      });
      if (!rows.length) {
        setFeedback(form, "No changes to save.", true);
        return;
      }
    } else if (rows.some((row) => row.status === "unmarked")) {
      throw new Error("Mark every person before finalizing attendance.");
    }
    await submitAttendance(activity, rows, mode);
    clearDirty(form);
    if (mode === "finalize") {
      state.attendanceProfiles.clear();
      if (!route.activityKey && isActivityAttendance()) {
        history.replaceState(null, "", "#officer/attendance/" + activityKey(activity));
        route = readRoute();
      }
      await refreshOfficer("attendance");
      void refreshContent(true);
      showToast("Attendance finalized. This activity is now Completed.");
    } else {
      await refreshActivityRoster(true);
      showToast("Attendance draft saved.");
    }
  },
};

document.addEventListener("click", async (event) => {
  const link = event.target.closest("a[href^='#']");
  if (link && dirtyForm?.dataset.form === "activity-attendance" && link.hash !== location.hash) {
    event.preventDefault();
    discardRosterChanges(() => { location.hash = link.hash; });
    return;
  }
  if (link?.dataset.notificationId) void markNotificationRead(Number(link.dataset.notificationId));
  if (link && link.hash === location.hash && link.dataset.nav) void refreshNotifications(true);
  if (link && dialog.open) closeDialog();
  if (link) closeMenu();
  const filter = event.target.closest("[data-filter]");
  if (filter) {
    const selected = filter.dataset.filter;
    location.hash = "#" + route.name + (selected === "all" ? "" : "/" + selected);
    return;
  }
  const button = event.target.closest("[data-action]");
  const run = actions[button?.dataset.action];
  if (!run) return;
  try { await run(button); } catch (error) {
    button.disabled = false;
    showToast(errorMessage(error));
  }
});

document.addEventListener("input", (event) => {
  const field = event.target;
  markDirty(field);
  if (field.name === "recipient_search") {
    const query = field.value.trim().toLowerCase();
    for (const option of field.form.querySelectorAll("[data-recipient-option]")) {
      option.hidden = !option.textContent.toLowerCase().includes(query);
    }
    return;
  }
  if (field.id === "attendance-search") {
    state.attendanceSearch = field.value;
    renderOfficerResults("attendance");
    return;
  }
  if (field.id === "account-search") {
    state.accountSearch = field.value;
    renderOfficerResults(adminTab() === "roles" ? "roles" : "applications");
    return;
  }
  if (field.id !== "catalog-search") return;
  state.search[route.name] = field.value;
  document.getElementById("catalog-results").innerHTML =
    view.catalogResults(route.name, filterFor(), state.content, field.value);
});

document.addEventListener("change", async (event) => {
  const field = event.target;
  if (field.id === "attendance-activity") {
    selectAttendanceActivity(field);
    return;
  }
  markDirty(field);
  if (field.matches("[data-role-select]")) {
    const position = field.form.querySelector("[data-position-field]");
    const select = position.querySelector("select");
    position.hidden = field.value !== "org_officer";
    select.disabled = position.hidden;
    select.required = !position.hidden;
  }
  if (field.form?.dataset.form === "record" && ["kind", "audience", "recipients"].includes(field.name)) {
    updateNoticeFields(field.form);
  }
  if (!["accounts_csv", "attendance_csv"].includes(field.name)) return;
  const attendance = field.name === "attendance_csv";
  const form = field.form;
  if (form.dataset.busy === "true") return;
  const button = form.querySelector("[type=submit]");
  const preview = document.getElementById("upload-preview");
  const file = field.files[0];
  button.disabled = true;
  csvRows = [];
  preview.textContent = "";
  setFeedback(form, "");
  if (!file) return;
  try {
    const maxSize = attendance ? 150000 : 30000;
    if (file.size > maxSize) throw new Error("Upload a CSV smaller than " + maxSize / 1000 + " KB.");
    const parse = attendance ? parseAttendanceCsv : parseAccountsCsv;
    const parsed = parse(await file.text());
    if (!form.isConnected || field.files[0] !== file) return;
    csvRows = parsed;
    preview.innerHTML = '<p class="meta">' + csvRows.length + ' row(s) ready</p><ul class="upload-preview">' + csvRows.slice(0, 12)
      .map((row) => "<li>" + html(attendance ? attendanceStatuses[row.status] : row.full_name) + " · " + html(row.email) + "</li>").join("") + "</ul>";
    button.disabled = false;
  } catch (error) {
    if (form.isConnected) setFeedback(form, errorMessage(error));
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  const handler = forms[form.dataset.form];
  if (!handler) return;
  event.preventDefault();
  if (form.dataset.busy === "true") return;
  const values = new FormData(form);
  const controls = [...form.querySelectorAll('[type="submit"]:not(:disabled)')];
  form.dataset.busy = "true";
  for (const control of controls) control.disabled = true;
  setFeedback(form, "");
  try {
    await handler(values, form, event.submitter);
    clearDirty(form);
  } catch (error) {
    if (form.querySelector(".form-feedback")) setFeedback(form, errorMessage(error));
    else showToast(errorMessage(error));
  } finally {
    delete form.dataset.busy;
    if (form.isConnected) {
      const disable = ["upload-accounts", "upload-attendance"].includes(form.dataset.form) && !csvRows.length;
      for (const control of controls) control.disabled = disable;
    }
  }
});

dialog.addEventListener("cancel", (event) => {
  if (dirtyForm && dialogContent.contains(dirtyForm)) {
    event.preventDefault();
    requestDialogClose();
  }
});
confirmDialog.addEventListener("close", () => {
  pendingConfirmation = null;
  offerInstall();
});
dialog.addEventListener("close", () => {
  if (dialog.open) return;
  dialogContent.replaceChildren();
  releaseNoticePdf();
  dialog.classList.remove("document-preview");
  dialogKind = "";
  editContext = null;
  activityStatusContext = null;
  csvRows = [];
  offerInstall();
});

window.addEventListener("hashchange", routeChanged);
window.addEventListener("offline",()=>{if(canPush()){state.pushStatus="offline";paintPushStatus();}});
window.addEventListener("online", () => {
  void syncPushDevice(true);
  void refreshNotifications(true);
  void refreshContent(true);
  if (state.session) void refreshAccount({ quiet: true });
  if (route.name === "attendance") void refreshAttendance();
});
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  pendingInstall = event;
});
window.addEventListener("appinstalled", () => {
  pendingInstall = null;
  showToast("YAPAC installed.");
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  void syncPushDevice();
  void refreshNotifications(route.name !== "officer");
  if (state.session && !state.accessLoading) void refreshAccount({ quiet: true });
  if (api.client && memberAccess() && Date.now() - lastContentLoad > 45000) void refreshContent();
  if (route.name === "attendance") void refreshAttendance();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeMenu();
});

renderPage();
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data?.type !== "yapac-open-notification") return;
    void refreshNotifications(true);
    if (route.name === "account" || !memberAccess()) void refreshAccount({ quiet: true });
    else if (route.name === "attendance") void refreshAttendance();
    else void refreshContent(true);
  });
  void navigator.serviceWorker.register("./sw.js", {updateViaCache:"none"}).catch(() => {
    // The website can still be used in a browser if its app features are unavailable.
  });
}
if (api.client) {
  setInterval(() => {
    if (memberAccess() && document.visibilityState === "visible") void refreshNotifications(route.name !== "officer");
    if(canPush()&&document.visibilityState==="visible")void syncPushDevice();
  }, 12000);
  setInterval(() => {
    if (state.session && state.application?.status === "pending" && !state.accessLoading && document.visibilityState === "visible") void refreshAccount({ quiet: true });
  }, 20000);
  api.client.auth.onAuthStateChange((event, session) => {
    setTimeout(() => { void authChanged(event, session); }, 0);
  });
  if (api.emailReturn.error) showToast(api.emailReturn.error);
}

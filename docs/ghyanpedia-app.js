/**
 * GHYANPedia — Learning Portal Application
 * Uses Firebase Auth (Email/Password + Email Verification + Google Sign-In)
 * and Cloud Firestore for protected courses, videos, materials, and student progress.
 */

import {
  FIREBASE_CONFIG,
  GHYANPEDIA_SETTINGS,
  SAMPLE_COURSES,
  SAMPLE_MATERIALS,
  isFirebaseConfigured
} from "./ghyanpedia-config.js";

const FIREBASE_VERSION = "10.14.1";
const PREVIEW_STORAGE_KEY = "ghyanpedia_preview_state_v1";

/* =========================================================
   State
   ========================================================= */
const state = {
  configured: isFirebaseConfigured(),
  mode: "loading", // loading | auth | verify | portal | preview
  fb: null, // Firebase SDK references when configured
  user: null,
  profile: null,
  isAdmin: false,
  courses: [],
  materials: [],
  completedIds: new Set(),
  bookmarkedIds: new Set(),
  filters: {
    search: "",
    courseId: "all",
    type: "all",
    onlyBookmarked: false
  },
  activeAuthTab: "login", // login | signup | reset
  resendCooldown: 0,
  resendTimer: null,
  activeMaterialId: null,
  editingCourseId: null,
  editingMaterialId: null,
  adminTab: "materials" // materials | courses
};

/* =========================================================
   DOM Helpers
   ========================================================= */
const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeUrl(url) {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
  } catch {
    return "";
  }
  return "";
}

function showView(viewId) {
  ["gpLoadingView", "gpAuthView", "gpVerifyView", "gpPortalView"].forEach((id) => {
    const el = $(id);
    if (el) el.classList.toggle("gp-hidden", id !== viewId);
  });
}

function setFeedback(elId, message, kind = "info") {
  const el = $(elId);
  if (!el) return;
  if (!message) {
    el.className = "gp-feedback gp-hidden";
    el.textContent = "";
    return;
  }
  el.className = `gp-feedback ${kind}`;
  el.textContent = message;
}

function setBanner(elId, html, kind = "info") {
  const el = $(elId);
  if (!el) return;
  if (!html) {
    el.className = "gp-banner gp-hidden";
    el.innerHTML = "";
    return;
  }
  el.className = `gp-banner gp-banner-${kind}`;
  el.innerHTML = html;
}

function friendlyAuthError(err) {
  const code = err?.code || "";
  const map = {
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/user-disabled": "This account has been disabled. Please contact the lab.",
    "auth/user-not-found": "No account found with that email address.",
    "auth/wrong-password": "Incorrect password. Please try again or reset it.",
    "auth/invalid-credential": "Invalid email or password. Please try again.",
    "auth/email-already-in-use": "An account with this email already exists. Try signing in instead.",
    "auth/weak-password": "Password must be at least 6 characters long.",
    "auth/popup-closed-by-user": "Google sign-in was cancelled.",
    "auth/popup-blocked": "Pop-up was blocked by your browser. Please allow pop-ups and try again.",
    "auth/too-many-requests": "Too many attempts. Please wait a few minutes before trying again.",
    "auth/network-request-failed": "Network error. Please check your internet connection.",
    "auth/operation-not-allowed": "This sign-in method is not enabled yet in Firebase Authentication.",
    "auth/unauthorized-domain":
      "This domain is not authorized in Firebase Console (Authentication → Settings → Authorized domains)."
  };
  return map[code] || err?.message || "Something went wrong. Please try again.";
}

/* =========================================================
   Media / URL Detection
   ========================================================= */
function extractYouTubeId(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = u.pathname.slice(1).split("/")[0];
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
      const v = u.searchParams.get("v");
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split("/").filter(Boolean);
      if ((parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live") && parts[1]) {
        return /^[A-Za-z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function extractVimeoId(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    if (host === "vimeo.com" || host === "player.vimeo.com") {
      const match = u.pathname.match(/\/(?:video\/)?(\d+)/);
      return match ? match[1] : null;
    }
  } catch {
    return null;
  }
  return null;
}

function extractGoogleDriveId(url) {
  try {
    const u = new URL(url);
    if (!u.hostname.endsWith("drive.google.com")) return null;
    const match = u.pathname.match(/\/file\/d\/([A-Za-z0-9_-]+)/);
    if (match) return match[1];
    const idParam = u.searchParams.get("id");
    if (idParam && /^[A-Za-z0-9_-]+$/.test(idParam)) return idParam;
  } catch {
    return null;
  }
  return null;
}

function resolveMedia(rawUrl) {
  const url = sanitizeUrl(rawUrl);
  if (!url) return { kind: "none", url: "", embedUrl: "", thumbUrl: "" };

  const ytId = extractYouTubeId(url);
  if (ytId) {
    return {
      kind: "youtube",
      url,
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?rel=0&modestbranding=1`,
      thumbUrl: `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`
    };
  }

  const vimeoId = extractVimeoId(url);
  if (vimeoId) {
    return {
      kind: "vimeo",
      url,
      embedUrl: `https://player.vimeo.com/video/${vimeoId}`,
      thumbUrl: ""
    };
  }

  const driveId = extractGoogleDriveId(url);
  if (driveId) {
    return {
      kind: "gdrive",
      url,
      embedUrl: `https://drive.google.com/file/d/${driveId}/preview`,
      thumbUrl: ""
    };
  }

  if (/\.(mp4|webm|ogg)(\?.*)?$/i.test(url)) {
    return { kind: "video-file", url, embedUrl: url, thumbUrl: "" };
  }

  if (/\.pdf(\?.*)?$/i.test(url)) {
    return { kind: "pdf", url, embedUrl: url, thumbUrl: "" };
  }

  return { kind: "external", url, embedUrl: "", thumbUrl: "" };
}

const TYPE_META = {
  video: {
    label: "Video Lecture",
    action: "Watch Video",
    icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="6 4 20 12 6 20 6 4"/></svg>`
  },
  notes: {
    label: "Lecture Notes",
    action: "Open Notes",
    icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`
  },
  slides: {
    label: "Slides",
    action: "View Slides",
    icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`
  },
  "problem-set": {
    label: "Problem Set",
    action: "Open Sheet",
    icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`
  },
  reading: {
    label: "Reading",
    action: "Read Primer",
    icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`
  }
};

function getTypeMeta(type) {
  return TYPE_META[type] || TYPE_META.notes;
}

/* =========================================================
   Firebase Dynamic Loader
   ========================================================= */
async function loadFirebase() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`)
  ]);

  const app = appMod.initializeApp(FIREBASE_CONFIG);
  const auth = authMod.getAuth(app);
  const db = fsMod.getFirestore(app);

  return { app, auth, db, authMod, fsMod };
}

/* =========================================================
   Preview Mode Persistence
   ========================================================= */
function loadPreviewState() {
  try {
    const raw = localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.completedIds)) state.completedIds = new Set(parsed.completedIds);
    if (Array.isArray(parsed.bookmarkedIds)) state.bookmarkedIds = new Set(parsed.bookmarkedIds);
  } catch {
    // Ignore storage errors
  }
}

function savePreviewState() {
  try {
    localStorage.setItem(
      PREVIEW_STORAGE_KEY,
      JSON.stringify({
        completedIds: [...state.completedIds],
        bookmarkedIds: [...state.bookmarkedIds]
      })
    );
  } catch {
    // Ignore storage errors
  }
}

/* =========================================================
   Firestore Data Operations
   ========================================================= */
async function loadUserProfileAndAdmin(user) {
  const { db, fsMod } = state.fb;
  const userRef = fsMod.doc(db, "users", user.uid);
  const snap = await fsMod.getDoc(userRef);

  if (snap.exists()) {
    const data = snap.data();
    state.profile = data;
    state.completedIds = new Set(Array.isArray(data.completedIds) ? data.completedIds : []);
    state.bookmarkedIds = new Set(Array.isArray(data.bookmarkedIds) ? data.bookmarkedIds : []);
  } else {
    state.profile = {
      displayName: user.displayName || user.email?.split("@")[0] || "Student",
      email: user.email || "",
      institution: "",
      completedIds: [],
      bookmarkedIds: []
    };
    state.completedIds = new Set();
    state.bookmarkedIds = new Set();
    try {
      await fsMod.setDoc(
        userRef,
        {
          ...state.profile,
          createdAt: fsMod.serverTimestamp(),
          updatedAt: fsMod.serverTimestamp()
        },
        { merge: true }
      );
    } catch (e) {
      console.warn("Could not initialize user profile:", e);
    }
  }

  // Admin check: client checks `admins/{uid}` doc or configured adminEmails list.
  // Actual write permissions are strictly enforced by Firestore Security Rules.
  let adminDocExists = false;
  try {
    const adminSnap = await fsMod.getDoc(fsMod.doc(db, "admins", user.uid));
    adminDocExists = adminSnap.exists();
  } catch {
    adminDocExists = false;
  }

  const emailLower = (user.email || "").toLowerCase();
  const configuredAdmins = (GHYANPEDIA_SETTINGS.adminEmails || []).map((e) => e.toLowerCase());
  state.isAdmin = adminDocExists || (Boolean(emailLower) && configuredAdmins.includes(emailLower));
}

async function fetchLibraryData() {
  const { db, fsMod } = state.fb;
  const [coursesSnap, materialsSnap] = await Promise.all([
    fsMod.getDocs(fsMod.collection(db, "courses")),
    fsMod.getDocs(fsMod.collection(db, "materials"))
  ]);

  state.courses = coursesSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (a.title || "").localeCompare(b.title || ""));

  state.materials = materialsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((m) => state.isAdmin || m.published !== false)
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (a.title || "").localeCompare(b.title || ""));
}

async function persistProgress() {
  if (state.mode === "preview") {
    savePreviewState();
    return;
  }
  if (!state.fb || !state.user) return;
  const { db, fsMod } = state.fb;
  try {
    await fsMod.setDoc(
      fsMod.doc(db, "users", state.user.uid),
      {
        completedIds: [...state.completedIds],
        bookmarkedIds: [...state.bookmarkedIds],
        updatedAt: fsMod.serverTimestamp()
      },
      { merge: true }
    );
  } catch (err) {
    console.warn("Could not save progress:", err);
  }
}

/* =========================================================
   Auth UI Controls
   ========================================================= */
function switchAuthTab(tab) {
  state.activeAuthTab = tab;
  setFeedback("gpAuthFeedback", "");

  const loginBtn = $("gpTabLogin");
  const signupBtn = $("gpTabSignup");
  const loginForm = $("gpLoginForm");
  const signupForm = $("gpSignupForm");
  const resetForm = $("gpResetForm");
  const tabsRow = $("gpAuthTabs");
  const googleWrap = $("gpGoogleWrap");
  const titleEl = $("gpAuthCardTitle");
  const subEl = $("gpAuthCardSubtitle");

  if (loginBtn) loginBtn.classList.toggle("active", tab === "login");
  if (signupBtn) signupBtn.classList.toggle("active", tab === "signup");
  if (loginForm) loginForm.classList.toggle("gp-hidden", tab !== "login");
  if (signupForm) signupForm.classList.toggle("gp-hidden", tab !== "signup");
  if (resetForm) resetForm.classList.toggle("gp-hidden", tab !== "reset");
  if (tabsRow) tabsRow.classList.toggle("gp-hidden", tab === "reset");
  if (googleWrap) googleWrap.classList.toggle("gp-hidden", tab === "reset");

  if (titleEl && subEl) {
    if (tab === "login") {
      titleEl.textContent = "Student Sign In";
      subEl.textContent = "Access lectures, slides, notes, and problem sets.";
    } else if (tab === "signup") {
      titleEl.textContent = "Create Student Account";
      subEl.textContent = "Free registration for external students and learners.";
    } else {
      titleEl.textContent = "Reset Password";
      subEl.textContent = "We'll send a password reset link to your email.";
    }
  }
}

function showSetupNoticeIfNeeded() {
  const noticeEl = $("gpSetupNotice");
  const previewBox = $("gpPreviewBox");
  const isUnconfigured = !state.configured;

  if (noticeEl) {
    if (isUnconfigured) {
      noticeEl.className = "gp-banner gp-banner-warning";
      noticeEl.innerHTML = `
        <div>
          <strong>Setup Pending:</strong> Firebase authentication credentials have not been added yet.
          To enable real student accounts and email verification, follow <code>GHYANPEDIA_SETUP.md</code>
          and update <code>ghyanpedia-config.js</code>.
        </div>
      `;
    } else {
      noticeEl.className = "gp-banner gp-hidden";
      noticeEl.innerHTML = "";
    }
  }

  if (previewBox) {
    previewBox.classList.toggle(
      "gp-hidden",
      !(isUnconfigured && GHYANPEDIA_SETTINGS.allowPreviewBeforeSetup)
    );
  }
}

function startResendCooldown(seconds = 60) {
  const btn = $("gpResendVerifyBtn");
  if (!btn) return;
  if (state.resendTimer) clearInterval(state.resendTimer);
  state.resendCooldown = seconds;

  const update = () => {
    if (state.resendCooldown <= 0) {
      clearInterval(state.resendTimer);
      state.resendTimer = null;
      btn.disabled = false;
      btn.textContent = "Resend Verification Email";
    } else {
      btn.disabled = true;
      btn.textContent = `Resend in ${state.resendCooldown}s`;
      state.resendCooldown -= 1;
    }
  };
  update();
  state.resendTimer = setInterval(update, 1000);
}

/* =========================================================
   Auth Handlers
   ========================================================= */
async function handleLoginSubmit(e) {
  e.preventDefault();
  setFeedback("gpAuthFeedback", "");

  if (!state.configured || !state.fb) {
    setFeedback(
      "gpAuthFeedback",
      "Firebase is not configured yet. Update ghyanpedia-config.js (see GHYANPEDIA_SETUP.md) or click 'Preview Sample Library' below.",
      "info"
    );
    return;
  }

  const email = $("gpLoginEmail").value.trim();
  const password = $("gpLoginPassword").value;
  const btn = $("gpLoginSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Signing in…";

  try {
    await state.fb.authMod.signInWithEmailAndPassword(state.fb.auth, email, password);
  } catch (err) {
    setFeedback("gpAuthFeedback", friendlyAuthError(err), "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Sign In";
  }
}

async function handleSignupSubmit(e) {
  e.preventDefault();
  setFeedback("gpAuthFeedback", "");

  if (!state.configured || !state.fb) {
    setFeedback(
      "gpAuthFeedback",
      "Firebase is not configured yet. Update ghyanpedia-config.js (see GHYANPEDIA_SETUP.md) to enable student registration.",
      "info"
    );
    return;
  }

  const name = $("gpSignupName").value.trim();
  const institution = $("gpSignupInstitution").value.trim();
  const email = $("gpSignupEmail").value.trim();
  const password = $("gpSignupPassword").value;
  const confirm = $("gpSignupConfirm").value;

  if (password.length < 6) {
    setFeedback("gpAuthFeedback", "Password must be at least 6 characters long.", "error");
    return;
  }
  if (password !== confirm) {
    setFeedback("gpAuthFeedback", "Passwords do not match.", "error");
    return;
  }

  const btn = $("gpSignupSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Creating account…";

  try {
    const { auth, db, authMod, fsMod } = state.fb;
    const cred = await authMod.createUserWithEmailAndPassword(auth, email, password);
    const user = cred.user;

    if (name) {
      await authMod.updateProfile(user, { displayName: name });
    }

    await fsMod.setDoc(
      fsMod.doc(db, "users", user.uid),
      {
        displayName: name || email.split("@")[0],
        email: user.email,
        institution,
        completedIds: [],
        bookmarkedIds: [],
        createdAt: fsMod.serverTimestamp(),
        updatedAt: fsMod.serverTimestamp()
      },
      { merge: true }
    );

    if (GHYANPEDIA_SETTINGS.requireEmailVerification) {
      await authMod.sendEmailVerification(user);
      startResendCooldown(60);
    }
  } catch (err) {
    setFeedback("gpAuthFeedback", friendlyAuthError(err), "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Create Free Account";
  }
}

async function handleGoogleSignIn() {
  setFeedback("gpAuthFeedback", "");

  if (!state.configured || !state.fb) {
    setFeedback(
      "gpAuthFeedback",
      "Firebase is not configured yet. Update ghyanpedia-config.js (see GHYANPEDIA_SETUP.md) to enable Google Sign-In.",
      "info"
    );
    return;
  }

  const btn = $("gpGoogleBtn");
  btn.disabled = true;

  try {
    const provider = new state.fb.authMod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    await state.fb.authMod.signInWithPopup(state.fb.auth, provider);
  } catch (err) {
    setFeedback("gpAuthFeedback", friendlyAuthError(err), "error");
  } finally {
    btn.disabled = false;
  }
}

async function handleResetSubmit(e) {
  e.preventDefault();
  setFeedback("gpAuthFeedback", "");

  if (!state.configured || !state.fb) {
    setFeedback(
      "gpAuthFeedback",
      "Firebase is not configured yet. Password reset emails work once Firebase is connected.",
      "info"
    );
    return;
  }

  const email = $("gpResetEmail").value.trim();
  const btn = $("gpResetSubmitBtn");
  btn.disabled = true;
  btn.textContent = "Sending…";

  try {
    await state.fb.authMod.sendPasswordResetEmail(state.fb.auth, email);
    setFeedback(
      "gpAuthFeedback",
      "Password reset link sent! Please check your inbox (and spam folder).",
      "success"
    );
  } catch (err) {
    setFeedback("gpAuthFeedback", friendlyAuthError(err), "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Send Reset Link";
  }
}

async function handleResendVerification() {
  if (!state.fb || !state.fb.auth.currentUser) return;
  setFeedback("gpVerifyFeedback", "");
  try {
    await state.fb.authMod.sendEmailVerification(state.fb.auth.currentUser);
    setFeedback(
      "gpVerifyFeedback",
      "A fresh verification email has been sent. Please check your inbox and spam folder.",
      "success"
    );
    startResendCooldown(60);
  } catch (err) {
    setFeedback("gpVerifyFeedback", friendlyAuthError(err), "error");
  }
}

async function handleCheckVerified() {
  if (!state.fb || !state.fb.auth.currentUser) return;
  const btn = $("gpCheckVerifyBtn");
  btn.disabled = true;
  btn.textContent = "Checking…";
  setFeedback("gpVerifyFeedback", "");

  try {
    await state.fb.authMod.reload(state.fb.auth.currentUser);
    // Refresh the ID token so Firestore security rules see updated email_verified claim
    await state.fb.auth.currentUser.getIdToken(true);
    if (state.fb.auth.currentUser.emailVerified) {
      await enterAuthenticatedPortal(state.fb.auth.currentUser);
    } else {
      setFeedback(
        "gpVerifyFeedback",
        "Your email is not verified yet. Please click the link inside the email we sent you, then try again.",
        "info"
      );
    }
  } catch (err) {
    setFeedback("gpVerifyFeedback", friendlyAuthError(err), "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "I've Verified My Email";
  }
}

async function handleSignOut() {
  if (state.mode === "preview") {
    state.mode = "auth";
    state.user = null;
    state.profile = null;
    state.isAdmin = false;
    showView("gpAuthView");
    return;
  }

  if (state.fb) {
    await state.fb.authMod.signOut(state.fb.auth);
  }
}

/* =========================================================
   Entering Portal & Preview
   ========================================================= */
function enterPreviewMode() {
  state.mode = "preview";
  state.user = { displayName: "Preview Visitor", email: "preview@ghyanlab.local" };
  state.profile = { displayName: "Preview Visitor", institution: "Sample Preview Mode" };
  state.isAdmin = false;
  state.courses = [...SAMPLE_COURSES];
  state.materials = [...SAMPLE_MATERIALS];
  loadPreviewState();
  renderPortal();
  showView("gpPortalView");
}

async function enterAuthenticatedPortal(user) {
  state.mode = "portal";
  state.user = user;
  showView("gpLoadingView");

  try {
    await loadUserProfileAndAdmin(user);
    await fetchLibraryData();
    setBanner("gpPortalBanner", "");
  } catch (err) {
    console.error("Error loading GHYANPedia content:", err);
    state.courses = [];
    state.materials = [];
    setBanner(
      "gpPortalBanner",
      `<div><strong>Could not load library content:</strong> ${escapeHtml(
        err?.message || "Please check your Firestore security rules and try refreshing."
      )}</div>`,
      "error"
    );
  }

  renderPortal();
  showView("gpPortalView");
}

/* =========================================================
   Portal Rendering
   ========================================================= */
function renderPortal() {
  const name =
    state.profile?.displayName ||
    state.user?.displayName ||
    state.user?.email?.split("@")[0] ||
    "Student";

  $("gpWelcomeTitle").textContent = `Welcome, ${name}`;

  const subParts = [];
  if (state.user?.email && state.mode !== "preview") subParts.push(escapeHtml(state.user.email));
  if (state.profile?.institution) subParts.push(escapeHtml(state.profile.institution));

  let roleBadge = `<span class="gp-role-pill">Verified Student</span>`;
  if (state.mode === "preview") {
    roleBadge = `<span class="gp-role-pill preview">Preview Mode</span>`;
  } else if (state.isAdmin) {
    roleBadge = `<span class="gp-role-pill admin">Admin</span>`;
  }

  $("gpWelcomeSub").innerHTML = `${roleBadge}${
    subParts.length ? ` <span>${subParts.join(" &bull; ")}</span>` : ""
  }`;

  const adminBtn = $("gpAdminOpenBtn");
  if (adminBtn) adminBtn.classList.toggle("gp-hidden", !state.isAdmin || state.mode !== "portal");

  const signOutBtn = $("gpSignOutBtn");
  if (signOutBtn) {
    signOutBtn.textContent = state.mode === "preview" ? "Exit Preview" : "Sign Out";
  }

  if (state.mode === "preview") {
    setBanner(
      "gpPortalBanner",
      `<div><strong>Preview Mode:</strong> You are viewing sample placeholder content before connecting Firebase. Once you add your credentials to <code>ghyanpedia-config.js</code>, real student login, email verification, and protected Firestore content will be active automatically.</div>`,
      "warning"
    );
  } else if (state.isAdmin && state.courses.length === 0 && state.materials.length === 0) {
    setBanner(
      "gpPortalBanner",
      `<div><strong>Welcome Admin!</strong> Your Firestore library is empty. Click <strong>Manage Content</strong> to add your first course or load starter sample modules.</div>
       <div class="gp-banner-actions">
         <button type="button" class="gp-btn gp-btn-primary gp-btn-sm" id="gpQuickSeedBtn">Manage Content</button>
       </div>`,
      "info"
    );
    const qBtn = $("gpQuickSeedBtn");
    if (qBtn) qBtn.addEventListener("click", openAdminModal);
  }

  renderStats();
  renderCourseDropdown();
  renderCoursesAndMaterials();
}

function renderStats() {
  const totalCourses = state.courses.length;
  const totalVideos = state.materials.filter((m) => m.type === "video").length;
  const totalDocs = state.materials.length - totalVideos;
  const completedCount = state.materials.filter((m) => state.completedIds.has(m.id)).length;

  $("gpStatCourses").textContent = totalCourses;
  $("gpStatVideos").textContent = totalVideos;
  $("gpStatDocs").textContent = totalDocs;
  $("gpStatCompleted").textContent = `${completedCount}/${state.materials.length}`;
}

function renderCourseDropdown() {
  const select = $("gpCourseFilter");
  if (!select) return;
  const current = state.filters.courseId;
  select.innerHTML =
    `<option value="all">All Courses &amp; Modules</option>` +
    state.courses
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}">${escapeHtml(c.code ? `${c.code} — ` : "")}${escapeHtml(
            c.title
          )}</option>`
      )
      .join("");
  select.value = state.courses.some((c) => c.id === current) ? current : "all";
}

function matchesFilters(material, course) {
  if (state.filters.courseId !== "all" && material.courseId !== state.filters.courseId) {
    return false;
  }
  if (state.filters.type !== "all" && material.type !== state.filters.type) {
    return false;
  }
  if (state.filters.onlyBookmarked && !state.bookmarkedIds.has(material.id)) {
    return false;
  }
  const q = state.filters.search.trim().toLowerCase();
  if (q) {
    const haystack = [
      material.title,
      material.description,
      material.level,
      material.type,
      course?.title,
      course?.code
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

function renderMaterialCard(material) {
  const meta = getTypeMeta(material.type);
  const media = resolveMedia(material.url);
  const isCompleted = state.completedIds.has(material.id);
  const isBookmarked = state.bookmarkedIds.has(material.id);
  const isDraft = material.published === false;

  const mediaHtml = media.thumbUrl
    ? `<img src="${escapeHtml(media.thumbUrl)}" alt="${escapeHtml(material.title)}" loading="lazy" />
       <div class="gp-play-overlay" aria-hidden="true">
         <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
       </div>`
    : `<div class="gp-card-media-placeholder ${escapeHtml(material.type)}">
         ${meta.icon}
       </div>
       ${
         material.type === "video"
           ? `<div class="gp-play-overlay" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
              </div>`
           : ""
       }`;

  return `
    <article class="gp-material-card ${isCompleted ? "is-completed" : ""}">
      <div class="gp-card-media" data-open-material="${escapeHtml(material.id)}" role="button" tabindex="0" aria-label="${escapeHtml(meta.action)}: ${escapeHtml(material.title)}">
        ${mediaHtml}
        <span class="gp-type-tag">${escapeHtml(isDraft ? "Draft • " + meta.label : meta.label)}</span>
        ${material.duration ? `<span class="gp-duration-tag">${escapeHtml(material.duration)}</span>` : ""}
      </div>
      <div class="gp-card-body">
        <h4 class="gp-card-title">${escapeHtml(material.title)}</h4>
        <p class="gp-card-desc">${escapeHtml(material.description || "")}</p>
        <div class="gp-card-footer">
          <button type="button" class="gp-btn gp-btn-primary gp-btn-sm" data-open-material="${escapeHtml(material.id)}">
            ${escapeHtml(meta.action)}
          </button>
          <div class="gp-icon-actions">
            <button type="button" class="gp-icon-btn ${isBookmarked ? "active-bookmark" : ""}" data-toggle-bookmark="${escapeHtml(material.id)}" title="${isBookmarked ? "Remove bookmark" : "Bookmark"}" aria-label="${isBookmarked ? "Remove bookmark" : "Bookmark"}">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="${isBookmarked ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
            </button>
            <button type="button" class="gp-icon-btn ${isCompleted ? "active-complete" : ""}" data-toggle-complete="${escapeHtml(material.id)}" title="${isCompleted ? "Completed" : "Mark as completed"}" aria-label="${isCompleted ? "Mark incomplete" : "Mark as completed"}">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
            </button>
          </div>
        </div>
      </div>
    </article>
  `;
}

function renderCoursesAndMaterials() {
  const container = $("gpCoursesContainer");
  if (!container) return;

  if (state.courses.length === 0 && state.materials.length === 0) {
    container.innerHTML = `
      <div class="gp-empty-state">
        <h4>No learning materials published yet</h4>
        <p>${
          state.isAdmin
            ? "Click 'Manage Content' above to create courses, embed lecture videos, or link notes and PDFs."
            : "New video lectures and teaching materials will appear here soon. Check back shortly!"
        }</p>
      </div>
    `;
    return;
  }

  const courseMap = new Map(state.courses.map((c) => [c.id, c]));
  const sections = [];

  for (const course of state.courses) {
    const allInCourse = state.materials.filter((m) => m.courseId === course.id);
    const visible = allInCourse.filter((m) => matchesFilters(m, course));
    if (visible.length === 0) continue;

    const doneInCourse = allInCourse.filter((m) => state.completedIds.has(m.id)).length;
    const pct = allInCourse.length ? Math.round((doneInCourse / allInCourse.length) * 100) : 0;

    sections.push(`
      <section class="gp-course-section">
        <div class="gp-course-header">
          <div>
            <div class="gp-course-badges">
              ${course.code ? `<span class="gp-badge-code">${escapeHtml(course.code)}</span>` : ""}
              ${course.level ? `<span class="gp-badge-meta">${escapeHtml(course.level)}</span>` : ""}
              ${course.term ? `<span class="gp-badge-meta">${escapeHtml(course.term)}</span>` : ""}
              ${course.instructor ? `<span class="gp-badge-meta">${escapeHtml(course.instructor)}</span>` : ""}
            </div>
            <h3 class="gp-course-title">${escapeHtml(course.title)}</h3>
            ${course.description ? `<p class="gp-course-desc">${escapeHtml(course.description)}</p>` : ""}
          </div>
          <div class="gp-course-progress">
            <div class="gp-progress-label">${doneInCourse} of ${allInCourse.length} completed (${pct}%)</div>
            <div class="gp-progress-track"><div class="gp-progress-fill" style="width:${pct}%"></div></div>
          </div>
        </div>
        <div class="gp-materials-grid">
          ${visible.map(renderMaterialCard).join("")}
        </div>
      </section>
    `);
  }

  // Materials whose courseId doesn't match any listed course
  const orphanMaterials = state.materials.filter(
    (m) => !courseMap.has(m.courseId) && matchesFilters(m, null)
  );
  if (orphanMaterials.length > 0) {
    sections.push(`
      <section class="gp-course-section">
        <div class="gp-course-header">
          <div>
            <h3 class="gp-course-title">Additional Resources</h3>
            <p class="gp-course-desc">Standalone talks, notes, and reference links.</p>
          </div>
        </div>
        <div class="gp-materials-grid">
          ${orphanMaterials.map(renderMaterialCard).join("")}
        </div>
      </section>
    `);
  }

  if (sections.length === 0) {
    container.innerHTML = `
      <div class="gp-empty-state">
        <h4>No matching materials</h4>
        <p>Try clearing your search or choosing a different filter.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = sections.join("");
}

/* =========================================================
   Viewer Modal
   ========================================================= */
function openMaterialModal(materialId) {
  const material = state.materials.find((m) => m.id === materialId);
  if (!material) return;
  state.activeMaterialId = materialId;

  const meta = getTypeMeta(material.type);
  const media = resolveMedia(material.url);
  const course = state.courses.find((c) => c.id === material.courseId);

  $("gpViewerTitle").textContent = material.title;
  $("gpViewerMeta").innerHTML = [
    course?.code ? `<span class="gp-badge-code">${escapeHtml(course.code)}</span>` : "",
    `<span class="gp-badge-meta">${escapeHtml(meta.label)}</span>`,
    material.duration ? `<span class="gp-badge-meta">${escapeHtml(material.duration)}</span>` : "",
    material.level ? `<span class="gp-badge-meta">${escapeHtml(material.level)}</span>` : ""
  ]
    .filter(Boolean)
    .join(" ");

  const body = $("gpViewerBody");
  let playerHtml = "";

  if (media.kind === "youtube" || media.kind === "vimeo" || media.kind === "gdrive") {
    playerHtml = `
      <div class="gp-player-frame">
        <iframe src="${escapeHtml(media.embedUrl)}"
                title="${escapeHtml(material.title)}"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                allowfullscreen
                loading="lazy"
                referrerpolicy="strict-origin-when-cross-origin"></iframe>
      </div>
    `;
  } else if (media.kind === "video-file") {
    playerHtml = `
      <div class="gp-player-frame">
        <video controls playsinline preload="metadata" src="${escapeHtml(media.url)}"></video>
      </div>
    `;
  } else if (media.kind === "pdf") {
    playerHtml = `
      <div class="gp-player-frame pdf-mode">
        <iframe src="${escapeHtml(media.url)}" title="${escapeHtml(material.title)}"></iframe>
      </div>
    `;
  } else if (media.kind === "external") {
    playerHtml = `
      <div class="gp-external-preview-box">
        <p>This teaching resource is hosted externally. Click below to open it in a new tab.</p>
        <a href="${escapeHtml(media.url)}" target="_blank" rel="noopener noreferrer" class="gp-btn gp-btn-primary">
          Open ${escapeHtml(meta.label)} ↗
        </a>
      </div>
    `;
  } else {
    playerHtml = `
      <div class="gp-external-preview-box">
        <p>No valid link has been attached to this item yet.</p>
      </div>
    `;
  }

  body.innerHTML = `${playerHtml}<p style="margin:0;color:var(--gp-text-secondary);font-size:0.95rem;line-height:1.6;">${escapeHtml(
    material.description || ""
  )}</p>`;

  const openExtLink = $("gpViewerExternalLink");
  if (media.url) {
    openExtLink.href = media.url;
    openExtLink.classList.remove("gp-hidden");
  } else {
    openExtLink.classList.add("gp-hidden");
  }

  updateViewerActionButtons();
  $("gpViewerModal").classList.remove("gp-hidden");
  document.body.classList.add("gp-modal-open");
}

function updateViewerActionButtons() {
  const id = state.activeMaterialId;
  if (!id) return;
  const done = state.completedIds.has(id);
  const completeBtn = $("gpViewerCompleteBtn");
  completeBtn.textContent = done ? "✓ Completed" : "Mark as Completed";
  completeBtn.className = done ? "gp-btn gp-btn-soft gp-btn-sm" : "gp-btn gp-btn-secondary gp-btn-sm";
}

function closeViewerModal() {
  state.activeMaterialId = null;
  $("gpViewerModal").classList.add("gp-hidden");
  // Clear iframe/video src so audio stops immediately on close
  $("gpViewerBody").innerHTML = "";
  if ($("gpAdminModal").classList.contains("gp-hidden")) {
    document.body.classList.remove("gp-modal-open");
  }
}

async function toggleComplete(id) {
  if (state.completedIds.has(id)) {
    state.completedIds.delete(id);
  } else {
    state.completedIds.add(id);
  }
  renderStats();
  renderCoursesAndMaterials();
  if (state.activeMaterialId === id) updateViewerActionButtons();
  await persistProgress();
}

async function toggleBookmark(id) {
  if (state.bookmarkedIds.has(id)) {
    state.bookmarkedIds.delete(id);
  } else {
    state.bookmarkedIds.add(id);
  }
  renderCoursesAndMaterials();
  await persistProgress();
}

/* =========================================================
   Admin Content Manager Modal
   ========================================================= */
function openAdminModal() {
  if (!state.isAdmin || state.mode !== "portal") return;
  setFeedback("gpAdminFeedback", "");
  switchAdminTab(state.adminTab);
  $("gpAdminModal").classList.remove("gp-hidden");
  document.body.classList.add("gp-modal-open");
}

function closeAdminModal() {
  $("gpAdminModal").classList.add("gp-hidden");
  resetCourseForm();
  resetMaterialForm();
  if ($("gpViewerModal").classList.contains("gp-hidden")) {
    document.body.classList.remove("gp-modal-open");
  }
}

function switchAdminTab(tab) {
  state.adminTab = tab;
  $("gpAdminTabMaterials").classList.toggle("active", tab === "materials");
  $("gpAdminTabCourses").classList.toggle("active", tab === "courses");
  $("gpAdminMaterialsPane").classList.toggle("gp-hidden", tab !== "materials");
  $("gpAdminCoursesPane").classList.toggle("gp-hidden", tab !== "courses");
  populateAdminCourseSelect();
  renderAdminLists();
}

function populateAdminCourseSelect() {
  const sel = $("gpMatCourse");
  if (!sel) return;
  const current = sel.value;
  sel.innerHTML =
    state.courses.length > 0
      ? state.courses
          .map(
            (c) =>
              `<option value="${escapeHtml(c.id)}">${escapeHtml(c.code ? `${c.code} — ` : "")}${escapeHtml(
                c.title
              )}</option>`
          )
          .join("")
      : `<option value="">(Create a course first)</option>`;
  if (current && state.courses.some((c) => c.id === current)) sel.value = current;
}

function resetCourseForm() {
  state.editingCourseId = null;
  $("gpCourseFormTitle").textContent = "Add New Course / Module";
  $("gpCourseForm").reset();
  $("gpCourseOrder").value = state.courses.length + 1;
  $("gpCourseSaveBtn").textContent = "Save Course";
  $("gpCourseCancelEditBtn").classList.add("gp-hidden");
}

function resetMaterialForm() {
  state.editingMaterialId = null;
  $("gpMatFormTitle").textContent = "Add Video or Teaching Material";
  $("gpMatForm").reset();
  $("gpMatOrder").value = state.materials.length + 1;
  $("gpMatPublished").checked = true;
  $("gpMatSaveBtn").textContent = "Save Material";
  $("gpMatCancelEditBtn").classList.add("gp-hidden");
}

function renderAdminLists() {
  const courseList = $("gpAdminCourseList");
  if (state.courses.length === 0) {
    courseList.innerHTML = `<p style="color:var(--gp-text-muted);font-size:0.88rem;">No courses created yet.</p>`;
  } else {
    courseList.innerHTML = state.courses
      .map(
        (c) => `
        <div class="gp-admin-item">
          <div class="gp-admin-item-info">
            <strong>${escapeHtml(c.code ? `${c.code}: ` : "")}${escapeHtml(c.title)}</strong>
            <span>${escapeHtml([c.level, c.term, `Order ${c.order ?? 0}`].filter(Boolean).join(" • "))}</span>
          </div>
          <div class="gp-icon-actions">
            <button type="button" class="gp-btn gp-btn-soft gp-btn-sm" data-edit-course="${escapeHtml(c.id)}">Edit</button>
            <button type="button" class="gp-btn gp-btn-danger gp-btn-sm" data-delete-course="${escapeHtml(c.id)}">Delete</button>
          </div>
        </div>
      `
      )
      .join("");
  }

  const matList = $("gpAdminMaterialList");
  const courseMap = new Map(state.courses.map((c) => [c.id, c]));
  if (state.materials.length === 0) {
    matList.innerHTML = `<p style="color:var(--gp-text-muted);font-size:0.88rem;">No materials added yet.</p>`;
  } else {
    matList.innerHTML = state.materials
      .map((m) => {
        const course = courseMap.get(m.courseId);
        const label = getTypeMeta(m.type).label;
        return `
        <div class="gp-admin-item">
          <div class="gp-admin-item-info">
            <strong>${escapeHtml(m.title)} ${m.published === false ? "<em>(Draft)</em>" : ""}</strong>
            <span>${escapeHtml([course?.code || "Unassigned", label, m.duration, `Order ${m.order ?? 0}`].filter(Boolean).join(" • "))}</span>
          </div>
          <div class="gp-icon-actions">
            <button type="button" class="gp-btn gp-btn-soft gp-btn-sm" data-edit-mat="${escapeHtml(m.id)}">Edit</button>
            <button type="button" class="gp-btn gp-btn-danger gp-btn-sm" data-delete-mat="${escapeHtml(m.id)}">Delete</button>
          </div>
        </div>
      `;
      })
      .join("");
  }
}

async function handleSaveCourse(e) {
  e.preventDefault();
  setFeedback("gpAdminFeedback", "");
  const { db, fsMod } = state.fb;

  const payload = {
    code: $("gpCourseCode").value.trim(),
    title: $("gpCourseTitle").value.trim(),
    level: $("gpCourseLevel").value.trim(),
    term: $("gpCourseTerm").value.trim(),
    instructor: $("gpCourseInstructor").value.trim(),
    description: $("gpCourseDesc").value.trim(),
    order: Number($("gpCourseOrder").value) || 0,
    updatedAt: fsMod.serverTimestamp()
  };

  if (!payload.title) {
    setFeedback("gpAdminFeedback", "Course title is required.", "error");
    return;
  }

  const saveBtn = $("gpCourseSaveBtn");
  saveBtn.disabled = true;

  try {
    if (state.editingCourseId) {
      await fsMod.setDoc(fsMod.doc(db, "courses", state.editingCourseId), payload, { merge: true });
      setFeedback("gpAdminFeedback", "Course updated successfully.", "success");
    } else {
      payload.createdAt = fsMod.serverTimestamp();
      await fsMod.addDoc(fsMod.collection(db, "courses"), payload);
      setFeedback("gpAdminFeedback", "Course added successfully.", "success");
    }
    await fetchLibraryData();
    resetCourseForm();
    populateAdminCourseSelect();
    renderAdminLists();
    renderPortal();
  } catch (err) {
    setFeedback("gpAdminFeedback", err?.message || "Failed to save course.", "error");
  } finally {
    saveBtn.disabled = false;
  }
}

async function handleSaveMaterial(e) {
  e.preventDefault();
  setFeedback("gpAdminFeedback", "");
  const { db, fsMod } = state.fb;

  const url = sanitizeUrl($("gpMatUrl").value.trim());
  if (!url) {
    setFeedback("gpAdminFeedback", "Please provide a valid http(s) URL for this material.", "error");
    return;
  }

  const payload = {
    courseId: $("gpMatCourse").value,
    type: $("gpMatType").value,
    title: $("gpMatTitle").value.trim(),
    url,
    duration: $("gpMatDuration").value.trim(),
    level: $("gpMatLevel").value.trim(),
    description: $("gpMatDesc").value.trim(),
    order: Number($("gpMatOrder").value) || 0,
    published: $("gpMatPublished").checked,
    updatedAt: fsMod.serverTimestamp()
  };

  if (!payload.courseId) {
    setFeedback("gpAdminFeedback", "Please create and select a course first.", "error");
    return;
  }
  if (!payload.title) {
    setFeedback("gpAdminFeedback", "Material title is required.", "error");
    return;
  }

  const saveBtn = $("gpMatSaveBtn");
  saveBtn.disabled = true;

  try {
    if (state.editingMaterialId) {
      await fsMod.setDoc(fsMod.doc(db, "materials", state.editingMaterialId), payload, {
        merge: true
      });
      setFeedback("gpAdminFeedback", "Material updated successfully.", "success");
    } else {
      payload.createdAt = fsMod.serverTimestamp();
      await fsMod.addDoc(fsMod.collection(db, "materials"), payload);
      setFeedback("gpAdminFeedback", "Material added successfully.", "success");
    }
    await fetchLibraryData();
    resetMaterialForm();
    renderAdminLists();
    renderPortal();
  } catch (err) {
    setFeedback("gpAdminFeedback", err?.message || "Failed to save material.", "error");
  } finally {
    saveBtn.disabled = false;
  }
}

async function handleSeedStarterContent() {
  if (!state.isAdmin || !state.fb) return;
  if (!confirm("Add the starter sample courses and materials into Firestore?")) return;

  const btn = $("gpSeedBtn");
  btn.disabled = true;
  btn.textContent = "Loading…";
  setFeedback("gpAdminFeedback", "");

  try {
    const { db, fsMod } = state.fb;
    for (const c of SAMPLE_COURSES) {
      const { id, ...rest } = c;
      await fsMod.setDoc(
        fsMod.doc(db, "courses", id),
        { ...rest, updatedAt: fsMod.serverTimestamp(), createdAt: fsMod.serverTimestamp() },
        { merge: true }
      );
    }
    for (const m of SAMPLE_MATERIALS) {
      const { id, ...rest } = m;
      await fsMod.setDoc(
        fsMod.doc(db, "materials", id),
        { ...rest, updatedAt: fsMod.serverTimestamp(), createdAt: fsMod.serverTimestamp() },
        { merge: true }
      );
    }
    await fetchLibraryData();
    populateAdminCourseSelect();
    renderAdminLists();
    renderPortal();
    setFeedback("gpAdminFeedback", "Starter courses and materials added to Firestore!", "success");
  } catch (err) {
    setFeedback("gpAdminFeedback", err?.message || "Failed to load starter content.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Load Starter Content";
  }
}

/* =========================================================
   Event Delegation & Bootstrap
   ========================================================= */
function bindEvents() {
  // Auth tabs & forms
  $("gpTabLogin").addEventListener("click", () => switchAuthTab("login"));
  $("gpTabSignup").addEventListener("click", () => switchAuthTab("signup"));
  $("gpForgotBtn").addEventListener("click", () => switchAuthTab("reset"));
  $("gpBackToLoginBtn").addEventListener("click", () => switchAuthTab("login"));

  $("gpLoginForm").addEventListener("submit", handleLoginSubmit);
  $("gpSignupForm").addEventListener("submit", handleSignupSubmit);
  $("gpResetForm").addEventListener("submit", handleResetSubmit);
  $("gpGoogleBtn").addEventListener("click", handleGoogleSignIn);

  $("gpPreviewBtn").addEventListener("click", enterPreviewMode);

  // Verification actions
  $("gpCheckVerifyBtn").addEventListener("click", handleCheckVerified);
  $("gpResendVerifyBtn").addEventListener("click", handleResendVerification);
  $("gpVerifySignOutBtn").addEventListener("click", handleSignOut);

  // Portal header actions
  $("gpSignOutBtn").addEventListener("click", handleSignOut);
  $("gpAdminOpenBtn").addEventListener("click", openAdminModal);

  // Filters
  $("gpSearchInput").addEventListener("input", (e) => {
    state.filters.search = e.target.value;
    renderCoursesAndMaterials();
  });
  $("gpCourseFilter").addEventListener("change", (e) => {
    state.filters.courseId = e.target.value;
    renderCoursesAndMaterials();
  });
  $("gpTypeFilterGroup").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-filter-type]");
    if (!btn) return;
    const type = btn.dataset.filterType;
    if (type === "bookmarked") {
      state.filters.onlyBookmarked = !state.filters.onlyBookmarked;
      btn.classList.toggle("active", state.filters.onlyBookmarked);
    } else {
      state.filters.type = type;
      document
        .querySelectorAll("#gpTypeFilterGroup [data-filter-type]:not([data-filter-type='bookmarked'])")
        .forEach((b) => b.classList.toggle("active", b === btn));
    }
    renderCoursesAndMaterials();
  });

  // Delegated card actions
  $("gpCoursesContainer").addEventListener("click", (e) => {
    const openBtn = e.target.closest("[data-open-material]");
    if (openBtn) {
      openMaterialModal(openBtn.dataset.openMaterial);
      return;
    }
    const compBtn = e.target.closest("[data-toggle-complete]");
    if (compBtn) {
      toggleComplete(compBtn.dataset.toggleComplete);
      return;
    }
    const bmBtn = e.target.closest("[data-toggle-bookmark]");
    if (bmBtn) {
      toggleBookmark(bmBtn.dataset.toggleBookmark);
    }
  });

  $("gpCoursesContainer").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const openEl = e.target.closest("[data-open-material]");
    if (openEl) {
      e.preventDefault();
      openMaterialModal(openEl.dataset.openMaterial);
    }
  });

  // Viewer modal controls
  $("gpViewerCloseBtn").addEventListener("click", closeViewerModal);
  $("gpViewerModal").addEventListener("click", (e) => {
    if (e.target === $("gpViewerModal")) closeViewerModal();
  });
  $("gpViewerCompleteBtn").addEventListener("click", () => {
    if (state.activeMaterialId) toggleComplete(state.activeMaterialId);
  });

  // Admin modal controls
  $("gpAdminCloseBtn").addEventListener("click", closeAdminModal);
  $("gpAdminModal").addEventListener("click", (e) => {
    if (e.target === $("gpAdminModal")) closeAdminModal();
  });
  $("gpAdminTabMaterials").addEventListener("click", () => switchAdminTab("materials"));
  $("gpAdminTabCourses").addEventListener("click", () => switchAdminTab("courses"));
  $("gpCourseForm").addEventListener("submit", handleSaveCourse);
  $("gpMatForm").addEventListener("submit", handleSaveMaterial);
  $("gpCourseCancelEditBtn").addEventListener("click", resetCourseForm);
  $("gpMatCancelEditBtn").addEventListener("click", resetMaterialForm);
  $("gpSeedBtn").addEventListener("click", handleSeedStarterContent);

  $("gpAdminModal").addEventListener("click", async (e) => {
    const editCourse = e.target.closest("[data-edit-course]");
    if (editCourse) {
      const c = state.courses.find((x) => x.id === editCourse.dataset.editCourse);
      if (!c) return;
      state.editingCourseId = c.id;
      $("gpCourseFormTitle").textContent = "Edit Course";
      $("gpCourseCode").value = c.code || "";
      $("gpCourseTitle").value = c.title || "";
      $("gpCourseLevel").value = c.level || "";
      $("gpCourseTerm").value = c.term || "";
      $("gpCourseInstructor").value = c.instructor || "";
      $("gpCourseDesc").value = c.description || "";
      $("gpCourseOrder").value = c.order ?? 1;
      $("gpCourseSaveBtn").textContent = "Update Course";
      $("gpCourseCancelEditBtn").classList.remove("gp-hidden");
      return;
    }

    const delCourse = e.target.closest("[data-delete-course]");
    if (delCourse) {
      const id = delCourse.dataset.deleteCourse;
      if (!confirm("Delete this course? Materials linked to it will appear under Additional Resources.")) {
        return;
      }
      try {
        await state.fb.fsMod.deleteDoc(state.fb.fsMod.doc(state.fb.db, "courses", id));
        await fetchLibraryData();
        populateAdminCourseSelect();
        renderAdminLists();
        renderPortal();
        setFeedback("gpAdminFeedback", "Course deleted.", "success");
      } catch (err) {
        setFeedback("gpAdminFeedback", err?.message || "Failed to delete course.", "error");
      }
      return;
    }

    const editMat = e.target.closest("[data-edit-mat]");
    if (editMat) {
      const m = state.materials.find((x) => x.id === editMat.dataset.editMat);
      if (!m) return;
      state.editingMaterialId = m.id;
      $("gpMatFormTitle").textContent = "Edit Material";
      $("gpMatCourse").value = m.courseId || "";
      $("gpMatType").value = m.type || "video";
      $("gpMatTitle").value = m.title || "";
      $("gpMatUrl").value = m.url || "";
      $("gpMatDuration").value = m.duration || "";
      $("gpMatLevel").value = m.level || "";
      $("gpMatDesc").value = m.description || "";
      $("gpMatOrder").value = m.order ?? 1;
      $("gpMatPublished").checked = m.published !== false;
      $("gpMatSaveBtn").textContent = "Update Material";
      $("gpMatCancelEditBtn").classList.remove("gp-hidden");
      return;
    }

    const delMat = e.target.closest("[data-delete-mat]");
    if (delMat) {
      const id = delMat.dataset.deleteMat;
      if (!confirm("Delete this teaching material?")) return;
      try {
        await state.fb.fsMod.deleteDoc(state.fb.fsMod.doc(state.fb.db, "materials", id));
        await fetchLibraryData();
        renderAdminLists();
        renderPortal();
        setFeedback("gpAdminFeedback", "Material deleted.", "success");
      } catch (err) {
        setFeedback("gpAdminFeedback", err?.message || "Failed to delete material.", "error");
      }
    }
  });

  // Escape closes modals
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("gpViewerModal").classList.contains("gp-hidden")) {
      closeViewerModal();
    } else if (!$("gpAdminModal").classList.contains("gp-hidden")) {
      closeAdminModal();
    }
  });
}

async function init() {
  if (!$("gpRoot")) return;
  bindEvents();
  showSetupNoticeIfNeeded();

  if (!state.configured) {
    state.mode = "auth";
    showView("gpAuthView");
    return;
  }

  try {
    state.fb = await loadFirebase();
  } catch (err) {
    console.error("Failed to load Firebase SDK:", err);
    state.mode = "auth";
    setFeedback(
      "gpAuthFeedback",
      "Could not connect to the authentication service. Please check your internet connection or try again.",
      "error"
    );
    showView("gpAuthView");
    return;
  }

  state.fb.authMod.onAuthStateChanged(state.fb.auth, async (user) => {
    if (!user) {
      state.mode = "auth";
      state.user = null;
      state.profile = null;
      state.isAdmin = false;
      state.courses = [];
      state.materials = [];
      state.completedIds = new Set();
      state.bookmarkedIds = new Set();
      closeViewerModal();
      closeAdminModal();
      showView("gpAuthView");
      return;
    }

    if (GHYANPEDIA_SETTINGS.requireEmailVerification && !user.emailVerified) {
      state.mode = "verify";
      state.user = user;
      $("gpVerifyEmailText").textContent = user.email || "";
      setFeedback("gpVerifyFeedback", "");
      showView("gpVerifyView");
      return;
    }

    await enterAuthenticatedPortal(user);
  });
}

init();

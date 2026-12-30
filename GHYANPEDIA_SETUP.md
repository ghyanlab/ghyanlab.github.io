# GHYANPedia Setup Guide (Firebase Auth + Firestore)

GHYANPedia uses **Firebase Authentication** (Email/Password with email verification + Google Sign-In) and **Cloud Firestore** on Firebase's free **Spark plan** so external students get real, individual accounts while your site stays hosted on GitHub Pages.

Until you paste your Firebase credentials into `ghyanpedia-config.js`, visitors see the login screen with a **Setup Pending** notice and a **Preview Sample Library** button so you can inspect the interface immediately.

---

## 1. Create a Firebase Project (Free)

1. Go to the [Firebase Console](https://console.firebase.google.com/) and sign in with your Google account.
2. Click **Create a project** (e.g., `ghyanpedia-lab`).
3. Disable Google Analytics if you don't need it, then click **Create project**.

---

## 2. Enable Student Login Methods

1. In the left sidebar, open **Build → Authentication** and click **Get started**.
2. Under **Sign-in method**, enable:
   - **Email/Password** (turn on *Email/Password*; leave *Email link* off).
   - **Google** (choose a support email and click **Save**).
3. Go to **Authentication → Settings → Authorized domains** and make sure these are listed:
   - `www.ghyanlab.com`
   - `ghyanlab.github.io`
   - `localhost` (already added by default for local testing)

*(Optional)* Under **Authentication → Templates**, customize the **Email address verification** sender name to `GHYANPedia (GHYAN Lab)` and check the subject line.

---

## 3. Register Your Web App & Update `ghyanpedia-config.js`

1. Click the gear icon (**Project settings**) → **General** → **Your apps** → click the web icon **`</>`**.
2. Give it a nickname (e.g., `ghyanpedia-web`) and click **Register app** (skip Firebase Hosting — you already host on GitHub Pages).
3. Copy the `firebaseConfig` values into [ghyanpedia-config.js](ghyanpedia-config.js):

```js
export const FIREBASE_CONFIG = {
  apiKey: "...",
  authDomain: "your-project-id.firebaseapp.com",
  projectId: "your-project-id",
  storageBucket: "your-project-id.firebasestorage.app",
  messagingSenderId: "...",
  appId: "..."
};
```

> **Note:** Firebase Web API keys are meant to be public in client-side websites. Actual security is enforced by the Firestore Security Rules in Step 4.

---

## 4. Create Firestore & Apply Security Rules

1. In the left sidebar, open **Build → Firestore Database** and click **Create database**.
2. Choose **Standard edition**, pick a nearby region (e.g., `asia-south1 (Mumbai)`), and start in **Production mode**.
3. Open the **Rules** tab, replace the contents with the rules below, and click **Publish**:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isSignedIn() {
      return request.auth != null;
    }

    function isVerified() {
      return isSignedIn() && request.auth.token.email_verified == true;
    }

    function isAdmin() {
      return isVerified() &&
        exists(/databases/$(database)/documents/admins/$(request.auth.uid));
    }

    // Verified students can read courses and published materials.
    // Only admins can create, edit, or delete them.
    match /courses/{courseId} {
      allow read: if isVerified();
      allow write: if isAdmin();
    }

    match /materials/{materialId} {
      allow read: if isVerified() && (resource.data.published != false || isAdmin());
      allow write: if isAdmin();
    }

    // Each student can read/write only their own profile, bookmarks, and progress.
    match /users/{userId} {
      allow read, write: if isSignedIn() && request.auth.uid == userId;
    }

    // Admin roster is read-only from the client (users can check their own UID).
    match /admins/{uid} {
      allow read: if isSignedIn() && request.auth.uid == uid;
      allow write: if false;
    }
  }
}
```

These rules guarantee that:
- Unauthenticated visitors and unverified email accounts **cannot** read courses or material URLs.
- Each student can only read/write their own bookmarks and completion progress.
- Only verified accounts listed in the `admins` collection can add, edit, or remove courses and materials.

---

## 5. Grant Yourself Admin Access

1. Once `ghyanpedia-config.js` is updated and rendered, open **GHYANPedia** and sign in (using Google or a verified email account).
2. In the Firebase Console, go to **Authentication → Users** and copy your **User UID**.
3. Go to **Firestore Database → Data** → **Start collection**:
   - Collection ID: `admins`
   - Document ID: paste **your User UID**
   - Field: `role` (string) = `admin`
   - Click **Save**.
4. *(Optional)* Add your email to `adminEmails` in `ghyanpedia-config.js` as well.
5. Refresh the GHYANPedia page — a **Manage Content** button will now appear in the top bar.

From **Manage Content**, you can:
- Click **Load Starter Content** once to populate sample modules, or
- Add, edit, reorder, publish/draft, and delete **Courses** and **Materials** directly from your browser without editing code or re-running Quarto.

---

## 6. Supported Video & Material Links

Paste any of the following links when adding materials:
- **YouTube** (`youtube.com/watch?v=...`, `youtu.be/...`, unlisted videos work great) — embedded player + automatic thumbnail
- **Vimeo** (`vimeo.com/...`) — embedded player
- **Google Drive** (`drive.google.com/file/d/.../view` with sharing set to *Anyone with the link can view*) — embedded preview player
- **Direct video files** (`.mp4`, `.webm`, `.ogg`) — built-in HTML5 video player
- **PDF files** (`.pdf`) — inline viewer + **Open in New Tab** button
- **Any other HTTPS resource** (arXiv, MIT OCW, OneDrive, GitHub, etc.) — clean resource card with external link

> **Privacy Tip:** Because GitHub Pages is public, keep your actual lecture videos unlisted on YouTube or hosted on Google Drive/Vimeo and store their links in Firestore (not in static HTML files).

---

## 7. Rebuild & Publish

Whenever you update `ghyanpedia-config.js`, run Quarto to copy the updated files into `docs/`, restore `docs/CNAME` (so your custom domain `www.ghyanlab.com` stays intact), then commit and push:

```bash
quarto render
git checkout -- docs/CNAME
git add .
git commit -m "Configure GHYANPedia Firebase auth"
git push
```

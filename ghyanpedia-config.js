/**
 * GHYANPedia Configuration
 * ------------------------
 * Replace the placeholder values inside `FIREBASE_CONFIG` with your project's
 * Web App configuration from the Firebase Console:
 *   Project Settings -> General -> Your apps -> Web app -> SDK setup and configuration
 *
 * Full step-by-step instructions are in GHYANPEDIA_SETUP.md.
 *
 * NOTE: Firebase Web API keys are designed to be public in frontend apps.
 * Real data protection is enforced by Firebase Auth + Firestore Security Rules
 * (see GHYANPEDIA_SETUP.md), NOT by hiding this config file.
 */

export const FIREBASE_CONFIG = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_FIREBASE_APP_ID"
};

export const GHYANPEDIA_SETTINGS = {
  // Admins also need an `admins/{uid}` document in Firestore (or matching email in rules)
  // to actually write/edit/delete courses and materials.
  adminEmails: [
    // "your-email@iitism.ac.in"
  ],

  // Require students who register via Email/Password to verify their email
  // before entering the portal (Google Sign-In accounts are already verified).
  requireEmailVerification: true,

  // Allow viewing a clearly labeled sample preview when Firebase credentials
  // are still placeholders. Automatically ignored once Firebase is configured.
  allowPreviewBeforeSetup: true,

  // Optional contact email shown on login/verification help notices.
  supportEmail: "rahul.gupta@iitism.ac.in"
};

/**
 * Helper to detect whether the user has replaced the placeholder Firebase keys.
 */
export function isFirebaseConfigured() {
  const values = [
    FIREBASE_CONFIG.apiKey,
    FIREBASE_CONFIG.authDomain,
    FIREBASE_CONFIG.projectId,
    FIREBASE_CONFIG.appId
  ];
  return values.every(
    (val) => typeof val === "string" && val.trim().length > 0 && !val.startsWith("YOUR_")
  );
}

/**
 * Initial sample courses & materials used in:
 *  1) Preview mode (before Firebase is connected)
 *  2) Optional 1-click "Load Starter Content" inside the Admin Panel
 *
 * Supported material `type` values:
 *   "video" | "notes" | "slides" | "problem-set" | "reading"
 *
 * Supported `url` formats (automatically detected by the built-in viewer):
 *   - YouTube links (watch?v=..., youtu.be/..., youtube.com/embed/...)
 *   - Vimeo links (vimeo.com/...)
 *   - Google Drive file links (drive.google.com/file/d/<ID>/view)
 *   - Direct video links (.mp4, .webm, .ogg)
 *   - PDF / document links (.pdf or any HTTPS resource URL)
 */
export const SAMPLE_COURSES = [
  {
    id: "nbep103",
    code: "NBEP103",
    title: "Foundation of Physics",
    level: "Undergraduate",
    term: "Monsoon 2026",
    instructor: "Dr. Rahul Gupta",
    description:
      "Core concepts in vector calculus, oscillations and waves, general properties of materials, and foundations of optics with worked analytical problems.",
    order: 1
  },
  {
    id: "spin-101",
    code: "SPIN101",
    title: "Introduction to Spintronics & Orbitronics",
    level: "UG / PG / PhD",
    term: "Self-Paced",
    instructor: "Dr. Rahul Gupta",
    description:
      "Foundational lectures covering electron spin, spin-orbit coupling, spin Hall effect, orbital currents, and modern magnetic heterostructures.",
    order: 2
  },
  {
    id: "nv-lab",
    code: "QSLAB",
    title: "Quantum Sensing & THz Lab Tutorials",
    level: "PG / PhD",
    term: "Lab Series",
    instructor: "GHYAN Lab Team",
    description:
      "Practical guides, lab demonstrations, and reference slides on NV center magnetometry, thin-film characterization, and terahertz spintronic emitters.",
    order: 3
  }
];

export const SAMPLE_MATERIALS = [
  {
    id: "nbep103-v1",
    courseId: "nbep103",
    type: "video",
    title: "Lecture 1: Vector Calculus Essentials for Physics",
    description:
      "Intuition and physical meaning of gradient, divergence, and curl with electromagnetic and fluid examples.",
    url: "https://www.youtube.com/watch?v=rB83DpBJQsE",
    duration: "17 min",
    level: "Beginner",
    order: 1,
    published: true
  },
  {
    id: "nbep103-n1",
    courseId: "nbep103",
    type: "notes",
    title: "Lecture Notes: Oscillations & Wave Mechanics",
    description:
      "Annotated derivation notes covering damped, driven, and coupled harmonic oscillators plus wave equation solutions.",
    url: "https://ocw.mit.edu/courses/8-03sc-physics-iii-vibrations-and-waves-fall-2016/pages/syllabus/",
    duration: "PDF / Guide",
    level: "Undergraduate",
    order: 2,
    published: true
  },
  {
    id: "nbep103-p1",
    courseId: "nbep103",
    type: "problem-set",
    title: "Problem Set 1: Vector Operators & Coordinate Systems",
    description:
      "Practice sheet covering cylindrical and spherical coordinate transformations, Stokes' theorem, and Gauss's divergence theorem.",
    url: "https://openstax.org/books/university-physics-volume-1/pages/1-introduction",
    duration: "8 problems",
    level: "Undergraduate",
    order: 3,
    published: true
  },
  {
    id: "spin-v1",
    courseId: "spin-101",
    type: "video",
    title: "Module 1: Electron Spin, Magnetism & Spin Currents",
    description:
      "Conceptual overview of spin angular momentum, ferromagnetic exchange, and how spin currents differ from charge currents.",
    url: "https://www.youtube.com/watch?v=w_i3B5bT3sE",
    duration: "22 min",
    level: "Intermediate",
    order: 1,
    published: true
  },
  {
    id: "spin-s1",
    courseId: "spin-101",
    type: "slides",
    title: "Slides: Spin-Orbit Coupling & Spin Hall Effect",
    description:
      "Visual slide deck explaining intrinsic and extrinsic mechanisms for charge-to-spin conversion in heavy metals and topological materials.",
    url: "https://arxiv.org/abs/1404.3422",
    duration: "Review Deck",
    level: "PG / PhD",
    order: 2,
    published: true
  },
  {
    id: "nv-r1",
    courseId: "nv-lab",
    type: "reading",
    title: "Primer: Nitrogen-Vacancy (NV) Centers for Quantum Sensing",
    description:
      "Recommended open-access primer introducing ODMR spectroscopy, diamond defect physics, and nanoscale magnetometry.",
    url: "https://arxiv.org/abs/1311.5471",
    duration: "Reading",
    level: "PG / PhD",
    order: 1,
    published: true
  }
];

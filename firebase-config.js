// ============================================================
// FIREBASE CONFIG — fill these in once you create the projects
// ============================================================
// PRIMARY project: holds Authentication (always, forever) + data (until near full)
// BACKUP project: only used for registration DATA overflow once PRIMARY's
//                 Firestore gets close to full. Auth never uses this project.

// TEMPORARY: only one Firebase project has been created so far (for testing).
// Both PRIMARY and BACKUP point to it for now — that's harmless, they're just
// two app instances pointing at the same project. Once you create the second
// project, replace BACKUP_CONFIG below with its own config.

const PRIMARY_CONFIG = {
  apiKey: "AIzaSyC5hv2J4cyRs9h1LF5YoEubff5eyQ48CgI",
  authDomain: "lsd1-d9a42.firebaseapp.com",
  projectId: "lsd1-d9a42",
  storageBucket: "lsd1-d9a42.firebasestorage.app",
  messagingSenderId: "629024219502",
  appId: "1:629024219502:web:a93bb4d02d1fbfea62e17f",
};

const BACKUP_CONFIG = {
  apiKey: "AIzaSyC5hv2J4cyRs9h1LF5YoEubff5eyQ48CgI",
  authDomain: "lsd1-d9a42.firebaseapp.com",
  projectId: "lsd1-d9a42",
  storageBucket: "lsd1-d9a42.firebasestorage.app",
  messagingSenderId: "629024219502",
  appId: "1:629024219502:web:a93bb4d02d1fbfea62e17f",
};

// Which project new registrations get WRITTEN to.
// Flip this to 1 once PRIMARY's Firestore is close to its limit.
// (0 = PRIMARY, 1 = BACKUP)
const ACTIVE_WRITE_INDEX = 0;

// ---- Below this line: shared init, no need to touch ----

const firebaseApps = [
  firebase.initializeApp(PRIMARY_CONFIG, "primary"),
  firebase.initializeApp(BACKUP_CONFIG, "backup"),
];

const dbs = firebaseApps.map((app) => app.firestore());

// Auth ALWAYS lives on the primary project only.
const auth = firebaseApps[0].auth();

// Require login again in every new tab/window, instead of staying signed in
// across the whole browser. Each tab gets its own session (sessionStorage),
// so refreshing or navigating within the same tab keeps you logged in, but
// opening a fresh tab does not.
auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);

function getWriteDb() {
  return dbs[ACTIVE_WRITE_INDEX];
}

function getAllDbs() {
  return dbs;
}

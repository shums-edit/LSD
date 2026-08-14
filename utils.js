// Shared helpers used across register.html / login.html / admin.html

function pad4(n) {
  return String(n).padStart(4, "0");
}

function formatMoney(n) {
  return "₹" + Number(n || 0).toLocaleString("en-IN");
}

// Ticket price lives in the primary project so it's a single source of truth.
async function getTicketPrice() {
  const doc = await dbs[0].collection("settings").doc("general").get();
  if (doc.exists && doc.data().pricePerTicket) return Number(doc.data().pricePerTicket);
  return 100; // default, editable by main admin in Staff Management
}

// Global sequential 4-digit token, safe under simultaneous submissions.
// The counter itself always lives on the primary project so it stays a
// single source of truth even after writes start flowing to the backup project.
async function getNextToken() {
  const counterRef = dbs[0].collection("meta").doc("token_counter");
  const newValue = await dbs[0].runTransaction(async (tx) => {
    const doc = await tx.get(counterRef);
    const current = doc.exists ? doc.data().value : 0;
    const next = current + 1;
    tx.set(counterRef, { value: next }, { merge: true });
    return next;
  });
  return pad4(newValue);
}

async function getUserDoc(uid) {
  const doc = await dbs[0].collection("users").doc(uid).get();
  return doc.exists ? { id: doc.id, ...doc.data() } : null;
}

async function getAllOwners() {
  try {
    const snap = await dbs[0].collection("users").where("role", "==", "owner").get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    throw new Error(`Couldn't load club owners (${err.code || err.message}). ${err.message}`);
  }
}

// Reads merge results from BOTH Firestore projects (primary + backup),
// since data may be split across them once primary nears its limit.
// While PRIMARY_CONFIG and BACKUP_CONFIG point to the same project (testing
// phase), the second project is skipped so counts aren't doubled.
function activeDbs() {
  if (PRIMARY_CONFIG.projectId === BACKUP_CONFIG.projectId) return [dbs[0]];
  return dbs;
}

async function fetchRegistrations({ ownerUid = null, includeDeleted = false } = {}) {
  const all = [];
  for (const db of activeDbs()) {
    let q = db.collection("registrations");
    if (ownerUid) q = q.where("ownerUid", "==", ownerUid);
    let snap;
    try {
      snap = await q.get();
    } catch (err) {
      throw new Error(`Couldn't load registrations (${err.code || err.message}). ${err.message}`);
    }
    snap.docs.forEach((d) => {
      const data = d.data();
      if (!includeDeleted && data.deleted) return;
      if (includeDeleted && !data.deleted) return;
      all.push({ id: d.id, dbIndex: db === dbs[0] ? 0 : 1, ...data });
    });
  }
  all.sort((a, b) => Number(b.token) - Number(a.token));
  return all;
}

// Live version: keeps a merged cache in sync in real time and calls
// onChange(rows) whenever anything changes (new submission, status toggle,
// delete/restore elsewhere). Returns unsubscribe functions — always call
// them when leaving the view, or the listener keeps running in the background.
function listenRegistrations({ ownerUid = null, includeDeleted = false } = {}, onChange) {
  const cache = {};
  const targets = activeDbs();
  const unsubs = targets.map((db) => {
    let q = db.collection("registrations");
    if (ownerUid) q = q.where("ownerUid", "==", ownerUid);
    const dbIndex = db === dbs[0] ? 0 : 1;
    return q.onSnapshot(
      (snap) => {
        snap.docChanges().forEach((change) => {
          const key = `${dbIndex}_${change.doc.id}`;
          if (change.type === "removed") {
            delete cache[key];
          } else {
            cache[key] = { id: change.doc.id, dbIndex, ...change.doc.data() };
          }
        });
        const rows = Object.values(cache).filter((r) => (includeDeleted ? r.deleted : !r.deleted));
        rows.sort((a, b) => Number(b.token) - Number(a.token));
        onChange(rows);
      },
      (err) => onChange(null, new Error(`Couldn't load registrations (${err.code || err.message}). ${err.message}`))
    );
  });
  return unsubs;
}

function regDocRef(reg) {
  return getAllDbs()[reg.dbIndex].collection("registrations").doc(reg.id);
}

// There's no server/scheduled job in this app, so expiry is checked
// opportunistically whenever a recycle bin view is opened: any entry
// deleted more than 15 days ago gets permanently purged at that point.
const BIN_RETENTION_DAYS = 15;

async function purgeExpiredBinEntries(binRows) {
  const cutoff = Date.now() - BIN_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const expired = binRows.filter((r) => r.deletedAt && r.deletedAt.toMillis() < cutoff);
  for (const r of expired) {
    await regDocRef(r).delete();
  }
  if (expired.length) {
    const expiredIds = new Set(expired.map((r) => r.dbIndex + "_" + r.id));
    return binRows.filter((r) => !expiredIds.has(r.dbIndex + "_" + r.id));
  }
  return binRows;
}

function exportToCSV(rows, filename) {
  if (!rows.length) {
    alert("No data to export.");
    return;
  }
  const headers = ["Token", "Name", "Phone", "Tickets", "Amount", "Club Owner", "Status", "Submitted At"];
  const lines = [headers.join(",")];
  rows.forEach((r) => {
    const line = [
      r.token,
      csvSafe(r.name),
      csvSafe(r.phone),
      r.ticketCount,
      r.amount,
      csvSafe(r.ownerName),
      r.status,
      r.createdAt ? new Date(r.createdAt.seconds * 1000).toLocaleString("en-IN") : "",
    ];
    lines.push(line.join(","));
  });
  const blob = new Blob([lines.join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function csvSafe(val) {
  const s = String(val ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

function requireAuth(onReady) {
  auth.onAuthStateChanged((user) => {
    if (!user) {
      window.location.href = "login.html";
      return;
    }
    onReady(user);
  });
}

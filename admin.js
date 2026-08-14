// Admin dashboard — role-aware (owner vs admin/superadmin)

let currentUser = null;
let currentUserDoc = null;
const app = document.getElementById("app");

let liveUnsubs = [];
function clearLiveListeners() {
  liveUnsubs.forEach((u) => u());
  liveUnsubs = [];
}

document.getElementById("logoutBtn").addEventListener("click", async () => {
  clearLiveListeners();
  await auth.signOut();
  window.location.href = "login.html";
});

requireAuth(async (user) => {
  currentUser = user;
  try {
    currentUserDoc = await getUserDoc(user.uid);
  } catch (err) {
    app.innerHTML = errorBanner(err);
    return;
  }

  if (!currentUserDoc) {
    app.innerHTML = `
      <div class="card">
        <h1 class="page-title">Almost there</h1>
        <p class="subtitle">This account is signed in, but it doesn't have an admin profile in Firestore yet.</p>
        <p>To finish setup, create a document in the <strong>users</strong> collection with this exact ID:</p>
        <div class="link-box">
          <span id="uidDisplay">${user.uid}</span>
          <button class="secondary" id="copyUidBtn" style="flex-shrink:0;">Copy</button>
        </div>
        <p class="hint">Then add just two fields: <code>role</code> (string — "admin" for Tarik, "superadmin" for you) and <code>enabled</code> (boolean — true). Refresh this page once saved.</p>
      </div>
    `;
    document.getElementById("copyUidBtn").addEventListener("click", () => {
      navigator.clipboard.writeText(user.uid);
      document.getElementById("copyUidBtn").textContent = "Copied!";
      setTimeout(() => (document.getElementById("copyUidBtn").textContent = "Copy"), 1500);
    });
    return;
  }
  if (currentUserDoc.role === "owner" && currentUserDoc.enabled === false) {
    app.innerHTML = `<div class="status-msg">Your access has been disabled. Contact the main admin.</div>`;
    return;
  }

  const roleLabel =
    currentUserDoc.role === "owner" ? "Club Owner" :
    currentUserDoc.role === "superadmin" ? "Super Admin" : "Admin";
  const displayName = currentUserDoc.role === "owner"
    ? (currentUserDoc.name || currentUserDoc.email || user.email)
    : (currentUserDoc.name || roleLabel);
  document.getElementById("whoLabel").textContent = currentUserDoc.role === "owner"
    ? `${displayName} · ${roleLabel}`
    : displayName;

  if (currentUserDoc.role === "owner") {
    renderOwnerDashboard();
  } else {
    renderAdminDashboard();
  }
});

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

function errorBanner(err) {
  console.error(err);
  return `<div class="card" style="border-top-color:var(--danger);">
    <strong style="color:var(--danger);">Something went wrong loading this data.</strong>
    <p class="hint" style="margin-top:8px;">${escapeHtml(err.message || String(err))}</p>
  </div>`;
}

function ownerLink(uid) {
  return `${window.location.origin}${window.location.pathname.replace("admin.html", "register.html")}?owner=${uid}`;
}

function calcStats(rows) {
  const expected = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
  const collected = rows.filter((r) => r.status === "given").reduce((s, r) => s + Number(r.amount || 0), 0);
  return { expected, collected, count: rows.length };
}

/* ============================================================
   OWNER DASHBOARD
   ============================================================ */

let ownerSortDir = "desc";
let ownerRowsCache = [];

async function renderOwnerDashboard() {
  app.innerHTML = `
    <h1 class="page-title">${escapeHtml(currentUserDoc.name)}'s Registrations</h1>
    <p class="subtitle">Manage the members who registered through your link.</p>

    <div class="card" style="margin-bottom:20px;">
      <label>Your Registration Link</label>
      <div class="link-box">
        <span id="ownLink">${ownerLink(currentUser.uid)}</span>
        <button class="secondary" id="copyLinkBtn" style="flex-shrink:0;">Copy</button>
      </div>
      <div class="pill-toggle" style="margin-top:12px;">
        <button id="enableBtn">Enabled</button>
        <button id="disableBtn" class="secondary">Disabled</button>
      </div>
      <p class="hint" id="linkStatusHint"></p>
    </div>

    <div id="ownerBinToggleRow" class="btn-row" style="margin-top:0;">
      <button id="viewLiveBtn">Live Registrations</button>
      <button id="viewBinBtn" class="secondary">Recycle Bin</button>
    </div>

    <div id="ownerContent"></div>
  `;

  document.getElementById("copyLinkBtn").addEventListener("click", () => {
    navigator.clipboard.writeText(ownerLink(currentUser.uid));
    document.getElementById("copyLinkBtn").textContent = "Copied!";
    setTimeout(() => (document.getElementById("copyLinkBtn").textContent = "Copy"), 1500);
  });

  setLinkToggleUI(currentUserDoc.enabled !== false);

  document.getElementById("enableBtn").addEventListener("click", () => setOwnLinkEnabled(true));
  document.getElementById("disableBtn").addEventListener("click", () => setOwnLinkEnabled(false));

  document.getElementById("viewLiveBtn").addEventListener("click", () => {
    setActivePill("viewLiveBtn", "viewBinBtn");
    renderOwnerLiveView();
  });
  document.getElementById("viewBinBtn").addEventListener("click", () => {
    setActivePill("viewBinBtn", "viewLiveBtn");
    renderOwnerBinView();
  });

  renderOwnerLiveView();
}

function setActivePill(activeId, otherId) {
  document.getElementById(activeId).className = "";
  document.getElementById(otherId).className = "secondary";
}

function setLinkToggleUI(enabled) {
  const enableBtn = document.getElementById("enableBtn");
  const disableBtn = document.getElementById("disableBtn");
  enableBtn.className = enabled ? "" : "secondary";
  disableBtn.className = !enabled ? "" : "secondary";
  document.getElementById("linkStatusHint").textContent = enabled
    ? "Your link is live — members can submit registrations."
    : "Your link is disabled — anyone opening it sees a closed message.";
}

async function setOwnLinkEnabled(enabled) {
  await dbs[0].collection("users").doc(currentUser.uid).update({ enabled });
  currentUserDoc.enabled = enabled;
  setLinkToggleUI(enabled);
}

function renderOwnerLiveView() {
  clearLiveListeners();
  const content = document.getElementById("ownerContent");
  content.innerHTML = `<div class="status-msg">Loading registrations…</div>`;
  liveUnsubs = listenRegistrations({ ownerUid: currentUser.uid }, (rows, err) => {
    if (err) {
      content.innerHTML = errorBanner(err);
      return;
    }
    ownerRowsCache = rows;
    drawOwnerLiveTable();
  });
}

function drawOwnerLiveTable() {
  const content = document.getElementById("ownerContent");
  const nameFilter = (document.getElementById("f_name")?.value || "").toLowerCase();
  const ticketFilter = document.getElementById("f_tickets")?.value || "";

  let rows = ownerRowsCache.filter((r) => {
    if (nameFilter && !r.name.toLowerCase().includes(nameFilter)) return false;
    if (ticketFilter && String(r.ticketCount) !== ticketFilter) return false;
    return true;
  });
  rows.sort((a, b) => (ownerSortDir === "asc" ? a.token - b.token : b.token - a.token));

  const stats = calcStats(ownerRowsCache);

  content.innerHTML = `
    <div class="stat-row">
      <div class="stat"><div class="num">${stats.count}</div><div class="lbl">Total Registrations</div></div>
      <div class="stat expected"><div class="num">${formatMoney(stats.expected)}</div><div class="lbl">Expected</div></div>
      <div class="stat collected"><div class="num">${formatMoney(stats.collected)}</div><div class="lbl">Collected</div></div>
    </div>

    <div class="filter-bar">
      <div class="field"><label>Search Name</label><input id="f_name" placeholder="Type a name…" value="${escapeHtml(nameFilter)}" /></div>
      <div class="field"><label>Ticket Count</label><input id="f_tickets" type="number" min="1" value="${escapeHtml(ticketFilter)}" /></div>
      <div class="field"><button class="secondary" id="sortBtn">Sort: Token ${ownerSortDir === "asc" ? "↑" : "↓"}</button></div>
      <div class="field"><button class="secondary" id="clearFilters">Clear Filters</button></div>
    </div>

    <div class="table-toolbar">
      <div class="left">
        <button class="secondary" id="exportBtn">Export CSV</button>
        <button class="danger" id="cleanAllBtn">Clean All Data</button>
        <button class="danger" id="bulkDeleteBtn" disabled>Delete Selected</button>
      </div>
    </div>

    ${renderTable(rows, { checkboxes: true, statusToggle: true, deleteBtn: true, ownerCol: false })}
  `;

  document.getElementById("f_name").addEventListener("input", drawOwnerLiveTable);
  document.getElementById("f_tickets").addEventListener("input", drawOwnerLiveTable);
  document.getElementById("clearFilters").addEventListener("click", () => {
    document.getElementById("f_name").value = "";
    document.getElementById("f_tickets").value = "";
    drawOwnerLiveTable();
  });
  document.getElementById("sortBtn").addEventListener("click", () => {
    ownerSortDir = ownerSortDir === "asc" ? "desc" : "asc";
    drawOwnerLiveTable();
  });
  document.getElementById("exportBtn").addEventListener("click", () => exportToCSV(rows, `${currentUserDoc.name}-registrations.csv`));
  document.getElementById("cleanAllBtn").addEventListener("click", () => confirmModal(
    "Clean All Data",
    "This permanently deletes ALL your live registrations (make sure you've exported the CSV first). This cannot be undone.",
    async () => {
      for (const r of ownerRowsCache) await regDocRef(r).delete();
    }
  ));

  wireTableRowActions(rows, {
    onStatusToggle: async (reg, newStatus) => {
      await regDocRef(reg).update({ status: newStatus });
      reg.status = newStatus;
      drawOwnerLiveTable();
    },
    onDelete: async (reg) => {
      await regDocRef(reg).update({ deleted: true, deletedAt: firebase.firestore.FieldValue.serverTimestamp() });
      ownerRowsCache = ownerRowsCache.filter((r) => r.id !== reg.id);
      drawOwnerLiveTable();
    },
    onSelectionChange: (selected) => {
      document.getElementById("bulkDeleteBtn").disabled = selected.length === 0;
      document.getElementById("bulkDeleteBtn").onclick = () => confirmModal(
        "Delete Selected",
        `Move ${selected.length} selected entr${selected.length === 1 ? "y" : "ies"} to the recycle bin?`,
        async () => {
          for (const reg of selected) {
            await regDocRef(reg).update({ deleted: true, deletedAt: firebase.firestore.FieldValue.serverTimestamp() });
          }
        }
      );
    },
  });
}

async function renderOwnerBinView() {
  clearLiveListeners();
  const content = document.getElementById("ownerContent");
  content.innerHTML = `<div class="status-msg">Loading recycle bin…</div>`;
  try {
    let rows = await fetchRegistrations({ ownerUid: currentUser.uid, includeDeleted: true });
    rows = await purgeExpiredBinEntries(rows);
    drawOwnerBinTable(rows);
  } catch (err) {
    content.innerHTML = errorBanner(err);
  }
}

function drawOwnerBinTable(rows) {
  const content = document.getElementById("ownerContent");
  content.innerHTML = `
    <p class="hint">Deleted entries stay here for 15 days. You can restore them, but only the main admin can permanently delete from the recycle bin.</p>
    <div class="table-toolbar">
      <div class="left">
        <button id="restoreSelectedBtn" disabled>Restore Selected</button>
      </div>
    </div>
    ${renderTable(rows, { checkboxes: true, statusToggle: false, deleteBtn: false, restoreBtn: true, ownerCol: false })}
  `;

  wireTableRowActions(rows, {
    onRestore: async (reg) => {
      await regDocRef(reg).update({ deleted: false, deletedAt: firebase.firestore.FieldValue.delete() });
      renderOwnerBinView();
    },
    onSelectionChange: (selected) => {
      document.getElementById("restoreSelectedBtn").disabled = selected.length === 0;
      document.getElementById("restoreSelectedBtn").onclick = async () => {
        for (const reg of selected) {
          await regDocRef(reg).update({ deleted: false, deletedAt: firebase.firestore.FieldValue.delete() });
        }
        renderOwnerBinView();
      };
    },
  });
}

/* ============================================================
   ADMIN / SUPERADMIN DASHBOARD
   ============================================================ */

let activeAdminTab = "staff";
let memberSortDir = "desc";
let memberRowsCache = [];
let allOwnersCache = [];

async function renderAdminDashboard() {
  app.innerHTML = `
    <div class="tabs">
      <button id="tabStaff" class="active">Staff Management</button>
      <button id="tabMembers" class="secondary">Member Section</button>
    </div>
    <div id="adminContent"></div>
  `;
  document.getElementById("tabStaff").addEventListener("click", () => switchAdminTab("staff"));
  document.getElementById("tabMembers").addEventListener("click", () => switchAdminTab("members"));
  switchAdminTab("staff");
}

function switchAdminTab(tab) {
  activeAdminTab = tab;
  document.getElementById("tabStaff").className = tab === "staff" ? "active" : "secondary";
  document.getElementById("tabMembers").className = tab === "members" ? "active" : "secondary";
  if (tab === "staff") renderStaffManagement();
  else renderMemberSection();
}

/* ---- Staff Management ---- */

async function renderStaffManagement() {
  clearLiveListeners();
  const content = document.getElementById("adminContent");
  content.innerHTML = `<div class="status-msg">Loading club owners…</div>`;

  let owners, price, allRegs;
  try {
    [owners, price, allRegs] = await Promise.all([
      getAllOwners(),
      getTicketPrice(),
      fetchRegistrations({}),
    ]);
  } catch (err) {
    content.innerHTML = errorBanner(err);
    return;
  }
  allOwnersCache = owners;

  const countByOwner = {};
  allRegs.forEach((r) => { countByOwner[r.ownerUid] = (countByOwner[r.ownerUid] || 0) + 1; });

  content.innerHTML = `
    <div class="card" style="margin-bottom:20px;">
      <label for="priceInput">Price per Ticket</label>
      <input id="priceInput" type="number" min="1" value="${price}" style="max-width:160px;" />
      <div class="btn-row"><button id="savePriceBtn">Save Price</button></div>
    </div>

    <div class="section-title">Club Owners (${owners.length})</div>
    ${owners.length === 0 ? `<div class="empty-state">No club owners have signed up yet.</div>` : `
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Registrations</th><th>Link</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${owners.map((o) => `
            <tr>
              <td data-label="Name">${escapeHtml(o.name)}</td>
              <td data-label="Email">${escapeHtml(o.email || "")}</td>
              <td data-label="Registrations">${countByOwner[o.id] || 0}</td>
              <td data-label="Link"><button class="ghost copy-owner-link" data-uid="${o.id}">Copy Link</button></td>
              <td data-label="Status"><span class="badge ${o.enabled === false ? "pending" : "given"}">${o.enabled === false ? "Disabled" : "Enabled"}</span></td>
              <td data-label="Actions">
                <button class="secondary toggle-owner" data-uid="${o.id}" data-enabled="${o.enabled !== false}">${o.enabled === false ? "Enable" : "Disable"}</button>
                <button class="danger delete-owner" data-uid="${o.id}">Remove Access</button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    `}
  `;

  document.getElementById("savePriceBtn").addEventListener("click", async () => {
    const val = Number(document.getElementById("priceInput").value);
    if (!val || val <= 0) return alert("Enter a valid price.");
    await dbs[0].collection("settings").doc("general").set({ pricePerTicket: val }, { merge: true });
    alert("Ticket price updated.");
  });

  content.querySelectorAll(".copy-owner-link").forEach((btn) => {
    btn.addEventListener("click", () => {
      navigator.clipboard.writeText(ownerLink(btn.dataset.uid));
      btn.textContent = "Copied!";
      setTimeout(() => (btn.textContent = "Copy Link"), 1500);
    });
  });

  content.querySelectorAll(".toggle-owner").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const enabled = btn.dataset.enabled === "true";
      await dbs[0].collection("users").doc(btn.dataset.uid).update({ enabled: !enabled });
      renderStaffManagement();
    });
  });

  content.querySelectorAll(".delete-owner").forEach((btn) => {
    btn.addEventListener("click", () => confirmModal(
      "Remove Club Owner Access",
      "This revokes their login access. Their members' registration data stays intact and remains visible to you.",
      async () => {
        await dbs[0].collection("users").doc(btn.dataset.uid).update({ enabled: false, role: "owner" });
        renderStaffManagement();
      }
    ));
  });
}

/* ---- Member Section ---- */

let memberView = "live"; // or "bin"

async function renderMemberSection() {
  const content = document.getElementById("adminContent");
  content.innerHTML = `<div class="status-msg">Loading registrations…</div>`;
  try {
    const [owners] = await Promise.all([getAllOwners()]);
    allOwnersCache = owners;
    memberView = "live";
    drawMemberSectionShell();
    startMemberLiveListener();
  } catch (err) {
    content.innerHTML = errorBanner(err);
  }
}

function startMemberLiveListener() {
  clearLiveListeners();
  liveUnsubs = listenRegistrations({}, (rows, err) => {
    if (err) {
      document.getElementById("memberContent").innerHTML = errorBanner(err);
      return;
    }
    memberRowsCache = rows;
    drawMemberLiveTable();
  });
}

function drawMemberSectionShell() {
  const content = document.getElementById("adminContent");
  content.innerHTML = `
    <div class="btn-row" style="margin-top:0;">
      <button id="memberLiveBtn">Live Registrations</button>
      <button id="memberBinBtn" class="secondary">Master Recycle Bin</button>
    </div>
    <div id="memberContent"></div>
  `;
  document.getElementById("memberLiveBtn").addEventListener("click", () => {
    setActivePill("memberLiveBtn", "memberBinBtn");
    memberView = "live";
    startMemberLiveListener();
  });
  document.getElementById("memberBinBtn").addEventListener("click", async () => {
    setActivePill("memberBinBtn", "memberLiveBtn");
    memberView = "bin";
    clearLiveListeners();
    try {
      let binRows = await fetchRegistrations({ includeDeleted: true });
      binRows = await purgeExpiredBinEntries(binRows);
      drawMemberBinTable(binRows);
    } catch (err) {
      document.getElementById("memberContent").innerHTML = errorBanner(err);
    }
  });
  memberRowsCache = memberRowsCache || [];
  drawMemberLiveTable();
}

function ownerOptionsHtml(selected) {
  return `<option value="">All Club Owners</option>` + allOwnersCache.map((o) =>
    `<option value="${o.id}" ${o.id === selected ? "selected" : ""}>${escapeHtml(o.name)}</option>`
  ).join("");
}

function drawMemberLiveTable() {
  const content = document.getElementById("memberContent");
  const nameFilter = (document.getElementById("mf_name")?.value || "").toLowerCase();
  const ticketFilter = document.getElementById("mf_tickets")?.value || "";
  const ownerFilter = document.getElementById("mf_owner")?.value || "";

  let rows = memberRowsCache.filter((r) => {
    if (nameFilter && !r.name.toLowerCase().includes(nameFilter)) return false;
    if (ticketFilter && String(r.ticketCount) !== ticketFilter) return false;
    if (ownerFilter && r.ownerUid !== ownerFilter) return false;
    return true;
  });
  rows.sort((a, b) => (memberSortDir === "asc" ? a.token - b.token : b.token - a.token));

  const stats = calcStats(memberRowsCache);

  content.innerHTML = `
    <div class="stat-row">
      <div class="stat"><div class="num">${stats.count}</div><div class="lbl">Total Registrations</div></div>
      <div class="stat expected"><div class="num">${formatMoney(stats.expected)}</div><div class="lbl">Expected</div></div>
      <div class="stat collected"><div class="num">${formatMoney(stats.collected)}</div><div class="lbl">Collected</div></div>
    </div>

    <div class="filter-bar">
      <div class="field"><label>Search Name</label><input id="mf_name" placeholder="Type a name…" value="${escapeHtml(nameFilter)}" /></div>
      <div class="field"><label>Ticket Count</label><input id="mf_tickets" type="number" min="1" value="${escapeHtml(ticketFilter)}" /></div>
      <div class="field"><label>Club Owner</label><select id="mf_owner">${ownerOptionsHtml(ownerFilter)}</select></div>
      <div class="field"><button class="secondary" id="mSortBtn">Sort: Token ${memberSortDir === "asc" ? "↑" : "↓"}</button></div>
      <div class="field"><button class="secondary" id="mClearFilters">Clear Filters</button></div>
    </div>

    <div class="table-toolbar">
      <div class="left">
        <button class="secondary" id="mExportBtn">Export CSV</button>
        <button class="danger" id="mCleanAllBtn">Clean All Data</button>
        <button class="danger" id="mBulkDeleteBtn" disabled>Delete Selected</button>
      </div>
    </div>

    ${renderTable(rows, { checkboxes: true, statusToggle: true, deleteBtn: true, ownerCol: true })}
  `;

  ["mf_name", "mf_tickets", "mf_owner"].forEach((id) =>
    document.getElementById(id).addEventListener("input", drawMemberLiveTable)
  );
  document.getElementById("mClearFilters").addEventListener("click", () => {
    document.getElementById("mf_name").value = "";
    document.getElementById("mf_tickets").value = "";
    document.getElementById("mf_owner").value = "";
    drawMemberLiveTable();
  });
  document.getElementById("mSortBtn").addEventListener("click", () => {
    memberSortDir = memberSortDir === "asc" ? "desc" : "asc";
    drawMemberLiveTable();
  });
  document.getElementById("mExportBtn").addEventListener("click", () => exportToCSV(rows, "all-registrations.csv"));
  document.getElementById("mCleanAllBtn").addEventListener("click", () => confirmModal(
    "Clean All Data",
    "This permanently deletes ALL live registrations across every club (make sure the CSV is exported first). This cannot be undone.",
    async () => {
      for (const r of memberRowsCache) await regDocRef(r).delete();
    }
  ));

  wireTableRowActions(rows, {
    onStatusToggle: async (reg, newStatus) => {
      await regDocRef(reg).update({ status: newStatus });
      reg.status = newStatus;
      drawMemberLiveTable();
    },
    onDelete: async (reg) => {
      await regDocRef(reg).update({ deleted: true, deletedAt: firebase.firestore.FieldValue.serverTimestamp() });
      memberRowsCache = memberRowsCache.filter((r) => r.id !== reg.id);
      drawMemberLiveTable();
    },
    onSelectionChange: (selected) => {
      document.getElementById("mBulkDeleteBtn").disabled = selected.length === 0;
      document.getElementById("mBulkDeleteBtn").onclick = () => confirmModal(
        "Delete Selected",
        `Move ${selected.length} selected entr${selected.length === 1 ? "y" : "ies"} to the recycle bin?`,
        async () => {
          for (const reg of selected) {
            await regDocRef(reg).update({ deleted: true, deletedAt: firebase.firestore.FieldValue.serverTimestamp() });
          }
        }
      );
    },
  });
}

function drawMemberBinTable(allBinRows) {
  const content = document.getElementById("memberContent");
  const ownerFilter = document.getElementById("bf_owner")?.value || "";
  const rows = allBinRows.filter((r) => !ownerFilter || r.ownerUid === ownerFilter);

  content.innerHTML = `
    <p class="hint">Entries auto-delete after 15 days. As main admin, you can permanently delete or restore.</p>
    <div class="filter-bar">
      <div class="field"><label>Club Owner</label><select id="bf_owner">${ownerOptionsHtml(ownerFilter)}</select></div>
    </div>
    <div class="table-toolbar">
      <div class="left">
        <button id="binRestoreSelectedBtn" disabled>Restore Selected</button>
        <button class="danger" id="binDeleteSelectedBtn" disabled>Delete Selected Permanently</button>
        <button class="danger" id="binDeleteAllBtn">Delete All Permanently</button>
      </div>
    </div>
    ${renderTable(rows, { checkboxes: true, statusToggle: false, deleteBtn: false, restoreBtn: true, permanentDeleteBtn: true, ownerCol: true })}
  `;

  document.getElementById("bf_owner").addEventListener("change", () => drawMemberBinTable(allBinRows));

  document.getElementById("binDeleteAllBtn").addEventListener("click", () => confirmModal(
    "Delete All Permanently",
    `Permanently delete all ${rows.length} entries shown? This cannot be undone.`,
    async () => {
      for (const r of rows) await regDocRef(r).delete();
      const fresh = await fetchRegistrations({ includeDeleted: true });
      drawMemberBinTable(fresh);
    }
  ));

  wireTableRowActions(rows, {
    onRestore: async (reg) => {
      await regDocRef(reg).update({ deleted: false, deletedAt: firebase.firestore.FieldValue.delete() });
      const fresh = await fetchRegistrations({ includeDeleted: true });
      drawMemberBinTable(fresh);
    },
    onPermanentDelete: async (reg) => confirmModal(
      "Delete Permanently",
      `Permanently delete ${reg.name}'s entry? This cannot be undone.`,
      async () => {
        await regDocRef(reg).delete();
        const fresh = await fetchRegistrations({ includeDeleted: true });
        drawMemberBinTable(fresh);
      }
    ),
    onSelectionChange: (selected) => {
      document.getElementById("binRestoreSelectedBtn").disabled = selected.length === 0;
      document.getElementById("binDeleteSelectedBtn").disabled = selected.length === 0;
      document.getElementById("binRestoreSelectedBtn").onclick = async () => {
        for (const reg of selected) {
          await regDocRef(reg).update({ deleted: false, deletedAt: firebase.firestore.FieldValue.delete() });
        }
        const fresh = await fetchRegistrations({ includeDeleted: true });
        drawMemberBinTable(fresh);
      };
      document.getElementById("binDeleteSelectedBtn").onclick = () => confirmModal(
        "Delete Selected Permanently",
        `Permanently delete ${selected.length} selected entr${selected.length === 1 ? "y" : "ies"}? This cannot be undone.`,
        async () => {
          for (const reg of selected) await regDocRef(reg).delete();
          const fresh = await fetchRegistrations({ includeDeleted: true });
          drawMemberBinTable(fresh);
        }
      );
    },
  });
}

/* ============================================================
   SHARED: table rendering, row actions, confirm modal
   ============================================================ */

function renderTable(rows, opts) {
  if (rows.length === 0) return `<div class="empty-state">No registrations to show.</div>`;
  const cols = [];
  if (opts.checkboxes) cols.push(`<th><input type="checkbox" id="selectAllChk" /></th>`);
  cols.push(`<th>Token</th><th>Name</th><th>Phone</th><th>Tickets</th><th>Amount</th>`);
  if (opts.ownerCol) cols.push(`<th>Club Owner</th>`);
  if (opts.statusToggle) cols.push(`<th>Status</th>`);
  cols.push(`<th>Actions</th>`);

  const body = rows.map((r) => {
    const cells = [];
    if (opts.checkboxes) cells.push(`<td data-label=""><input type="checkbox" class="rowChk" data-id="${r.id}" data-dbindex="${r.dbIndex}" /></td>`);
    cells.push(`<td data-label="Token"><strong>${r.token}</strong></td>`);
    cells.push(`<td data-label="Name">${escapeHtml(r.name)}</td>`);
    cells.push(`<td data-label="Phone">${escapeHtml(r.phone || "")}</td>`);
    cells.push(`<td data-label="Tickets">${r.ticketCount}</td>`);
    cells.push(`<td data-label="Amount">${formatMoney(r.amount)}</td>`);
    if (opts.ownerCol) cells.push(`<td data-label="Club Owner">${escapeHtml(r.ownerName)}</td>`);
    if (opts.statusToggle) cells.push(`<td data-label="Status"><span class="badge ${r.status === "given" ? "given" : "pending"} statusChip" data-id="${r.id}" data-dbindex="${r.dbIndex}" style="cursor:pointer;">${r.status === "given" ? "Given" : "Pending"}</span></td>`);
    const actions = [];
    if (opts.deleteBtn) actions.push(`<button class="ghost deleteBtn" data-id="${r.id}" data-dbindex="${r.dbIndex}">Delete</button>`);
    if (opts.restoreBtn) actions.push(`<button class="ghost restoreBtn" data-id="${r.id}" data-dbindex="${r.dbIndex}">Restore</button>`);
    if (opts.permanentDeleteBtn) actions.push(`<button class="ghost permDeleteBtn" data-id="${r.id}" data-dbindex="${r.dbIndex}" style="color:var(--danger);">Delete Permanently</button>`);
    cells.push(`<td data-label="Actions">${actions.join(" ")}</td>`);
    return `<tr>${cells.join("")}</tr>`;
  }).join("");

  return `<table><thead><tr>${cols.join("")}</tr></thead><tbody>${body}</tbody></table>`;
}

function findRow(rows, id, dbIndex) {
  return rows.find((r) => r.id === id && r.dbIndex === Number(dbIndex));
}

function wireTableRowActions(rows, handlers) {
  const container = document;

  if (handlers.onStatusToggle) {
    container.querySelectorAll(".statusChip").forEach((el) => {
      el.addEventListener("click", () => {
        const reg = findRow(rows, el.dataset.id, el.dataset.dbindex);
        const newStatus = reg.status === "given" ? "pending" : "given";
        handlers.onStatusToggle(reg, newStatus);
      });
    });
  }

  container.querySelectorAll(".deleteBtn").forEach((el) => {
    el.addEventListener("click", () => {
      const reg = findRow(rows, el.dataset.id, el.dataset.dbindex);
      confirmModal("Delete Entry", `Move ${reg.name}'s entry to the recycle bin?`, () => handlers.onDelete(reg));
    });
  });

  container.querySelectorAll(".restoreBtn").forEach((el) => {
    el.addEventListener("click", () => {
      const reg = findRow(rows, el.dataset.id, el.dataset.dbindex);
      handlers.onRestore(reg);
    });
  });

  container.querySelectorAll(".permDeleteBtn").forEach((el) => {
    el.addEventListener("click", () => {
      const reg = findRow(rows, el.dataset.id, el.dataset.dbindex);
      handlers.onPermanentDelete(reg);
    });
  });

  const selectAll = document.getElementById("selectAllChk");
  const rowChks = () => Array.from(document.querySelectorAll(".rowChk"));

  function getSelected() {
    return rowChks().filter((c) => c.checked).map((c) => findRow(rows, c.dataset.id, c.dataset.dbindex));
  }

  rowChks().forEach((chk) => {
    chk.addEventListener("change", () => handlers.onSelectionChange(getSelected()));
  });

  if (selectAll) {
    selectAll.addEventListener("change", () => {
      rowChks().forEach((c) => (c.checked = selectAll.checked));
      handlers.onSelectionChange(getSelected());
    });
  }
}

function confirmModal(title, message, onConfirm) {
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal">
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(message)}</p>
      <div class="btn-row">
        <button class="secondary" id="modalCancel">Cancel</button>
        <button class="danger" id="modalOk">OK</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);
  document.getElementById("modalCancel").addEventListener("click", () => backdrop.remove());
  document.getElementById("modalOk").addEventListener("click", async () => {
    backdrop.remove();
    await onConfirm();
  });
}

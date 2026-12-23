import { auth } from "./firebase-config.js";

import {
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

import {
  getMyListings,
  updateBookListing,
  deleteBookListing
} from "./database.js";

// ======================================================
// BOOKSWAP GM - SELLER DASHBOARD
// ======================================================

let currentUser = null;
let myListings = [];
let activeFilter = "all";
let loading = false;
let renderVersion = 0;

const PROFILE_ID = "profileContent";
const DASHBOARD_ID = "sellerDashboard";


// ======================================================
// HELPERS
// ======================================================

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function formatPrice(price) {
  return `D${Number(price || 0).toLocaleString("en-GM")}`;
}

function getImage(book) {
  if (Array.isArray(book.images) && book.images.length) {
    return book.images[0] || "";
  }

  return book.image || "";
}

function getSafeImage(url, title) {
  if (
    typeof url !== "string" ||
    !/^https:\/\//i.test(url)
  ) {
    return `<div class="sd-image-placeholder">📚</div>`;
  }

  return `
    <img
      src="${escapeHTML(url)}"
      alt="${escapeHTML(title)}"
      loading="lazy"
    >
  `;
}

function showMessage(message, type = "success") {
  let toast = document.getElementById("toast");

  if (!toast) {
    toast = document.createElement("div");
    toast.id = "toast";
    toast.className = "toast";
    document.body.appendChild(toast);
  }

  toast.textContent = message;
  toast.style.display = "block";

  toast.classList.toggle("error", type === "error");

  clearTimeout(showMessage.timer);

  showMessage.timer = setTimeout(() => {
    toast.style.display = "none";
  }, 3500);
}


// ======================================================
// DASHBOARD STYLES
// ======================================================

function installStyles() {
  if (document.getElementById("sellerDashboardStyles")) return;

  const style = document.createElement("style");

  style.id = "sellerDashboardStyles";

  style.textContent = `
    .sd-dashboard {
      width: 100%;
      margin: 35px 0;
      color: #172033;
    }

    .sd-heading {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 15px;
      flex-wrap: wrap;
      margin-bottom: 22px;
    }

    .sd-heading h2 {
      font-size: 25px;
      margin: 5px 0;
    }

    .sd-heading p {
      color: #718096;
      margin: 0;
      font-size: 14px;
    }

    .sd-eyebrow {
      color: #2563eb;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1.5px;
    }

    .sd-refresh {
      border: 1px solid #dce4f0;
      background: white;
      color: #1749d2;
      border-radius: 10px;
      padding: 11px 15px;
      font-weight: 700;
      cursor: pointer;
    }

    .sd-stats {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 13px;
      margin-bottom: 27px;
    }

    .sd-stat {
      background: #fff;
      border: 1px solid #e7edf5;
      border-radius: 15px;
      padding: 19px;
      box-shadow: 0 5px 18px rgba(20, 45, 90, .035);
    }

    .sd-stat span {
      display: block;
      color: #718096;
      font-size: 12px;
      margin-bottom: 9px;
    }

    .sd-stat strong {
      display: block;
      font-size: 28px;
      color: #172033;
    }

    .sd-stat.active strong {
      color: #159568;
    }

    .sd-stat.sold strong {
      color: #64748b;
    }

    .sd-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 18px;
    }

    .sd-filters {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }

    .sd-filter {
      background: white;
      border: 1px solid #e1e8f0;
      border-radius: 30px;
      padding: 9px 15px;
      color: #64748b;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }

    .sd-filter.selected {
      color: white;
      background: #1749d2;
      border-color: #1749d2;
    }

    .sd-listings {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }

    .sd-card {
      display: flex;
      gap: 14px;
      min-width: 0;
      background: white;
      border: 1px solid #e7edf5;
      border-radius: 15px;
      padding: 13px;
      box-shadow: 0 5px 18px rgba(20, 45, 90, .035);
    }

    .sd-card-image {
      width: 105px;
      min-width: 105px;
      height: 125px;
      border-radius: 11px;
      overflow: hidden;
      background: #eef3fc;
    }

    .sd-card-image img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .sd-image-placeholder {
      width: 100%;
      height: 100%;
      min-height: 100px;
      display: grid;
      place-items: center;
      background: #eef3fc;
      font-size: 35px;
    }

    .sd-card-body {
      flex: 1;
      min-width: 0;
    }

    .sd-card-body h3 {
      font-size: 15px;
      line-height: 1.4;
      margin: 7px 0;
      overflow-wrap: anywhere;
    }

    .sd-subject {
      color: #718096;
      font-size: 12px;
      margin: 0;
    }

    .sd-price {
      color: #1749d2;
      font-size: 18px;
      font-weight: 900;
      margin: 9px 0;
    }

    .sd-status {
      display: inline-flex;
      align-items: center;
      border-radius: 20px;
      padding: 5px 10px;
      font-size: 10px;
      font-weight: 800;
    }

    .sd-status.active {
      background: #e7f8ef;
      color: #138454;
    }

    .sd-status.sold {
      background: #edf0f5;
      color: #64748b;
    }

    .sd-card-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin-top: 12px;
    }

    .sd-action {
      border: 1px solid #dce4f0;
      background: white;
      border-radius: 8px;
      padding: 7px 10px;
      color: #334155;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }

    .sd-action.primary {
      background: #1749d2;
      color: white;
      border-color: #1749d2;
    }

    .sd-action.danger {
      color: #dc3545;
    }

    .sd-empty {
      background: white;
      border: 1px dashed #ccd7e6;
      border-radius: 15px;
      padding: 40px 20px;
      text-align: center;
      grid-column: 1 / -1;
    }

    .sd-empty span {
      display: block;
      font-size: 36px;
      margin-bottom: 12px;
    }

    .sd-empty h3 {
      margin: 0 0 8px;
    }

    .sd-empty p {
      color: #718096;
      font-size: 13px;
    }

    .sd-seller-note {
      background: #eff5ff;
      border: 1px solid #dbe8ff;
      border-radius: 12px;
      padding: 15px;
      margin-top: 23px;
      color: #36527e;
      font-size: 12px;
      line-height: 1.6;
    }

    .sd-modal {
      width: min(520px, calc(100% - 28px));
      border: 0;
      border-radius: 18px;
      padding: 25px;
      box-shadow: 0 20px 70px rgba(0,0,0,.22);
    }

    .sd-modal::backdrop {
      background: rgba(10, 20, 40, .58);
    }

    .sd-modal h2 {
      margin: 0 0 8px;
    }

    .sd-modal p {
      color: #718096;
      font-size: 13px;
    }

    .sd-edit-form {
      display: grid;
      gap: 11px;
      margin-top: 18px;
    }

    .sd-edit-form label {
      font-size: 12px;
      font-weight: 700;
    }

    .sd-edit-form input,
    .sd-edit-form textarea,
    .sd-edit-form select {
      width: 100%;
      border: 1px solid #dce4f0;
      border-radius: 9px;
      padding: 12px;
      font: inherit;
      box-sizing: border-box;
      background: white;
    }

    .sd-edit-form textarea {
      min-height: 95px;
      resize: vertical;
    }

    .sd-modal-actions {
      display: flex;
      gap: 10px;
      margin-top: 12px;
    }

    .sd-modal-actions button {
      flex: 1;
      border: 0;
      border-radius: 9px;
      padding: 12px;
      font-weight: 800;
      cursor: pointer;
    }

    .sd-save {
      background: #1749d2;
      color: white;
    }

    .sd-cancel {
      background: #edf1f7;
      color: #334155;
    }

    .sd-loading {
      padding: 25px;
      text-align: center;
      color: #718096;
      grid-column: 1 / -1;
    }

    @media (max-width: 700px) {
      .sd-stats {
        gap: 8px;
      }

      .sd-stat {
        padding: 13px;
      }

      .sd-stat strong {
        font-size: 23px;
      }

      .sd-stat span {
        font-size: 10px;
      }

      .sd-listings {
        grid-template-columns: 1fr;
      }

      .sd-card-image {
        width: 90px;
        min-width: 90px;
        height: 115px;
      }

      .sd-heading h2 {
        font-size: 22px;
      }
    }

    @media (max-width: 370px) {
      .sd-card {
        gap: 9px;
        padding: 9px;
      }

      .sd-card-image {
        width: 75px;
        min-width: 75px;
        height: 100px;
      }

      .sd-action {
        padding: 6px 8px;
      }
    }
  `;

  document.head.appendChild(style);
}


// ======================================================
// DASHBOARD HTML
// ======================================================

function createDashboard() {
  const existing = document.getElementById(DASHBOARD_ID);

  if (existing) return existing;

  const dashboard = document.createElement("section");

  dashboard.id = DASHBOARD_ID;
  dashboard.className = "sd-dashboard";

  dashboard.innerHTML = `
    <div class="sd-heading">
      <div>
        <span class="sd-eyebrow">SELLER CENTRE</span>
        <h2>My Seller Dashboard</h2>
        <p>Manage your textbook listings and sales.</p>
      </div>

      <button class="sd-refresh" data-sd-action="refresh">
        ↻ Refresh
      </button>
    </div>

    <div class="sd-stats">
      <div class="sd-stat">
        <span>Total listings</span>
        <strong id="sdTotal">0</strong>
      </div>

      <div class="sd-stat active">
        <span>Active listings</span>
        <strong id="sdActive">0</strong>
      </div>

      <div class="sd-stat sold">
        <span>Books sold</span>
        <strong id="sdSold">0</strong>
      </div>
    </div>

    <div class="sd-toolbar">
      <div class="sd-filters">
        <button class="sd-filter selected" data-sd-filter="all">
          All books
        </button>

        <button class="sd-filter" data-sd-filter="active">
          Active
        </button>

        <button class="sd-filter" data-sd-filter="sold">
          Sold
        </button>
      </div>
    </div>

    <div id="sdListings" class="sd-listings">
      <div class="sd-loading">Loading your listings...</div>
    </div>

    <div class="sd-seller-note">
      <strong>Seller tip:</strong>
      Keep your book descriptions and prices accurate. When a buyer pays,
      BookSwap GM will verify the Wave payment and update the listing status.
      You do not need to mark a book as sold yourself.
    </div>

    <dialog id="sdEditDialog" class="sd-modal">
      <h2>Edit textbook</h2>
      <p>Update the information displayed to buyers.</p>

      <form id="sdEditForm" class="sd-edit-form">
        <input type="hidden" id="sdEditBookId">

        <label for="sdEditTitle">Book title</label>
        <input id="sdEditTitle" maxlength="120" required>

        <label for="sdEditSubject">Subject</label>
        <input id="sdEditSubject" maxlength="60" required>

        <label for="sdEditDescription">Description</label>
        <textarea id="sdEditDescription" maxlength="1000"></textarea>

        <label for="sdEditPrice">Selling price (GMD)</label>
        <input id="sdEditPrice" type="number" min="1" max="100000" required>

        <label for="sdEditCondition">Condition</label>
        <select id="sdEditCondition" required>
          <option value="New">New</option>
          <option value="Good">Good</option>
          <option value="Used">Used</option>
        </select>

        <label for="sdEditLevel">Education level</label>
        <select id="sdEditLevel" required>
          <option value="Primary">Primary</option>
          <option value="Junior Secondary">Junior Secondary</option>
          <option value="Senior Secondary">Senior Secondary</option>
          <option value="University">University</option>
        </select>

        <label for="sdEditLocation">Location</label>
        <input id="sdEditLocation" maxlength="100" required>

        <div class="sd-modal-actions">
          <button type="button" class="sd-cancel" data-sd-action="close-edit">
            Cancel
          </button>

          <button type="submit" class="sd-save">
            Save changes
          </button>
        </div>
      </form>
    </dialog>
  `;

  return dashboard;
}


// ======================================================
// UPDATE DASHBOARD STATISTICS
// ======================================================

function renderStatistics() {
  const total = myListings.length;

  const active = myListings.filter(
    book => book.status === "active"
  ).length;

  const sold = myListings.filter(
    book => book.status === "sold"
  ).length;

  document.getElementById("sdTotal").textContent = total;
  document.getElementById("sdActive").textContent = active;
  document.getElementById("sdSold").textContent = sold;
}


// ======================================================
// RENDER LISTINGS
// ======================================================

function renderListings() {
  const container = document.getElementById("sdListings");

  if (!container) return;

  const filtered = myListings.filter(book => {
    if (activeFilter === "active") {
      return book.status === "active";
    }

    if (activeFilter === "sold") {
      return book.status === "sold";
    }

    return true;
  });

  document.querySelectorAll("[data-sd-filter]").forEach(button => {
    button.classList.toggle(
      "selected",
      button.dataset.sdFilter === activeFilter
    );
  });

  if (!filtered.length) {
    const message = activeFilter === "sold"
      ? "You have no sold books yet."
      : activeFilter === "active"
        ? "You have no active listings."
        : "You have not published any textbooks yet.";

    container.innerHTML = `
      <div class="sd-empty">
        <span>📚</span>
        <h3>No textbooks to display</h3>
        <p>${escapeHTML(message)}</p>
      </div>
    `;

    return;
  }

  container.innerHTML = filtered.map(book => {
    const status = book.status === "sold" ? "sold" : "active";

    return `
      <article class="sd-card">

        <div class="sd-card-image">
          ${getSafeImage(getImage(book), book.title)}
        </div>

        <div class="sd-card-body">

          <p class="sd-subject">
            ${escapeHTML(book.subject || "Textbook")}
          </p>

          <h3>${escapeHTML(book.title || "Untitled textbook")}</h3>

          <p class="sd-price">
            ${formatPrice(book.price)}
          </p>

          <span class="sd-status ${status}">
            ${status === "active" ? "● Active" : "✓ Sold"}
          </span>

          <div class="sd-card-actions">

            <button
              class="sd-action primary"
              data-sd-action="edit"
              data-book-id="${escapeHTML(book.id)}"
            >
              Edit
            </button>

            <button
              class="sd-action danger"
              data-sd-action="delete"
              data-book-id="${escapeHTML(book.id)}"
            >
              Delete
            </button>

          </div>

        </div>

      </article>
    `;
  }).join("");
}


// ======================================================
// LOAD SELLER LISTINGS
// ======================================================

async function loadSellerListings() {
  if (!currentUser || loading) return;

  loading = true;

  const container = document.getElementById("sdListings");

  if (container) {
    container.innerHTML = `
      <div class="sd-loading">Loading your textbooks...</div>
    `;
  }

  const thisRender = ++renderVersion;

  try {
    const results = await getMyListings(currentUser.uid);

    if (thisRender !== renderVersion) return;

    myListings = results.filter(book =>
      book.sellerId === currentUser.uid
    );

    renderStatistics();
    renderListings();

  } catch (error) {
    console.error("Seller dashboard loading error:", error);

    if (container) {
      container.innerHTML = `
        <div class="sd-empty">
          <span>⚠️</span>
          <h3>Unable to load your listings</h3>
          <p>${escapeHTML(error.message || "Please try again.")}</p>

          <button class="sd-refresh" data-sd-action="refresh">
            Try again
          </button>
        </div>
      `;
    }

  } finally {
    loading = false;
  }
}


// ======================================================
// OPEN EDIT DIALOG
// ======================================================

function openEditDialog(bookId) {
  const book = myListings.find(item => item.id === bookId);

  if (!book) {
    showMessage("This listing could not be found.", "error");
    return;
  }

  document.getElementById("sdEditBookId").value = book.id;
  document.getElementById("sdEditTitle").value = book.title || "";
  document.getElementById("sdEditSubject").value = book.subject || "";
  document.getElementById("sdEditDescription").value = book.description || "";
  document.getElementById("sdEditPrice").value = book.price || "";
  document.getElementById("sdEditCondition").value = book.condition || "Good";
  document.getElementById("sdEditLevel").value = book.level || "Junior Secondary";
  document.getElementById("sdEditLocation").value = book.location || "";

  const dialog = document.getElementById("sdEditDialog");

  if (dialog && !dialog.open) {
    dialog.showModal();
  }
}


// ======================================================
// SAVE EDITED LISTING
// ======================================================

async function saveEditedListing(event) {
  event.preventDefault();

  const bookId = document.getElementById("sdEditBookId").value;

  const price = Number(
    document.getElementById("sdEditPrice").value
  );

  if (!Number.isFinite(price) || price < 1 || price > 100000) {
    showMessage("Enter a valid price between D1 and D100,000.", "error");
    return;
  }

  const changes = {
    title: document.getElementById("sdEditTitle").value.trim(),
    subject: document.getElementById("sdEditSubject").value.trim(),
    description: document.getElementById("sdEditDescription").value.trim(),
    price,
    condition: document.getElementById("sdEditCondition").value,
    level: document.getElementById("sdEditLevel").value,
    location: document.getElementById("sdEditLocation").value.trim()
  };

  if (!changes.title || !changes.subject || !changes.location) {
    showMessage("Please complete all required fields.", "error");
    return;
  }

  const saveButton = document.querySelector("#sdEditForm .sd-save");

  saveButton.disabled = true;
  saveButton.textContent = "Saving...";

  try {
    await updateBookListing(
      bookId,
      currentUser.uid,
      changes
    );

    document.getElementById("sdEditDialog").close();

    showMessage("Your textbook listing has been updated.");

    await loadSellerListings();

  } catch (error) {
    console.error("Listing update error:", error);
    showMessage(error.message || "Unable to update listing.", "error");

  } finally {
    saveButton.disabled = false;
    saveButton.textContent = "Save changes";
  }
}


// ======================================================
// DELETE LISTING
// ======================================================

async function removeListing(bookId) {
  const book = myListings.find(item => item.id === bookId);

  if (!book) return;

  if (!window.confirm(
    `Delete "${book.title}" permanently? This cannot be undone.`
  )) {
    return;
  }

  try {
    await deleteBookListing(
      bookId,
      currentUser.uid
    );

    showMessage("Your textbook listing has been deleted.");

    await loadSellerListings();

  } catch (error) {
    console.error("Listing deletion error:", error);
    showMessage(error.message || "Unable to delete listing.", "error");
  }
}


// ======================================================
// DASHBOARD ACTIONS
// ======================================================

document.addEventListener("click", async event => {
  const filterButton = event.target.closest("[data-sd-filter]");

  if (filterButton) {
    activeFilter = filterButton.dataset.sdFilter;
    renderListings();
    return;
  }

  const actionButton = event.target.closest("[data-sd-action]");

  if (!actionButton) return;

  const action = actionButton.dataset.sdAction;
  const bookId = actionButton.dataset.bookId;

  if (action === "refresh") {
    await loadSellerListings();
  }

  if (action === "edit") {
    openEditDialog(bookId);
  }

  if (action === "delete") {
    await removeListing(bookId);
  }

  if (action === "close-edit") {
    document.getElementById("sdEditDialog")?.close();
  }
});


// ======================================================
// EDIT FORM EVENT
// ======================================================

document.addEventListener("submit", event => {
  if (event.target.id === "sdEditForm") {
    saveEditedListing(event);
  }
});


// ======================================================
// ATTACH DASHBOARD TO EXISTING PROFILE
// ======================================================

function attachDashboard() {
  const profile = document.getElementById(PROFILE_ID);

  if (!profile || !currentUser) return;

  if (document.getElementById(DASHBOARD_ID)) return;

  installStyles();

  const dashboard = createDashboard();

  profile.appendChild(dashboard);

  activeFilter = "all";

  loadSellerListings();
}


// ======================================================
// WATCH PROFILE CONTENT
// ======================================================

function observeProfile() {
  const profile = document.getElementById(PROFILE_ID);

  if (!profile) return;

  const observer = new MutationObserver(() => {
    if (!currentUser) return;

    if (
      document.getElementById("profilePage")?.classList.contains("active")
    ) {
      attachDashboard();
    }
  });

  observer.observe(profile, {
    childList: true,
    subtree: false
  });

  window.addEventListener("bookswapAuthChanged", event => {
    currentUser = event.detail.user || null;

    if (currentUser) {
      attachDashboard();
    }
  });

  onAuthStateChanged(auth, user => {
    currentUser = user;

    if (user) {
      attachDashboard();
    }
  });
}


// ======================================================
// START
// ======================================================

function startSellerDashboard() {
  installStyles();
  observeProfile();
}

startSellerDashboard();
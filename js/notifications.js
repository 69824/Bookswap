
import {
  getUserNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  getBuyerOrders
} from "./database.js";

// ======================================================
// BOOKSWAP GM - NOTIFICATION CENTRE
// Supports buyers and sellers
// ======================================================

let currentUser = null;
let notifications = [];
let unreadCount = 0;
let loading = false;
let panelOpen = false;

const button = document.getElementById("notificationBtn");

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

function formatNotificationDate(value) {
  if (!value) return "";

  const date = typeof value.toDate === "function"
    ? value.toDate()
    : new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleString("en-GM", {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function getNotificationIcon(type) {
  const icons = {
    payment_verified: "✓",
    payment_rejected: "!",
    book_sold: "📚",
    fulfilment_update: "📦",
    payout_paid: "💰"
  };

  return icons[type] || "🔔";
}

// ======================================================
// ADD NOTIFICATION INTERFACE STYLES
// ======================================================

function addNotificationStyles() {
  if (document.getElementById("bookswapNotificationStyles")) return;

  const style = document.createElement("style");

  style.id = "bookswapNotificationStyles";

  style.textContent = `
    #notificationBtn {
      position: relative;
    }

    .notification-count {
      position: absolute;
      top: -5px;
      right: -5px;
      min-width: 19px;
      height: 19px;
      padding: 0 5px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #e53935;
      color: #fff;
      border: 2px solid #fff;
      border-radius: 20px;
      font-size: 10px;
      font-weight: 800;
      line-height: 1;
    }

    .notification-panel {
      position: fixed;
      top: 78px;
      right: 20px;
      width: min(390px, calc(100vw - 24px));
      max-height: min(580px, calc(100vh - 105px));
      background: #fff;
      border: 1px solid #e7eaf0;
      border-radius: 16px;
      box-shadow: 0 15px 45px rgba(20, 35, 70, .18);
      z-index: 9999;
      display: none;
      flex-direction: column;
      overflow: hidden;
    }

    .notification-panel.open {
      display: flex;
    }

    .notification-header {
      padding: 18px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #edf0f5;
      gap: 12px;
    }

    .notification-header h3 {
      margin: 0;
      color: #17233d;
      font-size: 17px;
    }

    .notification-header small {
      display: block;
      color: #758096;
      margin-top: 4px;
    }

    .notification-mark-all {
      border: 0;
      background: transparent;
      color: #1749d2;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
    }

    .notification-list {
      overflow-y: auto;
      padding: 6px 0;
    }

    .notification-item {
      width: 100%;
      padding: 15px 17px;
      display: flex;
      align-items: flex-start;
      gap: 12px;
      text-align: left;
      background: #fff;
      border: 0;
      border-bottom: 1px solid #f0f2f6;
      cursor: pointer;
      transition: background .2s;
    }

    .notification-item:hover {
      background: #f7f9ff;
    }

    .notification-item.unread {
      background: #f0f5ff;
    }

    .notification-item.unread:hover {
      background: #e8f0ff;
    }

    .notification-icon {
      flex: 0 0 38px;
      width: 38px;
      height: 38px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      background: #e8efff;
      color: #1749d2;
      font-size: 17px;
      font-weight: 800;
    }

    .notification-content {
      flex: 1;
      min-width: 0;
    }

    .notification-content strong {
      display: block;
      color: #17233d;
      font-size: 13px;
      margin-bottom: 5px;
    }

    .notification-content p {
      color: #657087;
      font-size: 12px;
      line-height: 1.5;
      margin: 0 0 7px;
      overflow-wrap: anywhere;
    }

    .notification-content small {
      color: #929bad;
      font-size: 10px;
    }

    .notification-unread-dot {
      width: 8px;
      height: 8px;
      margin-top: 6px;
      flex: 0 0 8px;
      border-radius: 50%;
      background: #1749d2;
    }

    .notification-empty {
      padding: 45px 20px;
      text-align: center;
      color: #758096;
    }

    .notification-empty span {
      display: block;
      font-size: 35px;
      margin-bottom: 12px;
    }

    .notification-empty strong {
      display: block;
      color: #17233d;
      margin-bottom: 6px;
    }

    .notification-empty p {
      font-size: 13px;
      line-height: 1.5;
      margin: 0;
    }

    .notification-loading,
    .notification-error {
      padding: 30px 20px;
      text-align: center;
      color: #758096;
      font-size: 13px;
    }

    @media (max-width: 600px) {
      .notification-panel {
        top: 70px;
        right: 12px;
        width: calc(100vw - 24px);
        max-height: calc(100vh - 90px);
      }
    }
  `;

  document.head.appendChild(style);
}

// ======================================================
// CREATE PANEL
// ======================================================

function createNotificationPanel() {
  if (document.getElementById("notificationPanel")) return;

  const panel = document.createElement("div");

  panel.id = "notificationPanel";
  panel.className = "notification-panel";

  panel.innerHTML = `
    <div class="notification-header">

      <div>
        <h3>Notifications</h3>
        <small id="notificationSubtitle">Your latest updates</small>
      </div>

      <button
        type="button"
        class="notification-mark-all"
        id="markAllNotifications"
      >
        Mark all as read
      </button>

    </div>

    <div class="notification-list" id="notificationList">
      <div class="notification-loading">
        Loading notifications...
      </div>
    </div>
  `;

  document.body.appendChild(panel);
}

// ======================================================
// UPDATE BELL COUNTER
// ======================================================

function updateNotificationBadge() {
  if (!button) return;

  let badge = button.querySelector(".notification-count");

  if (unreadCount > 0) {
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "notification-count";
      button.appendChild(badge);
    }

    badge.textContent = unreadCount > 99
      ? "99+"
      : String(unreadCount);

    badge.style.display = "flex";
  } else if (badge) {
    badge.remove();
  }
}

// ======================================================
// RENDER NOTIFICATIONS
// ======================================================

function renderNotifications() {
  const list = document.getElementById("notificationList");
  const subtitle = document.getElementById("notificationSubtitle");

  if (!list) return;

  if (subtitle) {
    subtitle.textContent =
      `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}`;
  }

  if (!notifications.length) {
    list.innerHTML = `
      <div class="notification-empty">
        <span>🔔</span>
        <strong>You're all caught up!</strong>
        <p>New payment, order and account updates will appear here.</p>
      </div>
    `;
    return;
  }

  list.innerHTML = notifications.map(notification => `
    <button
      type="button"
      class="notification-item ${notification.read ? "" : "unread"}"
      data-notification-id="${escapeHTML(notification.id)}"
    >

      <span class="notification-icon">
        ${getNotificationIcon(notification.type)}
      </span>

      <span class="notification-content">

        <strong>${escapeHTML(notification.title || "BookSwap GM update")}</strong>

        <p>${escapeHTML(notification.message || "")}</p>

        <small>
          ${escapeHTML(formatNotificationDate(notification.createdAt))}
        </small>

      </span>

      ${
        notification.read
          ? ""
          : `<span class="notification-unread-dot"></span>`
      }

    </button>
  `).join("");
}

// ======================================================
// LOAD NOTIFICATIONS
// ======================================================

async function refreshNotifications() {
  if (!currentUser || loading) return;

  loading = true;

  const list = document.getElementById("notificationList");

  if (list && panelOpen) {
    list.innerHTML = `
      <div class="notification-loading">
        Loading your notifications...
      </div>
    `;
  }

  try {
    const [userNotifications, count] = await Promise.all([
      getUserNotifications(currentUser.uid),
      getUnreadNotificationCount(currentUser.uid)
    ]);

    if (!currentUser) return;

    notifications = Array.isArray(userNotifications)
      ? userNotifications
      : [];

    unreadCount = Number(count || 0);

    updateNotificationBadge();
    renderNotifications();

  } catch (error) {
    console.error("Notification loading error:", error);

    if (list && panelOpen) {
      list.innerHTML = `
        <div class="notification-error">
          Unable to load notifications. Please try again.
        </div>
      `;
    }

  } finally {
    loading = false;
  }
}

// ======================================================
// OPEN AND CLOSE PANEL
// ======================================================

function openNotificationPanel() {
  if (!currentUser) {
    const profileShortcut = document.getElementById("profileShortcut");

    if (profileShortcut) {
      profileShortcut.click();
    }

    return;
  }

  const panel = document.getElementById("notificationPanel");

  if (!panel) return;

  panelOpen = true;
  panel.classList.add("open");

  button?.setAttribute("aria-expanded", "true");

  refreshNotifications();
}

function closeNotificationPanel() {
  const panel = document.getElementById("notificationPanel");

  if (!panel) return;

  panelOpen = false;
  panel.classList.remove("open");

  button?.setAttribute("aria-expanded", "false");
}

function toggleNotificationPanel() {
  if (panelOpen) {
    closeNotificationPanel();
  } else {
    openNotificationPanel();
  }
}

// ======================================================
// MARK ALL AS READ
// ======================================================

async function markAllRead() {
  if (!currentUser || !unreadCount) return;

  const markButton = document.getElementById("markAllNotifications");

  if (markButton) {
    markButton.disabled = true;
    markButton.textContent = "Updating...";
  }

  try {
    await markAllNotificationsAsRead(currentUser.uid);

    notifications = notifications.map(notification => ({
      ...notification,
      read: true
    }));

    unreadCount = 0;

    updateNotificationBadge();
    renderNotifications();

  } catch (error) {
    console.error("Mark all notifications error:", error);
    alert("Unable to update notifications. Please try again.");

  } finally {
    if (markButton) {
      markButton.disabled = false;
      markButton.textContent = "Mark all as read";
    }
  }
}

// ======================================================
// WAIT FOR ELEMENT
// ======================================================

function waitForElement(selector, timeout = 10000) {
  return new Promise(resolve => {
    const started = Date.now();

    function check() {
      const element = document.querySelector(selector);

      if (element) {
        resolve(element);
        return;
      }

      if (Date.now() - started >= timeout) {
        resolve(null);
        return;
      }

      setTimeout(check, 200);
    }

    check();
  });
}

// ======================================================
// OPEN RELATED BUYER ORDER
// ======================================================

async function openBuyerOrder(orderId) {
  if (!currentUser) return;

  try {
    // Open the profile first.
    const profileButton = document.getElementById("profileShortcut");

    if (profileButton) {
      profileButton.click();
    }

    // Wait for the profile page to finish rendering.
    const ordersButton = await waitForElement("[data-view-orders]");

    if (!ordersButton) {
      alert("Your order history could not be opened. Please visit My Orders from your profile.");
      return;
    }

    ordersButton.click();

    // Wait for the order history to render.
    const orderButton = await waitForElement(
      `[data-reopen-order="${CSS.escape(orderId)}"]`
    );

    if (!orderButton) {
      alert("The related order could not be found in your order history.");
      return;
    }

    orderButton.click();

  } catch (error) {
    console.error("Opening notification order error:", error);
    alert("Unable to open this order. Please check My Orders.");
  }
}

// ======================================================
// OPEN NOTIFICATION
// ======================================================

async function openNotification(notificationId) {
  if (!currentUser) return;

  const notification = notifications.find(
    item => item.id === notificationId
  );

  if (!notification) return;

  try {
    if (!notification.read) {
      await markNotificationAsRead(
        currentUser.uid,
        notificationId
      );

      notification.read = true;

      unreadCount = Math.max(0, unreadCount - 1);

      updateNotificationBadge();
      renderNotifications();
    }

    closeNotificationPanel();

    // Buyers can open their own order directly.
    if (
      notification.orderId &&
      ["payment_verified", "payment_rejected", "fulfilment_update"].includes(notification.type)
    ) {
      await openBuyerOrder(notification.orderId);
      return;
    }

    // Seller notifications are shown without exposing buyer-only order data.
    if (
      notification.type === "book_sold" ||
      notification.type === "payout_paid"
    ) {
      const profileButton = document.getElementById("profileShortcut");

      if (profileButton) {
        profileButton.click();
      }

      if (typeof window.showToast === "function") {
        window.showToast(notification.message);
      }

      return;
    }

  } catch (error) {
    console.error("Opening notification error:", error);
    alert("Unable to open this notification.");
  }
}

// ======================================================
// AUTHENTICATION CHANGES
// ======================================================

window.addEventListener("bookswapAuthChanged", async event => {
  currentUser = event.detail?.user || null;

  notifications = [];
  unreadCount = 0;

  updateNotificationBadge();
  closeNotificationPanel();

  if (currentUser) {
    await refreshNotifications();
  }
});

// ======================================================
// EVENT HANDLERS
// ======================================================

// Capture the notification click before the old placeholder
// click handler in app.js can display its "no new notifications" message.
document.addEventListener("click", event => {
  const notificationButton = event.target.closest("#notificationBtn");

  if (notificationButton) {
    event.preventDefault();
    event.stopImmediatePropagation();

    toggleNotificationPanel();
    return;
  }

}, true);

// Close panel when clicking outside it.
document.addEventListener("click", event => {
  if (!panelOpen) return;

  const panel = document.getElementById("notificationPanel");

  if (
    panel &&
    !panel.contains(event.target) &&
    !button?.contains(event.target)
  ) {
    closeNotificationPanel();
  }
});

// Individual notification.
document.addEventListener("click", event => {
  const item = event.target.closest("[data-notification-id]");

  if (!item) return;

  openNotification(item.dataset.notificationId);
});

// Mark all as read.
document.addEventListener("click", event => {
  if (event.target.closest("#markAllNotifications")) {
    markAllRead();
  }
});

// ======================================================
// INITIALISE
// ======================================================

addNotificationStyles();
createNotificationPanel();

button?.setAttribute("aria-expanded", "false");
button?.setAttribute("aria-haspopup", "true");

// Refresh the badge periodically while the user is signed in.
setInterval(() => {
  if (currentUser && !panelOpen) {
    refreshNotifications();
  }
}, 30000);

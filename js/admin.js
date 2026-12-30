import { auth } from "./firebase-config.js";

import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

import {
  getPendingPaymentOrders,
  getAllOrders,
  verifyWavePayment,
  rejectWavePayment,
  getAllSellerPayouts,
  markSellerPayoutPaid,
  updateOrderFulfilment,
  FULFILMENT_STATUSES,
  getAdminDashboardStats,
  getAllSellerProfiles,
  getAllBuyerProfiles,
  getAllWaitingListRequests,
  updateWaitingListStatus
} from "./database.js";
import { renderAdminSupport } from "./support.js";

// ==========================================
// DOM ELEMENTS
// ==========================================

const loginSection = document.getElementById("loginSection");
const dashboardSection = document.getElementById("dashboardSection");
const accessDeniedSection = document.getElementById("accessDeniedSection");

const loginForm = document.getElementById("loginForm");
const loginBtn = document.getElementById("loginBtn");
const loginMessage = document.getElementById("loginMessage");

const logoutBtn = document.getElementById("logoutBtn");
const deniedSignOutBtn = document.getElementById("deniedSignOutBtn");

const refreshBtn = document.getElementById("refreshBtn");
const tableContent = document.getElementById("tableContent");

const adminEmail = document.getElementById("adminEmail");
const lastUpdated = document.getElementById("lastUpdated");
const accessDeniedMessage = document.getElementById("accessDeniedMessage");

// ==========================================
// APPLICATION STATE
// ==========================================

let currentAdmin = null;
let activeTab = "pending";

let pendingOrders = [];
let allOrders = [];
let allPayouts = [];

let marketplaceStats = {};
let allSellers = [];
let allBuyers = [];
let waitingListRequests = [];

let dashboardLoading = false;

// ==========================================
// GENERAL HELPERS
// ==========================================

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function formatMoney(value) {
  const amount = Number(value || 0);

  return "D" + amount.toLocaleString("en-GM", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function getDate(value) {
  if (!value) return "Not available";

  try {
    const date = value?.toDate
      ? value.toDate()
      : new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Not available";
    }

    return date.toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });

  } catch {
    return "Not available";
  }
}

function getBookTitle(order) {
  return (
    order.bookSnapshot?.title ||
    order.bookData?.title ||
    order.bookTitle ||
    order.title ||
    "Book listing"
  );
}

function getBuyerName(order) {
  return (
    order.buyerName ||
    order.buyerSnapshot?.fullName ||
    order.buyerSnapshot?.name ||
    order.buyerId ||
    "Unknown buyer"
  );
}

function getSellerName(order) {
  return (
    order.sellerName ||
    order.sellerSnapshot?.fullName ||
    order.sellerSnapshot?.name ||
    order.sellerId ||
    "Unknown seller"
  );
}

function getTransactionId(order) {
  return (
    order.waveTransactionId ||
    order.transactionId ||
    order.paymentReference ||
    "Not submitted"
  );
}

function getOrderId(order) {
  return order.id || order.orderId || "";
}

function getPhoneHTML(phone) {
  const number = String(phone || "").trim();

  if (!number) {
    return `<span class="subtext">Not provided</span>`;
  }

  const digits = number.replace(/[^\d]/g, "");

  const whatsappLink = digits
    ? `https://wa.me/${encodeURIComponent(digits)}`
    : "";

  return `
    <strong>${escapeHTML(number)}</strong>

    <div class="actions" style="margin-top:6px;">
      <a href="tel:${escapeHTML(number)}"
        class="btn btn-primary">
        Call
      </a>

      ${
        whatsappLink
          ? `
            <a href="${whatsappLink}"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-success">
              WhatsApp
            </a>
          `
          : ""
      }
    </div>
  `;
}

function getBuyerPhone(order) {
  return (
    order.buyerPhone ||
    order.buyerSnapshot?.phone ||
    ""
  );
}

function statusBadge(status) {
  const labels = {
    awaiting_payment: ["Awaiting payment", "status-pending"],
    payment_submitted: ["Payment submitted", "status-pending"],
    payment_verified: ["Verified", "status-success"],
    payment_rejected: ["Rejected", "status-rejected"],
    rejected: ["Rejected", "status-rejected"],
    pending: ["Pending", "status-pending"],
    approved: ["Approved", "status-success"],
    paid: ["Paid", "status-success"]
  };

  const [label, className] = labels[status] || [
    status || "Unknown",
    "status-neutral"
  ];

  return `
    <span class="status ${className}">
      ${escapeHTML(label)}
    </span>
  `;
}

// ==========================================
// RECEIPT CONFIRMATION HELPERS
// ==========================================

function hasConfirmedReceipt(order) {
  return (
    order?.receiptStatus === "confirmed" &&
    order?.receiptConfirmed === true
  );
}

function getReceiptStatus(order) {
  if (hasConfirmedReceipt(order)) {
    return `
      <span class="status status-success">
        Receipt confirmed
      </span>

      <span class="subtext">
        ${escapeHTML(getDate(order.receiptConfirmedAt))}
      </span>
    `;
  }

  return `
    <span class="status status-pending">
      Awaiting buyer confirmation
    </span>
  `;
}

function getOrderForPayout(payout) {
  const payoutOrderId = payout.orderId || payout.id;

  return allOrders.find(order =>
    getOrderId(order) === payoutOrderId
  ) || null;
}

function payoutCanBeRecorded(payout) {
  const order = getOrderForPayout(payout);

  return Boolean(
    payout.status === "pending" &&
    order &&
    order.status === "payment_verified" &&
    order.paymentStatus === "verified" &&
    hasConfirmedReceipt(order)
  );
}

// ==========================================
// FULFILMENT HELPERS
// ==========================================

function getFulfilmentStatus(order) {
  if (order.fulfilmentStatus) {
    return order.fulfilmentStatus;
  }

  if (
    order.status === "payment_verified" ||
    order.paymentStatus === "verified"
  ) {
    return "awaiting_fulfilment";
  }

  return "";
}

function getFulfilmentLabel(status) {
  const labels = {
    awaiting_fulfilment: "Awaiting fulfilment",
    ready_for_collection: "Ready for collection",
    dispatched: "Dispatched",
    completed: "Completed"
  };

  return labels[status] || "Not applicable";
}

function getFulfilmentOptions(currentStatus) {
  const currentIndex = FULFILMENT_STATUSES.indexOf(currentStatus);

  return FULFILMENT_STATUSES.map((status, index) => {
    const selected = status === currentStatus ? "selected" : "";
    const disabled = index < currentIndex ? "disabled" : "";

    return `
      <option value="${escapeHTML(status)}" ${selected} ${disabled}>
        ${escapeHTML(getFulfilmentLabel(status))}
      </option>
    `;
  }).join("");
}

// ==========================================
// PAGE DISPLAY
// ==========================================

function showLogin() {
  loginSection.classList.remove("hidden");
  dashboardSection.classList.add("hidden");
  accessDeniedSection.classList.add("hidden");

  logoutBtn.classList.add("hidden");
}

function showDashboard() {
  loginSection.classList.add("hidden");
  accessDeniedSection.classList.add("hidden");
  dashboardSection.classList.remove("hidden");

  logoutBtn.classList.remove("hidden");

  adminEmail.textContent =
    currentAdmin?.email || "Administrator";
}

function showAccessDenied(message) {
  loginSection.classList.add("hidden");
  dashboardSection.classList.add("hidden");
  accessDeniedSection.classList.remove("hidden");

  logoutBtn.classList.add("hidden");

  accessDeniedMessage.textContent =
    message || "This account does not have administrator permission.";
}

function setTableMessage(message, type = "loading") {
  tableContent.innerHTML = `
    <div class="${type}">${escapeHTML(message)}</div>
  `;
}

// ==========================================
// MARKETPLACE STATISTICS
// ==========================================

function updateMarketplaceStats() {
  const stats = marketplaceStats || {};

  const elements = {
    totalUsers: stats.totalUsers,
    totalSellers: stats.totalSellers,
    totalBuyers: stats.totalBuyers,
    totalBooks: stats.totalBooks,
    availableBooks: stats.availableBooks,
    soldBooks: stats.soldBooks
  };

  Object.entries(elements).forEach(([id, value]) => {
    const element = document.getElementById(id);

    if (element) {
      element.textContent = Number(value || 0).toLocaleString("en-GM");
    }
  });
}

// ==========================================
// PAYMENT AND PAYOUT STATISTICS
// ==========================================

function setStats() {
  const verified = allOrders.filter(order =>
    order.status === "payment_verified" &&
    order.paymentStatus === "verified"
  );

  const pendingPayouts = allPayouts.filter(payout =>
    payout.status === "pending"
  );

  const totalCommission = verified.reduce((total, order) => {
    return total + Number(order.commissionAmount || 0);
  }, 0);

  const confirmedReceipts = verified.filter(order =>
    hasConfirmedReceipt(order)
  ).length;

  const waitingForReceipt = pendingPayouts.filter(payout =>
    !payoutCanBeRecorded(payout)
  ).length;

  const pendingElement = document.getElementById("pendingCount");
  const verifiedElement = document.getElementById("verifiedCount");
  const payoutElement = document.getElementById("payoutCount");
  const commissionElement = document.getElementById("commissionTotal");

  if (pendingElement) {
    pendingElement.textContent = pendingOrders.filter(order =>
      order.status === "payment_submitted" ||
      order.paymentStatus === "submitted"
    ).length;
  }

  if (verifiedElement) {
    verifiedElement.textContent = verified.length;
  }

  if (payoutElement) {
    payoutElement.textContent = pendingPayouts.length;
  }

  if (commissionElement) {
    commissionElement.textContent = formatMoney(totalCommission);
  }

  const receiptCount = document.getElementById("receiptConfirmedCount");

  if (receiptCount) {
    receiptCount.textContent = confirmedReceipts;
  }

  const awaitingReceiptCount = document.getElementById("awaitingReceiptCount");

  if (awaitingReceiptCount) {
    awaitingReceiptCount.textContent = waitingForReceipt;
  }

  updateMarketplaceStats();
}

// ==========================================
// LOAD ADMIN DASHBOARD DATA
// ==========================================

async function loadDashboardData() {
  if (!currentAdmin || dashboardLoading) return;

  dashboardLoading = true;

  refreshBtn.disabled = true;
  refreshBtn.textContent = "Refreshing...";

  setTableMessage("Loading BookSwap GM records...");

  try {
    const [
      pending,
      orders,
      payouts,
      stats,
      sellers,
      buyers,
      waitingList
    ] = await Promise.all([
      getPendingPaymentOrders(),
      getAllOrders(),
      getAllSellerPayouts(),
      getAdminDashboardStats(),
      getAllSellerProfiles(),
      getAllBuyerProfiles(),
      getAllWaitingListRequests()
    ]);

    pendingOrders = Array.isArray(pending) ? pending : [];
    allOrders = Array.isArray(orders) ? orders : [];
    allPayouts = Array.isArray(payouts) ? payouts : [];

    marketplaceStats = stats || {};
    allSellers = Array.isArray(sellers) ? sellers : [];
    allBuyers = Array.isArray(buyers) ? buyers : [];
    waitingListRequests = Array.isArray(waitingList) ? waitingList : [];

    setStats();
    showDashboard();
    renderActiveTab();

    lastUpdated.textContent =
      "Updated " +
      new Date().toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit"
      });

  } catch (error) {
    console.error("Admin dashboard loading error:", error);

    if (
      error.code === "permission-denied" ||
      error.code === "unauthenticated"
    ) {
      showAccessDenied(
        "Your account is signed in, but Firestore has not authorized access to administration records. Check that this account has administrator permissions and that your Firestore rules are published."
      );
    } else {
      showDashboard();

      setTableMessage(
        "Could not load dashboard records. Please refresh and try again. " +
        (error.message || ""),
        "error"
      );
    }

  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = "↻ Refresh data";

    dashboardLoading = false;
  }
}

// ==========================================
// TAB MANAGEMENT
// ==========================================

function renderActiveTab() {
  if (activeTab === "pending") {
    renderPendingPayments();
  } else if (activeTab === "orders") {
    renderAllOrders();
  } else if (activeTab === "payouts") {
    renderPayouts();
  } else if (activeTab === "sellers") {
    renderSellers();
  } else if (activeTab === "buyers") {
    renderBuyers();
  } else if (activeTab === "waitinglist") {
    renderWaitingList();
  } else if (activeTab === "support") {
    renderAdminSupport(tableContent);
  }
}

// ==========================================
// PENDING PAYMENT SUBMISSIONS
// ==========================================

function renderPendingPayments() {
  const submissions = pendingOrders.filter(order =>
    order.status === "payment_submitted" ||
    order.paymentStatus === "submitted"
  );

  if (!submissions.length) {
    setTableMessage(
      "There are no pending payment submissions.",
      "empty"
    );
    return;
  }

  tableContent.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Book</th>
            <th>Buyer</th>
            <th>Buyer phone</th>
            <th>Amount</th>
            <th>Wave transaction ID</th>
            <th>Date submitted</th>
            <th>Action</th>
          </tr>
        </thead>

        <tbody>
          ${submissions.map(order => `
            <tr>
              <td>
                <strong>${escapeHTML(getBookTitle(order))}</strong>
                <span class="subtext">
                  Order: ${escapeHTML(getOrderId(order))}
                </span>
              </td>

              <td>
                ${escapeHTML(getBuyerName(order))}
                <span class="subtext">
                  ${escapeHTML(order.buyerId || "")}
                </span>
              </td>

              <td>
                ${getPhoneHTML(getBuyerPhone(order))}
              </td>

              <td>
                <strong>${formatMoney(order.bookPrice)}</strong>
              </td>

              <td>
                <strong>${escapeHTML(getTransactionId(order))}</strong>
                <span class="subtext">
                  Wave · ${escapeHTML(order.waveNumber || "872733384")}
                </span>
              </td>

              <td>
                ${escapeHTML(getDate(
                  order.paymentSubmittedAt || order.updatedAt
                ))}
              </td>

              <td>
                <div class="actions">
                  <button class="btn btn-success"
                    data-action="approve"
                    data-id="${escapeHTML(getOrderId(order))}">
                    Approve
                  </button>

                  <button class="btn btn-danger"
                    data-action="reject"
                    data-id="${escapeHTML(getOrderId(order))}">
                    Reject
                  </button>
                </div>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

// ==========================================
// ALL ORDERS
// ==========================================

function renderAllOrders() {
  if (!allOrders.length) {
    setTableMessage(
      "No orders have been recorded yet.",
      "empty"
    );
    return;
  }

  tableContent.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Book</th>
            <th>Buyer</th>
            <th>Buyer phone</th>
            <th>Seller</th>
            <th>Book price</th>
            <th>Commission (5%)</th>
            <th>Seller amount (95%)</th>
            <th>Order status</th>
            <th>Fulfilment</th>
            <th>Buyer receipt</th>
            <th>Date</th>
          </tr>
        </thead>

        <tbody>
          ${allOrders.map(order => {
            const orderId = getOrderId(order);

            const verified =
              order.status === "payment_verified" &&
              order.paymentStatus === "verified";

            const fulfilmentStatus =
              getFulfilmentStatus(order);

            return `
              <tr>
                <td>
                  <strong>${escapeHTML(getBookTitle(order))}</strong>
                  <span class="subtext">
                    ${escapeHTML(orderId)}
                  </span>
                </td>

                <td>
                  ${escapeHTML(getBuyerName(order))}
                </td>

                <td>
                  ${getPhoneHTML(getBuyerPhone(order))}
                </td>

                <td>
                  ${escapeHTML(getSellerName(order))}
                </td>

                <td>
                  <strong>${formatMoney(order.bookPrice)}</strong>
                </td>

                <td>
                  ${formatMoney(order.commissionAmount)}
                </td>

                <td>
                  <strong>${formatMoney(order.sellerAmount)}</strong>
                </td>

                <td>
                  ${statusBadge(order.status)}
                </td>

                <td>
                  ${
                    verified
                      ? `
                        <strong>
                          ${escapeHTML(
                            getFulfilmentLabel(fulfilmentStatus)
                          )}
                        </strong>

                        <div class="fulfilment-controls"
                          style="min-width:190px;margin-top:8px;">

                          <select
                            data-fulfilment-select="${escapeHTML(orderId)}"
                            style="width:100%;padding:8px;margin-bottom:6px;">

                            ${getFulfilmentOptions(fulfilmentStatus)}
                          </select>

                          <button
                            class="btn btn-primary"
                            data-action="fulfilment"
                            data-id="${escapeHTML(orderId)}">
                            Update
                          </button>
                        </div>

                        ${
                          order.fulfilmentNote
                            ? `<span class="subtext">
                                Note: ${escapeHTML(order.fulfilmentNote)}
                              </span>`
                            : ""
                        }
                      `
                      : `<span class="subtext">Not available</span>`
                  }
                </td>

                <td>
                  ${
                    verified
                      ? getReceiptStatus(order)
                      : `<span class="subtext">Not applicable</span>`
                  }
                </td>

                <td>
                  ${escapeHTML(getDate(order.createdAt))}
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;
}

// ==========================================
// SELLER PAYOUTS
// ==========================================

function renderPayouts() {
  if (!allPayouts.length) {
    setTableMessage(
      "No seller payouts have been created yet.",
      "empty"
    );
    return;
  }

  tableContent.innerHTML = `
    <div style="margin-bottom:16px;padding:14px;background:var(--card-bg, #f5f7fb);border-radius:10px;">
      <strong>BookSwap GM payment breakdown</strong>

      <div style="display:flex;flex-wrap:wrap;gap:20px;margin-top:8px;">
        <span>Seller receives: <strong>95%</strong></span>
        <span>BookSwap GM commission: <strong>5%</strong></span>
      </div>

      <p class="subtext" style="margin-top:8px;">
        Seller payouts can only be recorded after the buyer confirms receipt of the book.
      </p>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Seller</th>
            <th>Order</th>
            <th>Gross amount</th>
            <th>BookSwap commission (5%)</th>
            <th>Seller receives (95%)</th>
            <th>Buyer receipt</th>
            <th>Payout status</th>
            <th>Payout reference</th>
            <th>Action</th>
          </tr>
        </thead>

        <tbody>
          ${allPayouts.map(payout => {
            const payoutId = payout.id || payout.orderId || "";
            const relatedOrder = getOrderForPayout(payout);

            const receiptConfirmed = relatedOrder
              ? hasConfirmedReceipt(relatedOrder)
              : false;

            const canPay = payoutCanBeRecorded(payout);

            let receiptHTML;

            if (!relatedOrder) {
              receiptHTML = `
                <span class="status status-neutral">
                  Order unavailable
                </span>
              `;
            } else {
              receiptHTML = getReceiptStatus(relatedOrder);
            }

            let actionHTML;

            if (payout.status === "paid") {
              actionHTML = `
                <span class="status status-success">
                  Completed
                </span>
              `;
            } else if (payout.status !== "pending") {
              actionHTML = `
                <span class="subtext">No action available</span>
              `;
            } else if (!receiptConfirmed) {
              actionHTML = `
                <span class="status status-pending">
                  Awaiting buyer confirmation
                </span>

                <span class="subtext">
                  Payout is locked until receipt is confirmed.
                </span>
              `;
            } else if (canPay) {
              actionHTML = `
                <button class="btn btn-primary"
                  data-action="pay"
                  data-id="${escapeHTML(payoutId)}">
                  Record payout
                </button>
              `;
            } else {
              actionHTML = `
                <span class="subtext">
                  Payout cannot be recorded yet.
                </span>
              `;
            }

            return `
              <tr>
                <td>
                  <strong>
                    ${escapeHTML(payout.sellerName || payout.sellerId || "Not available")}
                  </strong>

                  <span class="subtext">
                    ${escapeHTML(payout.sellerId || "")}
                  </span>
                </td>

                <td>
                  ${escapeHTML(payout.orderId || payout.id || "")}
                </td>

                <td>
                  ${formatMoney(payout.grossAmount)}
                </td>

                <td>
                  ${formatMoney(payout.commissionAmount)}
                </td>

                <td>
                  <strong>
                    ${formatMoney(payout.sellerAmount)}
                  </strong>
                </td>

                <td>${receiptHTML}</td>

                <td>${statusBadge(payout.status)}</td>

                <td>
                  ${escapeHTML(payout.payoutReference || "—")}
                </td>

                <td>
                  <div style="display:flex;flex-direction:column;gap:6px;">
                    ${actionHTML}
                  </div>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;
}

// ==========================================
// SELLER MANAGEMENT
// ==========================================

function renderSellers() {
  if (!allSellers.length) {
    setTableMessage(
      "No seller profiles were found.",
      "empty"
    );
    return;
  }

  tableContent.innerHTML = `
    <div style="margin-bottom:16px;">
      <h3>Registered Sellers</h3>

      <p class="subtext">
        View seller profiles, contact information and book listing statistics.
      </p>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Seller</th>
            <th>Email</th>
            <th>Phone / WhatsApp</th>
            <th>School</th>
            <th>Location</th>
            <th>Total Books</th>
            <th>Available</th>
            <th>Sold</th>
          </tr>
        </thead>

        <tbody>
          ${allSellers.map(seller => `
            <tr>
              <td>
                <strong>
                  ${escapeHTML(
                    seller.fullName ||
                    seller.username ||
                    "Seller"
                  )}
                </strong>

                <span class="subtext">
                  ${escapeHTML(seller.username || seller.id || "")}
                </span>
              </td>

              <td>
                ${
                  seller.email
                    ? `<a href="mailto:${escapeHTML(seller.email)}">
                        ${escapeHTML(seller.email)}
                      </a>`
                    : "Not provided"
                }
              </td>

              <td>
                ${getPhoneHTML(seller.phone)}
              </td>

              <td>
                ${escapeHTML(seller.school || "Not provided")}
              </td>

              <td>
                ${escapeHTML(seller.location || "Not provided")}
              </td>

              <td>
                <strong>${Number(seller.totalBooks || 0)}</strong>
              </td>

              <td>
                ${Number(seller.availableBooks || 0)}
              </td>

              <td>
                ${Number(seller.soldBooks || 0)}
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

// ==========================================
// BUYER MANAGEMENT
// ==========================================

function renderBuyers() {
  if (!allBuyers.length) {
    setTableMessage(
      "No buyers with recorded orders were found.",
      "empty"
    );
    return;
  }

  const totalBuyerOrders = allBuyers.reduce(
    (total, buyer) => total + Number(buyer.totalOrders || 0),
    0
  );

  const totalBuyerSpending = allBuyers.reduce(
    (total, buyer) => total + Number(buyer.totalSpent || 0),
    0
  );

  tableContent.innerHTML = `
    <div style="margin-bottom:16px;">
      <h3>Buyer Management</h3>

      <p class="subtext">
        View customers who have placed orders and contact them directly.
        Phone numbers are available here for administration purposes.
      </p>

      <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:12px;">
        <span class="status status-neutral">
          Buyers: ${allBuyers.length}
        </span>

        <span class="status status-neutral">
          Total orders: ${totalBuyerOrders}
        </span>

        <span class="status status-success">
          Verified spending: ${formatMoney(totalBuyerSpending)}
        </span>
      </div>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Buyer</th>
            <th>Email</th>
            <th>Phone / WhatsApp</th>
            <th>Location</th>
            <th>Total orders</th>
            <th>Verified spending</th>
          </tr>
        </thead>

        <tbody>
          ${allBuyers.map(buyer => `
            <tr>
              <td>
                <strong>
                  ${escapeHTML(
                    buyer.fullName ||
                    buyer.username ||
                    "Buyer"
                  )}
                </strong>

                <span class="subtext">
                  ${escapeHTML(buyer.username || buyer.id || "")}
                </span>
              </td>

              <td>
                ${
                  buyer.email
                    ? `<a href="mailto:${escapeHTML(buyer.email)}">
                        ${escapeHTML(buyer.email)}
                      </a>`
                    : "Not provided"
                }
              </td>

              <td>
                ${getPhoneHTML(buyer.phone)}
              </td>

              <td>
                ${escapeHTML(buyer.location || "Not provided")}
              </td>

              <td>
                <strong>${Number(buyer.totalOrders || 0)}</strong>
              </td>

              <td>
                <strong>${formatMoney(buyer.totalSpent)}</strong>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

// ==========================================
// WAITING LIST MANAGEMENT
// ==========================================

function renderWaitingList() {
  if (!waitingListRequests.length) {
    setTableMessage(
      "There are no waiting-list requests yet.",
      "empty"
    );
    return;
  }

  const pendingRequests = waitingListRequests.filter(request =>
    !request.status || request.status === "pending"
  );

  tableContent.innerHTML = `
    <div style="margin-bottom:16px;">
      <h3>Waiting List Requests</h3>

      <p class="subtext">
        Review prospective BookSwap GM users and approve or reject their requests.
      </p>

      <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:12px;">
        <span class="status status-pending">
          Pending: ${pendingRequests.length}
        </span>

        <span class="status status-success">
          Approved: ${waitingListRequests.filter(item => item.status === "approved").length}
        </span>

        <span class="status status-rejected">
          Rejected: ${waitingListRequests.filter(item => item.status === "rejected").length}
        </span>
      </div>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Phone</th>
            <th>Email</th>
            <th>Location</th>
            <th>Date requested</th>
            <th>Status</th>
            <th>Action</th>
          </tr>
        </thead>

        <tbody>
          ${waitingListRequests.map(request => {
            const requestId = request.id || request.requestId || "";
            const status = request.status || "pending";

            const isPending = status === "pending";

            return `
              <tr>
                <td>
                  <strong>
                    ${escapeHTML(
                      request.fullName ||
                      request.name ||
                      "Not provided"
                    )}
                  </strong>
                </td>

                <td>
                  ${
                    request.phone
                      ? `
                        <a href="tel:${escapeHTML(request.phone)}">
                          ${escapeHTML(request.phone)}
                        </a>
                      `
                      : "Not provided"
                  }
                </td>

                <td>
                  ${
                    request.email
                      ? `
                        <a href="mailto:${escapeHTML(request.email)}">
                          ${escapeHTML(request.email)}
                        </a>
                      `
                      : "Not provided"
                  }
                </td>

                <td>
                  ${escapeHTML(request.location || "Not provided")}
                </td>

                <td>
                  ${escapeHTML(getDate(
                    request.createdAt ||
                    request.submittedAt ||
                    request.timestamp
                  ))}
                </td>

                <td>
                  ${statusBadge(status)}
                </td>

                <td>
                  ${
                    isPending
                      ? `
                        <div class="actions">
                          <button class="btn btn-success"
                            data-action="waiting-approve"
                            data-id="${escapeHTML(requestId)}">
                            Approve
                          </button>

                          <button class="btn btn-danger"
                            data-action="waiting-reject"
                            data-id="${escapeHTML(requestId)}">
                            Reject
                          </button>
                        </div>
                      `
                      : `<span class="subtext">Already reviewed</span>`
                  }
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;
}

// ==========================================
// APPROVE PAYMENT
// ==========================================

async function handleApprove(orderId) {
  const order = pendingOrders.find(item =>
    getOrderId(item) === orderId
  );

  if (!order) {
    alert("This order could not be found. Refresh the dashboard.");
    return;
  }

  const transactionId = getTransactionId(order);

  const confirmed = confirm(
    `Have you checked the official BookSwap GM Wave account and confirmed receipt of the payment?\n\n` +
    `Book: ${getBookTitle(order)}\n` +
    `Buyer: ${getBuyerName(order)}\n` +
    `Buyer phone: ${getBuyerPhone(order) || "Not provided"}\n` +
    `Amount: ${formatMoney(order.bookPrice)}\n` +
    `Transaction ID: ${transactionId}\n\n` +
    `Only approve if the money is actually received.`
  );

  if (!confirmed) return;

  const note = prompt(
    "Enter an optional payment verification note:",
    "Payment checked against the official BookSwap GM Wave account."
  );

  if (note === null) return;

  try {
    setTableMessage("Verifying payment...");

    await verifyWavePayment(
      orderId,
      currentAdmin.uid,
      note.trim()
    );

    alert(
      "Payment verified successfully. The order is now awaiting fulfilment."
    );

    await loadDashboardData();

  } catch (error) {
    console.error("Payment verification error:", error);

    alert(
      "Could not verify this payment: " +
      (error.message || "Please check your permissions and try again.")
    );

    await loadDashboardData();
  }
}

// ==========================================
// REJECT PAYMENT
// ==========================================

async function handleReject(orderId) {
  const order = pendingOrders.find(item =>
    getOrderId(item) === orderId
  );

  if (!order) {
    alert("This order could not be found. Refresh the dashboard.");
    return;
  }

  const reason = prompt(
    "Enter the reason for rejecting this payment:"
  );

  if (reason === null) return;

  if (!reason.trim()) {
    alert("Please enter a rejection reason.");
    return;
  }

  const confirmed = confirm(
    "Reject this payment submission?\n\n" +
    "The book reservation will be released if the rejection succeeds."
  );

  if (!confirmed) return;

  try {
    setTableMessage("Rejecting payment submission...");

    await rejectWavePayment(
      orderId,
      currentAdmin.uid,
      reason.trim()
    );

    alert(
      "Payment submission rejected. The book reservation has been released."
    );

    await loadDashboardData();

  } catch (error) {
    console.error("Payment rejection error:", error);

    alert(
      "Could not reject this payment: " +
      (error.message || "Please try again.")
    );

    await loadDashboardData();
  }
}

// ==========================================
// UPDATE ORDER FULFILMENT
// ==========================================

async function handleFulfilment(orderId) {
  const order = allOrders.find(item =>
    getOrderId(item) === orderId
  );

  if (!order) {
    alert("Order not found. Refresh the dashboard.");
    return;
  }

  const select = tableContent.querySelector(
    `select[data-fulfilment-select="${CSS.escape(orderId)}"]`
  );

  if (!select) {
    alert("Fulfilment selection could not be found.");
    return;
  }

  const newStatus = select.value;
  const oldStatus = getFulfilmentStatus(order);

  if (!FULFILMENT_STATUSES.includes(newStatus)) {
    alert("Please select a valid fulfilment status.");
    return;
  }

  if (newStatus === oldStatus) {
    alert("This order already has that fulfilment status.");
    return;
  }

  const note = prompt(
    "Enter an optional fulfilment note.\n\nFor example: Collection arranged with buyer."
  );

  if (note === null) return;

  const confirmed = confirm(
    `Update fulfilment for this order?\n\n` +
    `Book: ${getBookTitle(order)}\n` +
    `Buyer: ${getBuyerName(order)}\n` +
    `Buyer phone: ${getBuyerPhone(order) || "Not provided"}\n` +
    `From: ${getFulfilmentLabel(oldStatus)}\n` +
    `To: ${getFulfilmentLabel(newStatus)}`
  );

  if (!confirmed) return;

  try {
    setTableMessage("Updating order fulfilment...");

    await updateOrderFulfilment(
      orderId,
      currentAdmin.uid,
      newStatus,
      note.trim()
    );

    alert(
      "Order fulfilment updated to: " +
      getFulfilmentLabel(newStatus)
    );

    await loadDashboardData();

  } catch (error) {
    console.error("Fulfilment update error:", error);

    alert(
      "Could not update fulfilment: " +
      (error.message || "Please try again.")
    );

    await loadDashboardData();
  }
}

// ==========================================
// RECORD SELLER PAYOUT
// ==========================================

async function handlePayout(payoutId) {
  const payout = allPayouts.find(item =>
    (item.id || item.orderId) === payoutId
  );

  if (!payout) {
    alert("Payout record not found. Refresh the dashboard.");
    return;
  }

  if (!payoutCanBeRecorded(payout)) {
    alert(
      "This payout cannot be recorded yet.\n\n" +
      "The buyer must first confirm that they have received the book."
    );

    await loadDashboardData();
    return;
  }

  const confirmed = confirm(
    `Have you actually sent the seller's payout?\n\n` +
    `Seller: ${payout.sellerId}\n` +
    `Gross book price: ${formatMoney(payout.grossAmount)}\n` +
    `BookSwap GM commission (5%): ${formatMoney(payout.commissionAmount)}\n` +
    `Seller receives (95%): ${formatMoney(payout.sellerAmount)}\n\n` +
    `Only continue after the money has been sent to the seller.`
  );

  if (!confirmed) return;

  const reference = prompt(
    "Enter the payout transaction reference:"
  );

  if (reference === null) return;

  if (!reference.trim()) {
    alert("A payout reference is required.");
    return;
  }

  try {
    setTableMessage("Recording seller payout...");

    await markSellerPayoutPaid(
      payoutId,
      currentAdmin.uid,
      reference.trim()
    );

    alert(
      "Seller payout successfully recorded.\n\n" +
      "The payout is now marked as paid."
    );

    await loadDashboardData();

  } catch (error) {
    console.error("Seller payout error:", error);

    alert(
      "Could not record this payout: " +
      (error.message || "Please try again.")
    );

    await loadDashboardData();
  }
}

// ==========================================
// APPROVE WAITING-LIST REQUEST
// ==========================================

async function handleWaitingListApprove(requestId) {
  const request = waitingListRequests.find(item =>
    (item.id || item.requestId) === requestId
  );

  if (!request) {
    alert("Waiting-list request not found. Refresh the dashboard.");
    return;
  }

  if (request.status && request.status !== "pending") {
    alert("This request has already been reviewed.");
    return;
  }

  const confirmed = confirm(
    `Approve this BookSwap GM registration request?\n\n` +
    `Name: ${request.fullName || request.name || "Not provided"}\n` +
    `Email: ${request.email || "Not provided"}\n` +
    `Phone: ${request.phone || "Not provided"}`
  );

  if (!confirmed) return;

  try {
    setTableMessage("Approving waiting-list request...");

    await updateWaitingListStatus(
      requestId,
      currentAdmin.uid,
      "approved"
    );

    alert("Waiting-list request approved successfully.");

    await loadDashboardData();

  } catch (error) {
    console.error("Waiting-list approval error:", error);

    alert(
      "Could not approve this request: " +
      (error.message || "Please try again.")
    );

    await loadDashboardData();
  }
}

// ==========================================
// REJECT WAITING-LIST REQUEST
// ==========================================

async function handleWaitingListReject(requestId) {
  const request = waitingListRequests.find(item =>
    (item.id || item.requestId) === requestId
  );

  if (!request) {
    alert("Waiting-list request not found. Refresh the dashboard.");
    return;
  }

  if (request.status && request.status !== "pending") {
    alert("This request has already been reviewed.");
    return;
  }

  const confirmed = confirm(
    `Are you sure you want to reject this registration request?\n\n` +
    `Name: ${request.fullName || request.name || "Not provided"}\n` +
    `Email: ${request.email || "Not provided"}`
  );

  if (!confirmed) return;

  try {
    setTableMessage("Rejecting waiting-list request...");

    await updateWaitingListStatus(
      requestId,
      currentAdmin.uid,
      "rejected"
    );

    alert("Waiting-list request rejected.");

    await loadDashboardData();

  } catch (error) {
    console.error("Waiting-list rejection error:", error);

    alert(
      "Could not reject this request: " +
      (error.message || "Please try again.")
    );

    await loadDashboardData();
  }
}

// ==========================================
// ADMIN LOGIN
// ==========================================

loginForm.addEventListener("submit", async event => {
  event.preventDefault();

  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  loginBtn.disabled = true;
  loginBtn.textContent = "Signing in...";

  loginMessage.textContent = "";
  loginMessage.className = "message";

  try {
    await signInWithEmailAndPassword(auth, email, password);

  } catch (error) {
    console.error("Admin login error:", error);

    loginMessage.textContent =
      error.code === "auth/invalid-credential"
        ? "Incorrect email or password. Check your Firebase Authentication account."
        : error.message || "Unable to sign in.";

    loginMessage.classList.add("error");

  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = "Sign in to dashboard";
  }
});

// ==========================================
// AUTHENTICATION AND ADMIN ACCESS
// ==========================================

onAuthStateChanged(auth, async user => {
  currentAdmin = user || null;

  if (!user) {
    pendingOrders = [];
    allOrders = [];
    allPayouts = [];

    marketplaceStats = {};
    allSellers = [];
    allBuyers = [];
    waitingListRequests = [];

    dashboardLoading = false;

    showLogin();

    adminEmail.textContent = "";

    return;
  }

  loginSection.classList.add("hidden");
  dashboardSection.classList.add("hidden");
  accessDeniedSection.classList.add("hidden");

  await loadDashboardData();
});

// ==========================================
// SIGN OUT
// ==========================================

logoutBtn.addEventListener("click", async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error("Sign out error:", error);
    alert("Could not sign out. Please try again.");
  }
});

deniedSignOutBtn.addEventListener("click", async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error("Sign out error:", error);
    alert("Could not sign out. Please try again.");
  }
});

// ==========================================
// REFRESH DASHBOARD
// ==========================================

refreshBtn.addEventListener("click", loadDashboardData);

// ==========================================
// DASHBOARD TABS
// ==========================================

document.querySelectorAll(".tab").forEach(tab => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(item => {
      item.classList.remove("active");
    });

    tab.classList.add("active");

    activeTab = tab.dataset.tab;

    renderActiveTab();
  });
});

// ==========================================
// TABLE ACTIONS
// ==========================================

tableContent.addEventListener("click", async event => {
  const button = event.target.closest("button[data-action]");

  if (!button) return;

  const action = button.dataset.action;
  const id = button.dataset.id;

  if (!id) {
    alert("Record ID is missing. Refresh the dashboard.");
    return;
  }

  button.disabled = true;

  try {
    if (action === "approve") {
      await handleApprove(id);
    } else if (action === "reject") {
      await handleReject(id);
    } else if (action === "pay") {
      await handlePayout(id);
    } else if (action === "fulfilment") {
      await handleFulfilment(id);
    } else if (action === "waiting-approve") {
      await handleWaitingListApprove(id);
    } else if (action === "waiting-reject") {
      await handleWaitingListReject(id);
    }

  } finally {
    button.disabled = false;
  }
});

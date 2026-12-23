
import {
  getBookListings,
  getUserProfile,
  createPurchaseOrder,
  submitWavePayment,
  getBuyerOrders,
  confirmOrderReceipt,
  BOOKSWAP_WAVE_NUMBER
} from "./database.js";

import { watchAuthState } from "./auth.js";

// ======================================================
// BOOKSWAP GM — MAIN APPLICATION
// MARKETPLACE + WAVE CHECKOUT + BUYER ORDER TRACKING
// RESPONSIVE DYNAMIC INTERFACE
// ======================================================


// ======================================================
// APPLICATION STATE
// ======================================================

let allBooks = [];
let currentUser = null;
let currentProfile = null;
let selectedBook = null;
let currentOrder = null;
let activePage = "home";

let booksLoading = false;
let booksError = null;
let booksLoaded = false;
let checkoutBusy = false;
let receiptBusyOrderId = null;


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
  return `D${Number(price || 0).toLocaleString("en-GM", {
    maximumFractionDigits: 2
  })}`;
}

function formatDate(value) {
  if (!value) return "";

  let date;

  if (typeof value.toDate === "function") {
    date = value.toDate();
  } else {
    date = new Date(value);
  }

  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleString("en-GM", {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function showToast(message) {
  const toast = document.getElementById("toast");

  if (!toast) {
    console.log(message);
    return;
  }

  toast.textContent = message;
  toast.style.display = "block";

  clearTimeout(showToast.timer);

  showToast.timer = setTimeout(() => {
    toast.style.display = "none";
  }, 3000);
}

function getInitials(name = "User") {
  return String(name)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0])
    .join("")
    .toUpperCase();
}

function getImage(book) {
  if (Array.isArray(book.images)) {
    const validImage = book.images.find(url =>
      typeof url === "string" && /^https:\/\//i.test(url)
    );

    if (validImage) return validImage;
  }

  return (
    typeof book.image === "string" &&
    /^https:\/\//i.test(book.image)
  )
    ? book.image
    : "";
}

function getSafeImageHTML(url, alt = "", className = "") {
  if (
    typeof url !== "string" ||
    !/^https:\/\//i.test(url)
  ) {
    return "";
  }

  return `
    <img
      src="${escapeHTML(url)}"
      alt="${escapeHTML(alt)}"
      class="${escapeHTML(className)}"
      loading="lazy"
      decoding="async"
    >
  `;
}

function getBookImageHTML(book) {
  const image = getImage(book);

  if (!image) {
    return `
      <div class="book-placeholder" aria-label="No book image">
        <span>📚</span>
      </div>
    `;
  }

  return getSafeImageHTML(image, book.title || "Textbook");
}

function navigateTo(pageName) {
  const target = document.getElementById(`${pageName}Page`);

  if (!target) {
    console.warn(`Page not found: ${pageName}Page`);
    return;
  }

  document.querySelectorAll(".page").forEach(page => {
    page.classList.remove("active");
  });

  target.classList.add("active");
  activePage = pageName;

  document.querySelectorAll(".nav-item").forEach(item => {
    item.classList.toggle(
      "active",
      item.dataset.page === pageName
    );
  });

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

function getOrderStatusLabel(status) {
  const labels = {
    awaiting_payment: "Awaiting payment",
    payment_submitted: "Awaiting verification",
    payment_verified: "Payment verified",
    payment_rejected: "Payment rejected",
    completed: "Completed",
    cancelled: "Cancelled"
  };

  return labels[status] || "Processing";
}

function getOrderStatusClass(status) {
  const classes = {
    awaiting_payment: "status-pending",
    payment_submitted: "status-pending",
    payment_verified: "status-success",
    payment_rejected: "status-danger",
    completed: "status-success",
    cancelled: "status-danger"
  };

  return classes[status] || "status-pending";
}


// ======================================================
// RECEIPT CONFIRMATION
// ======================================================

function canConfirmReceipt(order) {
  const eligibleFulfilmentStages = [
    "ready_for_collection",
    "dispatched",
    "completed"
  ];

  return (
    order.status === "payment_verified" &&
    order.paymentStatus === "verified" &&
    eligibleFulfilmentStages.includes(order.fulfilmentStatus) &&
    order.receiptStatus !== "confirmed" &&
    order.receiptConfirmed !== true
  );
}

function hasConfirmedReceipt(order) {
  return (
    order.receiptStatus === "confirmed" ||
    order.receiptConfirmed === true
  );
}

function renderReceiptSection(order) {
  if (hasConfirmedReceipt(order)) {
    const confirmedDate = formatDate(order.receiptConfirmedAt);

    return `
      <div class="payment-notice receipt-confirmed-notice">

        <strong>✓ Receipt Confirmed</strong>

        <p>
          You have confirmed that you received this textbook.
          Thank you for completing your purchase.
        </p>

        ${
          confirmedDate
            ? `<small>Confirmed: ${escapeHTML(confirmedDate)}</small>`
            : ""
        }

      </div>
    `;
  }

  if (!canConfirmReceipt(order)) {
    return "";
  }

  const isBusy = receiptBusyOrderId === order.id;

  return `
    <div class="payment-notice receipt-confirmation-box">

      <strong>Have you received your textbook?</strong>

      <p>
        Only confirm after you have physically received
        the textbook from BookSwap GM.
      </p>

      <button
        type="button"
        class="primary-btn full-btn"
        data-confirm-receipt="${escapeHTML(order.id)}"
        ${isBusy ? "disabled" : ""}
      >
        ${isBusy ? "Confirming receipt..." : "I've received my book"}
      </button>

    </div>
  `;
}


// ======================================================
// ORDER FULFILMENT TRACKER
// ======================================================

function getFulfilmentStatusLabel(status) {
  const labels = {
    awaiting_fulfilment: "Awaiting fulfilment",
    ready_for_collection: "Ready for collection",
    dispatched: "Dispatched",
    completed: "Completed"
  };

  return labels[status] || "Awaiting fulfilment";
}

function renderFulfilmentTracker(order) {
  const verified =
    order.status === "payment_verified" &&
    order.paymentStatus === "verified";

  if (!verified) return "";

  const stages = [
    {
      id: "awaiting_fulfilment",
      label: "Awaiting fulfilment"
    },
    {
      id: "ready_for_collection",
      label: "Ready for collection"
    },
    {
      id: "dispatched",
      label: "Dispatched"
    },
    {
      id: "completed",
      label: "Completed"
    }
  ];

  const currentStatus =
    order.fulfilmentStatus || "awaiting_fulfilment";

  const currentIndex = stages.findIndex(
    stage => stage.id === currentStatus
  );

  const activeIndex = currentIndex >= 0 ? currentIndex : 0;

  return `
    <div class="fulfilment-tracker">

      <h4>Order fulfilment progress</h4>

      <p class="fulfilment-current-status">
        Current status:
        <strong>
          ${escapeHTML(getFulfilmentStatusLabel(currentStatus))}
        </strong>
      </p>

      <ol class="fulfilment-steps">

        ${stages.map((stage, index) => `
          <li class="${
            index < activeIndex
              ? "is-complete"
              : index === activeIndex
                ? "is-current"
                : "is-pending"
          }">

            <span class="fulfilment-step-icon">
              ${
                index < activeIndex
                  ? "✓"
                  : index === activeIndex
                    ? "●"
                    : "○"
              }
            </span>

            <strong>${escapeHTML(stage.label)}</strong>

            ${
              index === activeIndex
                ? `<small>Current stage</small>`
                : ""
            }

          </li>
        `).join("")}

      </ol>

      ${
        order.fulfilmentNote
          ? `
            <div class="fulfilment-note">
              <strong>Message from BookSwap GM</strong>
              <p>${escapeHTML(order.fulfilmentNote)}</p>
            </div>
          `
          : ""
      }

      ${renderReceiptSection(order)}

    </div>
  `;
}


// ======================================================
// BOOK CARDS — REDESIGNED DYNAMIC MARKETPLACE CARDS
// ======================================================

function createBookCard(book) {
  const imageHTML = getBookImageHTML(book);

  const sellerPhoto = book.sellerPhoto
    ? getSafeImageHTML(book.sellerPhoto, "Seller")
    : escapeHTML(getInitials(book.sellerUsername || "Seller"));

  return `
    <article class="book-card" data-book-id="${escapeHTML(book.id)}">

      <div class="book-image">

        ${imageHTML}

        <span class="condition-label">
          ${escapeHTML(book.condition || "Good")}
        </span>

      </div>

      <div class="book-card-content">

        <p class="book-subject">
          ${escapeHTML(book.subject || "Textbook")}
        </p>

        <h3>${escapeHTML(book.title || "Untitled book")}</h3>

        <p class="book-price">
          ${formatPrice(book.price)}
        </p>

        <div class="book-meta">
          <span>${escapeHTML(book.level || "Not specified")}</span>
        </div>

        <div class="seller-info">

          <div class="seller-avatar">
            ${sellerPhoto}
          </div>

          <span>
            @${escapeHTML(book.sellerUsername || "seller")}
          </span>

        </div>

        <p class="book-location">
          <span aria-hidden="true">📍</span>
          ${escapeHTML(book.location || "The Gambia")}
        </p>

        <button
          type="button"
          class="view-book-btn"
          data-open-book="${escapeHTML(book.id)}"
        >
          View textbook
          <span aria-hidden="true">→</span>
        </button>

      </div>

    </article>
  `;
}


// ======================================================
// COLLECTION RENDERING
// ======================================================

function renderCollection(containerId, books, options = {}) {
  const container = document.getElementById(containerId);

  if (!container) return;

  if (options.loading) {
    container.innerHTML = `
      <div class="loading">
        <span class="loading-spinner" aria-hidden="true"></span>
        <p>Loading textbooks from BookSwap GM...</p>
      </div>
    `;
    return;
  }

  if (options.error) {
    container.innerHTML = `
      <div class="empty-state">

        <span class="empty-state-icon">⚠️</span>

        <h3>Unable to load textbooks</h3>

        <p>${escapeHTML(options.error)}</p>

        <button
          type="button"
          class="primary-btn"
          data-retry-books
        >
          Try again
        </button>

      </div>
    `;
    return;
  }

  if (!books.length) {
    container.innerHTML = `
      <div class="empty-state">

        <span class="empty-state-icon">📚</span>

        <h3>${escapeHTML(options.emptyTitle || "No textbooks found")}</h3>

        <p>
          ${escapeHTML(
            options.emptyMessage ||
            "There are no listings available right now."
          )}
        </p>

      </div>
    `;
    return;
  }

  container.innerHTML = books.map(createBookCard).join("");
}


// ======================================================
// FIRESTORE BOOK LOADING
// ======================================================

async function loadBooks() {
  if (booksLoading) return;

  booksLoading = true;
  booksError = null;

  renderHomeFeed();
  renderSearchResults();

  try {
    const realBooks = await getBookListings();

    allBooks = realBooks.filter(book =>
      book.status === "active" &&
      book.id &&
      book.title
    );

    booksLoaded = true;
    booksError = null;

    console.log(
      `BookSwap GM: ${allBooks.length} real listings loaded from Firestore.`
    );

  } catch (error) {
    console.error("Firestore marketplace loading error:", error);

    allBooks = [];
    booksLoaded = false;

    booksError =
      error.code === "failed-precondition"
        ? "A Firestore index may be required. Check the Firebase Console and create the index requested in the error."
        : "We could not connect to the marketplace. Please check your internet connection and try again.";

    showToast("Unable to load marketplace listings.");

  } finally {
    booksLoading = false;

    renderHomeFeed();
    renderSearchResults();
  }
}


// ======================================================
// HOME FEED
// ======================================================

function renderHomeFeed() {
  if (booksLoading) {
    renderCollection("bookFeed", [], {
      loading: true
    });
    return;
  }

  if (booksError) {
    renderCollection("bookFeed", [], {
      error: booksError
    });
    return;
  }

  renderCollection("bookFeed", allBooks, {
    emptyTitle: "No books listed yet",
    emptyMessage: "Be the first to sell a textbook on BookSwap GM."
  });
}


// ======================================================
// SEARCH AND FILTERS
// ======================================================

function getSearchValue() {
  const searchInput =
    document.getElementById("searchInput")?.value || "";

  const homeSearch =
    document.getElementById("homeSearch")?.value || "";

  const headerSearch =
    document.getElementById("headerSearch")?.value || "";

  return (
    searchInput ||
    homeSearch ||
    headerSearch
  ).trim().toLowerCase();
}

function getMaximumPrice() {
  const priceElement =
    document.getElementById("maxPrice") ||
    document.getElementById("priceFilter");

  if (!priceElement || !priceElement.value) {
    return 0;
  }

  const value = Number(priceElement.value);

  return Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function getFilteredBooks() {
  const search = getSearchValue();

  const level =
    document.getElementById("levelFilter")?.value || "";

  const condition =
    document.getElementById("conditionFilter")?.value || "";

  const maximumPrice = getMaximumPrice();

  return allBooks.filter(book => {
    const searchableText = [
      book.title,
      book.subject,
      book.description,
      book.sellerUsername,
      book.sellerSchool,
      book.location,
      book.level,
      book.condition
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const matchesSearch =
      !search || searchableText.includes(search);

    const matchesLevel =
      !level || book.level === level;

    const matchesCondition =
      !condition || book.condition === condition;

    const matchesPrice =
      !maximumPrice || Number(book.price) <= maximumPrice;

    return (
      matchesSearch &&
      matchesLevel &&
      matchesCondition &&
      matchesPrice
    );
  });
}

function renderSearchResults() {
  if (booksLoading) {
    renderCollection("searchResults", [], {
      loading: true
    });
    return;
  }

  if (booksError) {
    renderCollection("searchResults", [], {
      error: booksError
    });
    return;
  }

  const results = getFilteredBooks();

  renderCollection("searchResults", results, {
    emptyTitle: "No matching textbooks",
    emptyMessage: "Try another title, subject, location or filter."
  });

  const countElement =
    document.getElementById("searchResultCount");

  if (countElement) {
    countElement.textContent =
      `${results.length} textbook${results.length === 1 ? "" : "s"} found`;
  }
}

function filterBooks() {
  renderSearchResults();
}


// ======================================================
// SEARCH INPUTS
// ======================================================

function setupSearch() {
  const searchIds = [
    "searchInput",
    "homeSearch",
    "headerSearch"
  ];

  searchIds.forEach(id => {
    const input = document.getElementById(id);

    input?.addEventListener("input", () => {
      const value = input.value;

      searchIds.forEach(otherId => {
        if (otherId === id) return;

        const other = document.getElementById(otherId);

        if (other) {
          other.value = value;
        }
      });

      if (activePage !== "search") {
        navigateTo("search");
      }

      renderSearchResults();
    });
  });

  [
    "levelFilter",
    "conditionFilter",
    "priceFilter",
    "maxPrice"
  ].forEach(id => {
    const element = document.getElementById(id);

    element?.addEventListener("input", filterBooks);
    element?.addEventListener("change", filterBooks);
  });
}


// ======================================================
// SUBJECT CATEGORY BUTTONS
// ======================================================

function setupCategories() {
  document.querySelectorAll("[data-category]").forEach(button => {
    button.addEventListener("click", () => {
      const category = button.dataset.category;

      const searchInput =
        document.getElementById("searchInput");

      if (searchInput) {
        searchInput.value = category;
      }

      [
        "homeSearch",
        "headerSearch"
      ].forEach(id => {
        const input = document.getElementById(id);

        if (input) {
          input.value = category;
        }
      });

      navigateTo("search");
      renderSearchResults();
    });
  });
}


// ======================================================
// NAVIGATION
// ======================================================

function setupNavigation() {
  document.addEventListener("click", event => {
    const link = event.target.closest("[data-page]");

    if (!link) return;

    event.preventDefault();

    const pageName = link.dataset.page;

    if (!pageName) return;

    if (
      ["sell", "messages"].includes(pageName) &&
      !currentUser
    ) {
      showToast("Please log in to continue.");
      navigateTo("auth");
      return;
    }

    if (pageName === "profile" && !currentUser) {
      navigateTo("auth");
      return;
    }

    if (pageName === "profile") {
      renderProfile();
    }

    navigateTo(pageName);
  });
}


// ======================================================
// BOOK DETAILS
// ======================================================

function renderBookDetails(book) {
  const container = document.getElementById("bookDetails");

  if (!container) return;

  selectedBook = book;

  const images = Array.isArray(book.images)
    ? book.images.filter(url =>
        typeof url === "string" && /^https:\/\//i.test(url)
      )
    : [];

  const mainImage = images[0] || getImage(book);

  const galleryHTML = mainImage
    ? `
      <div class="details-gallery">

        ${getSafeImageHTML(mainImage, book.title)}

        ${
          images.length > 1
            ? `
              <div class="details-thumbnails">
                ${images.slice(1).map(url =>
                  getSafeImageHTML(url, book.title)
                ).join("")}
              </div>
            `
            : ""
        }

      </div>
    `
    : `
      <div class="details-gallery">
        <div class="details-placeholder">📚</div>
      </div>
    `;

  const sellerPhoto = book.sellerPhoto
    ? getSafeImageHTML(book.sellerPhoto, "Seller")
    : escapeHTML(getInitials(book.sellerUsername || "Seller"));

  const isOwnBook =
    currentUser && book.sellerId === currentUser.uid;

  container.innerHTML = `
    <button
      type="button"
      class="text-btn back-button"
      data-back-home
    >
      ← Back to textbooks
    </button>

    <div class="details-layout">

      ${galleryHTML}

      <div class="details-information">

        <span class="eyebrow">TEXTBOOK DETAILS</span>

        <h1>${escapeHTML(book.title)}</h1>

        <p class="details-subject">
          ${escapeHTML(book.subject || "Textbook")}
        </p>

        <h2 class="details-price">
          ${formatPrice(book.price)}
        </h2>

        <div class="details-tags">
          <span>${escapeHTML(book.condition || "Good")}</span>
          <span>${escapeHTML(book.level || "Not specified")}</span>
        </div>

        <div class="details-description">
          <h3>Description</h3>
          <p>${escapeHTML(book.description || "No description provided.")}</p>
        </div>

        <div class="details-description">
          <h3>Location</h3>
          <p>📍 ${escapeHTML(book.location || "The Gambia")}</p>
        </div>

        <div class="details-seller">

          <div class="seller-avatar">
            ${sellerPhoto}
          </div>

          <div>
            <strong>@${escapeHTML(book.sellerUsername || "seller")}</strong>
            <small>${escapeHTML(book.sellerSchool || "Student seller")}</small>
          </div>

        </div>

        <div class="details-actions">

          ${
            isOwnBook
              ? `
                <button
                  type="button"
                  class="secondary-action full-btn"
                  disabled
                >
                  Your listing
                </button>
              `
              : `
                <button
                  type="button"
                  class="primary-btn full-btn"
                  data-buy-book="${escapeHTML(book.id)}"
                >
                  Buy Now →
                </button>

                <button
                  type="button"
                  class="secondary-action full-btn"
                  data-contact-support
                >
                  Contact BookSwap GM Support
                </button>
              `
          }

        </div>

      </div>

    </div>
  `;

  navigateTo("details");
}


// ======================================================
// OPEN BOOK DETAILS
// ======================================================

document.addEventListener("click", event => {
  const button = event.target.closest("[data-open-book]");

  if (!button) return;

  const bookId = button.dataset.openBook;
  const book = allBooks.find(item => item.id === bookId);

  if (!book) {
    showToast("This textbook could not be found.");
    return;
  }

  renderBookDetails(book);

  window.dispatchEvent(
    new CustomEvent("bookSelected", {
      detail: book
    })
  );
});


// ======================================================
// CHECKOUT
// ======================================================

function renderCheckout(order) {
  const container = document.getElementById("checkoutContent");

  if (!container) return;

  currentOrder = order;

  const paymentSubmitted =
    order.status === "payment_submitted" ||
    order.paymentStatus === "submitted";

  const paymentVerified =
    order.status === "payment_verified" ||
    order.paymentStatus === "verified";

  const paymentRejected =
    order.status === "payment_rejected" ||
    order.paymentStatus === "rejected";

  const imageHTML = order.bookImage
    ? getSafeImageHTML(order.bookImage, order.bookTitle)
    : `<div class="checkout-placeholder">📚</div>`;

  let paymentSection = "";

  if (paymentVerified) {
    paymentSection = `
      <div class="payment-notice">

        <strong>✓ Payment verified</strong>

        <p>
          BookSwap GM has verified your payment.
          Your order is now being processed.
        </p>

      </div>

      ${renderFulfilmentTracker(order)}
    `;

  } else if (paymentSubmitted) {
    paymentSection = `
      <div class="payment-notice">

        <strong>Payment submitted successfully</strong>

        <p>
          Your Wave transaction ID has been received.
          BookSwap GM will manually check the payment.
        </p>

        <p>
          Your order is awaiting payment verification.
          Please do not submit another payment.
        </p>

      </div>

      <div class="checkout-row">
        <span>Submitted transaction ID</span>
        <strong>${escapeHTML(order.waveTransactionId || "")}</strong>
      </div>
    `;

  } else if (paymentRejected) {
    paymentSection = `
      <div class="payment-notice">

        <strong>Payment was not approved</strong>

        <p>
          ${escapeHTML(
            order.rejectionReason ||
            "Please contact BookSwap GM Support for assistance."
          )}
        </p>

      </div>
    `;

  } else {
    paymentSection = `
      <div class="wave-payment-box">

        <span class="eyebrow">PAY BOOKSWAP GM</span>

        <h2>Pay using Wave</h2>

        <p>
          Transfer the exact amount below to the official
          BookSwap GM Wave account.
        </p>

        <div class="wave-number">

          <span>Official Wave number</span>

          <strong>
            ${escapeHTML(BOOKSWAP_WAVE_NUMBER.replace(
              /(\d{3})(\d{3})(\d{3})/,
              "$1 $2 $3"
            ))}
          </strong>

        </div>

        <div class="checkout-total">
          <span>Amount to pay</span>
          <strong>${formatPrice(order.bookPrice)}</strong>
        </div>

        <ol class="payment-instructions">
          <li>Open your Wave application.</li>
          <li>Send ${formatPrice(order.bookPrice)} to the official BookSwap GM number shown above.</li>
          <li>Complete the transfer and keep your transaction reference.</li>
          <li>Return here and enter your Wave transaction ID.</li>
        </ol>

        <div class="payment-notice">

          <strong>Important payment protection</strong>

          <p>
            Pay only the official BookSwap GM account displayed here.
            Do not send money directly to the seller.
          </p>

          <p>
            Submitting a transaction ID does not automatically
            confirm payment. BookSwap GM must verify it manually.
          </p>

        </div>

        <form id="wavePaymentForm">

          <label for="waveTransactionId">
            Wave transaction ID
          </label>

          <input
            type="text"
            id="waveTransactionId"
            name="waveTransactionId"
            placeholder="Enter your Wave transaction ID"
            minlength="4"
            maxlength="120"
            autocomplete="off"
            required
          >

          <button
            type="submit"
            class="primary-btn full-btn"
            id="submitWavePaymentBtn"
          >
            Submit payment reference
          </button>

        </form>

      </div>
    `;
  }

  container.innerHTML = `
    <div class="page-heading">

      <span class="eyebrow">BOOKSWAP GM CHECKOUT</span>

      <h1>Complete your order</h1>

      <p>
        Order reference:
        <strong>${escapeHTML(order.id)}</strong>
      </p>

    </div>

    <div class="checkout-card">

      <h3>Order summary</h3>

      <div class="checkout-book">

        ${imageHTML}

        <div>
          <strong>${escapeHTML(order.bookTitle)}</strong>
          <p>${escapeHTML(order.bookCondition || "Good")}</p>
          <b>${formatPrice(order.bookPrice)}</b>
        </div>

      </div>

      <div class="checkout-row">
        <span>Book price</span>
        <strong>${formatPrice(order.bookPrice)}</strong>
      </div>

      <div class="checkout-row">
        <span>Payment method</span>
        <strong>Wave</strong>
      </div>

      <div class="checkout-total">
        <span>Total payable</span>
        <strong>${formatPrice(order.bookPrice)}</strong>
      </div>

      ${paymentSection}

      <button
        type="button"
        class="secondary-action full-btn"
        data-back-details
      >
        Back to textbook
      </button>

      <button
        type="button"
        class="secondary-action full-btn"
        data-view-orders
      >
        View my orders
      </button>

    </div>
  `;

  navigateTo("checkout");
}


// ======================================================
// BUY NOW — CREATE REAL ORDER
// ======================================================

document.addEventListener("click", async event => {
  const button = event.target.closest("[data-buy-book]");

  if (!button) return;

  const book = allBooks.find(
    item => item.id === button.dataset.buyBook
  );

  if (!book) {
    showToast("This textbook is no longer available.");
    return;
  }

  if (!currentUser) {
    showToast("Please log in before continuing.");
    navigateTo("auth");
    return;
  }

  if (book.sellerId === currentUser.uid) {
    showToast("You cannot buy your own textbook.");
    return;
  }

  if (checkoutBusy) return;

  checkoutBusy = true;
  button.disabled = true;
  button.textContent = "Creating order...";

  try {
    const order = await createPurchaseOrder(
      currentUser.uid,
      book.id
    );

    currentOrder = order;

    await loadBooks();

    renderCheckout(order);

    showToast("Your order has been created.");

  } catch (error) {
    console.error("Order creation error:", error);

    showToast(
      error.message || "Unable to create your order. Please try again."
    );

    button.disabled = false;
    button.textContent = "Buy Now →";

  } finally {
    checkoutBusy = false;
  }
});


// ======================================================
// WAVE PAYMENT SUBMISSION
// ======================================================

document.addEventListener("submit", async event => {
  if (event.target.id !== "wavePaymentForm") return;

  event.preventDefault();

  if (!currentUser || !currentOrder) {
    showToast("Your order session could not be found.");
    return;
  }

  if (checkoutBusy) return;

  const input = document.getElementById("waveTransactionId");
  const button = document.getElementById("submitWavePaymentBtn");

  const transactionId = input?.value.trim() || "";

  if (transactionId.length < 4) {
    showToast("Please enter a valid Wave transaction ID.");
    return;
  }

  checkoutBusy = true;

  if (button) {
    button.disabled = true;
    button.textContent = "Submitting...";
  }

  try {
    await submitWavePayment(
      currentUser.uid,
      currentOrder.id,
      transactionId
    );

    currentOrder = {
      ...currentOrder,
      waveTransactionId: transactionId,
      paymentStatus: "submitted",
      status: "payment_submitted"
    };

    renderCheckout(currentOrder);

    showToast("Payment reference submitted for verification.");

  } catch (error) {
    console.error("Wave payment submission error:", error);

    showToast(
      error.message || "Unable to submit your payment reference."
    );

    if (button) {
      button.disabled = false;
      button.textContent = "Submit payment reference";
    }

  } finally {
    checkoutBusy = false;
  }
});


// ======================================================
// BUYER RECEIPT CONFIRMATION
// ======================================================

document.addEventListener("click", async event => {
  const button = event.target.closest("[data-confirm-receipt]");

  if (!button) return;

  if (!currentUser) {
    showToast("Please log in to confirm receipt.");
    navigateTo("auth");
    return;
  }

  const orderId = button.dataset.confirmReceipt;

  if (!orderId) return;

  if (receiptBusyOrderId) {
    showToast("Please wait. Your previous confirmation is processing.");
    return;
  }

  const confirmed = window.confirm(
    "Please confirm that you have physically received this textbook.\n\n" +
    "Only continue if the book is already in your possession.\n\n" +
    "This confirmation will allow BookSwap GM to proceed with the seller's payout."
  );

  if (!confirmed) return;

  receiptBusyOrderId = orderId;
  button.disabled = true;
  button.textContent = "Confirming receipt...";

  try {
    await confirmOrderReceipt(
      currentUser.uid,
      orderId
    );

    const orders = await getBuyerOrders(currentUser.uid);

    const updatedOrder = orders.find(
      order => order.id === orderId
    );

    if (updatedOrder) {
      if (currentOrder?.id === orderId) {
        currentOrder = updatedOrder;
      }

      if (activePage === "checkout" && currentOrder?.id === orderId) {
        renderCheckout(updatedOrder);
      } else if (activePage === "profile") {
        await renderBuyerOrders();
      }
    } else if (activePage === "profile") {
      await renderBuyerOrders();
    }

    showToast("Thank you. Your receipt has been confirmed.");

  } catch (error) {
    console.error("Receipt confirmation error:", error);

    showToast(
      error.message ||
      "Unable to confirm receipt. Please refresh and try again."
    );

    button.disabled = false;
    button.textContent = "I've received my book";

  } finally {
    receiptBusyOrderId = null;
  }
});


// ======================================================
// BUYER ORDER HISTORY
// ======================================================

async function renderBuyerOrders() {
  const container = document.getElementById("profileContent");

  if (!container || !currentUser) return;

  container.innerHTML = `
    <div class="loading">
      <span class="loading-spinner" aria-hidden="true"></span>
      <p>Loading your orders...</p>
    </div>
  `;

  try {
    const orders = await getBuyerOrders(currentUser.uid);

    container.innerHTML = `
      <div class="page-heading">

        <span class="eyebrow">BOOKSWAP GM</span>

        <h1>My orders</h1>

        <p>
          Track your purchases, payment verification and delivery progress.
        </p>

      </div>

      <button
        type="button"
        class="secondary-action"
        data-return-profile
      >
        ← Back to my profile
      </button>

      <div class="buyer-orders-list">

        ${
          orders.length
            ? orders.map(order => `
                <article class="checkout-card buyer-order-card">

                  <div class="buyer-order-heading">

                    <h3>
                      ${escapeHTML(order.bookTitle || "Textbook order")}
                    </h3>

                    <span class="order-status ${getOrderStatusClass(order.status)}">
                      ${escapeHTML(getOrderStatusLabel(order.status))}
                    </span>

                  </div>

                  <p class="order-reference">
                    Order: ${escapeHTML(order.id)}
                  </p>

                  <div class="checkout-row">
                    <span>Amount</span>
                    <strong>${formatPrice(order.bookPrice)}</strong>
                  </div>

                  <div class="checkout-row">
                    <span>Payment method</span>
                    <strong>Wave</strong>
                  </div>

                  ${
                    order.status === "payment_verified" &&
                    order.paymentStatus === "verified"
                      ? renderFulfilmentTracker(order)
                      : ""
                  }

                  <button
                    type="button"
                    class="primary-btn full-btn"
                    data-reopen-order="${escapeHTML(order.id)}"
                  >
                    View order →
                  </button>

                </article>
              `).join("")
            : `
              <div class="empty-state">

                <span class="empty-state-icon">📚</span>

                <h3>No orders yet</h3>

                <p>
                  Your textbook purchases will appear here.
                </p>

                <button
                  type="button"
                  class="primary-btn"
                  data-page="home"
                >
                  Browse textbooks
                </button>

              </div>
            `
        }

      </div>
    `;

  } catch (error) {
    console.error("Buyer orders loading error:", error);

    container.innerHTML = `
      <div class="empty-state">

        <span class="empty-state-icon">⚠️</span>

        <h3>Unable to load your orders</h3>

        <p>Please try again later.</p>

        <button
          type="button"
          class="primary-btn"
          data-view-orders
        >
          Try again
        </button>

      </div>
    `;
  }
}


// ======================================================
// ORDER HISTORY ACTIONS
// ======================================================

document.addEventListener("click", async event => {
  const viewOrdersButton = event.target.closest("[data-view-orders]");

  if (viewOrdersButton) {
    if (!currentUser) {
      navigateTo("auth");
      return;
    }

    await renderBuyerOrders();
    navigateTo("profile");
    return;
  }

  const reopenButton = event.target.closest("[data-reopen-order]");

  if (reopenButton) {
    if (!currentUser) {
      navigateTo("auth");
      return;
    }

    try {
      const orders = await getBuyerOrders(currentUser.uid);

      const order = orders.find(
        item => item.id === reopenButton.dataset.reopenOrder
      );

      if (!order) {
        showToast("Order could not be found.");
        return;
      }

      currentOrder = order;
      renderCheckout(order);

    } catch (error) {
      console.error(error);
      showToast("Unable to open this order.");
    }

    return;
  }

  if (event.target.closest("[data-return-profile]")) {
    await renderProfile();
  }
});


// ======================================================
// CONTACT BOOKSWAP SUPPORT
// NO BUYER-TO-SELLER MESSAGING
// ======================================================

document.addEventListener("click", event => {
  const button = event.target.closest("[data-contact-support]");

  if (!button) return;

  if (!currentUser) {
    navigateTo("auth");
    return;
  }

  navigateTo("messages");

  showToast(
    "BookSwap GM Support is the contact point for purchase assistance."
  );
});


// ======================================================
// SELLER PROFILE
// ======================================================

async function renderSellerProfile(sellerId, username) {
  const container = document.getElementById("profileContent");

  if (!container) return;

  container.innerHTML = `
    <div class="loading">
      <span class="loading-spinner" aria-hidden="true"></span>
      <p>Loading seller profile...</p>
    </div>
  `;

  let profile = null;

  try {
    if (sellerId) {
      profile = await getUserProfile(sellerId);
    }
  } catch (error) {
    console.error("Seller profile loading error:", error);
  }

  const sellerBooks = allBooks.filter(
    book => book.sellerId === sellerId
  );

  const name =
    profile?.fullName || username || "Student Seller";

  container.innerHTML = `
    <div class="profile-header">

      <div class="profile-avatar-large">

        ${
          profile?.photoURL
            ? getSafeImageHTML(profile.photoURL, name)
            : escapeHTML(getInitials(name))
        }

      </div>

      <div>

        <span class="eyebrow">BOOKSWAP MEMBER</span>

        <h1>${escapeHTML(name)}</h1>

        <p>@${escapeHTML(profile?.username || username || "seller")}</p>

        <p>${escapeHTML(profile?.school || "")}</p>

        <p>📍 ${escapeHTML(profile?.location || "")}</p>

      </div>

    </div>

    <div class="profile-stats">

      <div>
        <strong>${sellerBooks.length}</strong>
        <small>Active listings</small>
      </div>

    </div>

    <div class="section-heading">
      <h2>Textbooks listed</h2>
    </div>

    <div class="book-grid">

      ${
        sellerBooks.length
          ? sellerBooks.map(createBookCard).join("")
          : `
            <div class="empty-state">
              <p>No active listings yet.</p>
            </div>
          `
      }

    </div>
  `;

  navigateTo("profile");
}


// ======================================================
// MY PROFILE
// ======================================================

async function renderProfile() {
  const container = document.getElementById("profileContent");

  if (!container) return;

  if (!currentUser) {
    navigateTo("auth");
    return;
  }

  container.innerHTML = `
    <div class="loading">
      <span class="loading-spinner" aria-hidden="true"></span>
      <p>Loading your profile...</p>
    </div>
  `;

  try {
    currentProfile = await getUserProfile(currentUser.uid);
  } catch (error) {
    console.error("Profile loading error:", error);
  }

  const profile = currentProfile || {};

  const myBooks = allBooks.filter(
    book => book.sellerId === currentUser.uid
  );

  const name =
    profile.fullName ||
    currentUser.displayName ||
    "BookSwap Member";

  container.innerHTML = `
    <div class="profile-header">

      <div class="profile-avatar-large">

        ${
          profile.photoURL
            ? getSafeImageHTML(profile.photoURL, name)
            : escapeHTML(getInitials(name))
        }

      </div>

      <div>

        <span class="eyebrow">MY ACCOUNT</span>

        <h1>${escapeHTML(name)}</h1>

        <p>@${escapeHTML(profile.username || "")}</p>

        <p>${escapeHTML(profile.school || "")}</p>

        <p>📍 ${escapeHTML(profile.location || "")}</p>

      </div>

    </div>

    <div class="profile-stats">

      <div>
        <strong>${myBooks.length}</strong>
        <small>My active listings</small>
      </div>

    </div>

    <div class="profile-actions">

      <button
        type="button"
        class="primary-btn"
        data-page="sell"
      >
        + Sell a textbook
      </button>

      <button
        type="button"
        class="secondary-action"
        data-view-orders
      >
        My orders
      </button>

      <button
        type="button"
        class="secondary-action"
        id="logoutButton"
      >
        Log out
      </button>

    </div>

    <div class="section-heading">
      <h2>My textbooks</h2>
    </div>

    <div class="book-grid">

      ${
        myBooks.length
          ? myBooks.map(createBookCard).join("")
          : `
            <div class="empty-state">

              <span class="empty-state-icon">📚</span>

              <h3>No listings yet</h3>

              <p>Your textbooks will appear here.</p>

              <button
                type="button"
                class="primary-btn"
                data-page="sell"
              >
                List your first textbook
              </button>

            </div>
          `
      }

    </div>
  `;

  document.getElementById("logoutButton")?.addEventListener(
    "click",
    async () => {
      const { logoutUser } = await import("./auth.js");

      try {
        await logoutUser();
        showToast("You have logged out.");
        navigateTo("home");
      } catch (error) {
        showToast(error.message || "Unable to log out.");
      }
    }
  );
}


// ======================================================
// AUTHENTICATION STATE
// ======================================================

function setupAuthentication() {
  watchAuthState(async user => {
    currentUser = user;
    currentProfile = null;

    document.body.classList.toggle(
      "logged-in",
      Boolean(user)
    );

    const shortcut =
      document.getElementById("profileShortcut");

    if (shortcut) {
      shortcut.textContent = user
        ? getInitials(user.displayName || "User")
        : "?";

      shortcut.dataset.page = user ? "profile" : "auth";
    }

    if (user) {
      try {
        currentProfile = await getUserProfile(user.uid);
      } catch (error) {
        console.error("Could not load profile:", error);
      }
    }

    window.dispatchEvent(
      new CustomEvent("bookswapAuthChanged", {
        detail: {
          user,
          profile: currentProfile
        }
      })
    );

    if (user && activePage === "profile") {
      renderProfile();
    }

    if (
      !user &&
      ["sell", "messages", "profile"].includes(activePage)
    ) {
      navigateTo("auth");
    }
  });
}


// ======================================================
// PAGE BACK BUTTONS
// ======================================================

document.addEventListener("click", event => {
  if (event.target.closest("[data-back-home]")) {
    navigateTo("home");
  }

  if (event.target.closest("[data-back-details]")) {
    if (selectedBook) {
      renderBookDetails(selectedBook);
    } else {
      navigateTo("home");
    }
  }
});


// ======================================================
// RETRY FIRESTORE LOADING
// ======================================================

document.addEventListener("click", event => {
  const button = event.target.closest("[data-retry-books]");

  if (!button) return;

  loadBooks();
});


// ======================================================
// NOTIFICATIONS
// ======================================================

// Notification button behaviour is handled by the separate
// js/notifications.js module.
//
// Do not attach another click handler here. This prevents
// the old placeholder toast from interfering with the
// working notification dropdown.


// ======================================================
// NEW LISTING EVENT
// ======================================================

window.addEventListener(
  "bookswap:listing-published",
  async () => {
    await loadBooks();

    navigateTo("home");

    showToast("Your new textbook is now on the marketplace.");
  }
);


// ======================================================
// OTHER GLOBAL EVENTS
// ======================================================

window.addEventListener("bookSelected", event => {
  selectedBook = event.detail;
});

window.addEventListener("bookswapAuthChanged", event => {
  currentUser = event.detail.user;
});


// ======================================================
// APPLICATION STARTUP
// ======================================================

function startApp() {
  setupNavigation();
  setupSearch();
  setupCategories();
  setupAuthentication();

  loadBooks();
}

startApp();


// ======================================================
// EXPORTS
// ======================================================

export {
  currentUser,
  currentProfile,
  selectedBook,
  allBooks,
  loadBooks,
  filterBooks,
  navigateTo,
  renderProfile,
  renderSellerProfile,
  renderBuyerOrders
};

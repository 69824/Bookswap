import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  limit,
  where,
  runTransaction,
  serverTimestamp,
  setDoc
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

import { db } from "./firebase-config.js";

// ==========================================
// CONSTANTS
// ==========================================

export const BOOKSWAP_WAVE_NUMBER = "872733384";
export const BOOKSWAP_COMMISSION_RATE = 0.05;
export const SELLER_SHARE_RATE = 0.95;

export const FULFILMENT_STATUSES = [
  "awaiting_fulfilment",
  "ready_for_collection",
  "dispatched",
  "completed"
];

export const SUPPORT_CATEGORIES = [
  "payment",
  "order",
  "delivery",
  "account",
  "other"
];

export const SUPPORT_STATUSES = [
  "open",
  "in_progress",
  "awaiting_customer",
  "resolved",
  "closed"
];

// ==========================================
// GENERAL HELPERS
// ==========================================

function sortNewestFirst(items) {
  return items.sort((a, b) => {
    const dateA = a.createdAt?.toMillis?.() || 0;
    const dateB = b.createdAt?.toMillis?.() || 0;
    return dateB - dateA;
  });
}

function calculatePaymentBreakdown(price) {
  const amount = Number(price);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Invalid book price.");
  }

  const commission = Math.round(
    amount * BOOKSWAP_COMMISSION_RATE * 100
  ) / 100;

  const sellerAmount = Math.round(
    (amount - commission) * 100
  ) / 100;

  return {
    bookPrice: amount,
    commissionRate: BOOKSWAP_COMMISSION_RATE,
    commissionAmount: commission,
    sellerAmount,
    currency: "GMD"
  };
}

function cleanText(value, maxLength = 500) {
  return String(value || "").trim().slice(0, maxLength);
}

// ==========================================
// NOTIFICATION HELPER
// ==========================================

function createNotification(
  transaction,
  recipientId,
  notification
) {
  if (!recipientId) {
    throw new Error("Notification recipient is missing.");
  }

  const notificationRef = doc(
    collection(db, "users", recipientId, "notifications")
  );

  transaction.set(notificationRef, {
    recipientId,
    type: notification.type,
    title: cleanText(notification.title, 120),
    message: cleanText(notification.message, 500),
    orderId: notification.orderId,
    read: false,
    createdAt: serverTimestamp()
  });

  return notificationRef.id;
}

// ==========================================
// USER NOTIFICATIONS
// ==========================================

export async function getUserNotifications(userId) {
  if (!userId) {
    throw new Error("User ID is required.");
  }

  const notificationsQuery = query(
    collection(db, "users", userId, "notifications"),
    limit(100)
  );

  const snapshot = await getDocs(notificationsQuery);

  const notifications = snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  return sortNewestFirst(notifications);
}

export async function getUnreadNotificationCount(userId) {
  if (!userId) {
    throw new Error("User ID is required.");
  }

  const unreadQuery = query(
    collection(db, "users", userId, "notifications"),
    where("read", "==", false),
    limit(100)
  );

  const snapshot = await getDocs(unreadQuery);

  return snapshot.size;
}

export async function markNotificationAsRead(
  userId,
  notificationId
) {
  if (!userId || !notificationId) {
    throw new Error("User and notification IDs are required.");
  }

  const notificationRef = doc(
    db,
    "users",
    userId,
    "notifications",
    notificationId
  );

  const snapshot = await getDoc(notificationRef);

  if (!snapshot.exists()) {
    throw new Error("Notification not found.");
  }

  if (snapshot.data().read === true) {
    return true;
  }

  await updateDoc(notificationRef, {
    read: true
  });

  return true;
}

export async function markAllNotificationsAsRead(userId) {
  if (!userId) {
    throw new Error("User ID is required.");
  }

  const unreadQuery = query(
    collection(db, "users", userId, "notifications"),
    where("read", "==", false),
    limit(100)
  );

  const snapshot = await getDocs(unreadQuery);

  for (const item of snapshot.docs) {
    await updateDoc(item.ref, {
      read: true
    });
  }

  return snapshot.size;
}

// ==========================================
// APPROVED REGISTRATION LOOKUP
// ==========================================

export async function getApprovedRegistrationData(email) {
  const normalizedEmail = cleanText(email, 150).toLowerCase();

  if (!normalizedEmail) {
    throw new Error("Email address is required.");
  }

  const approvalRef = doc(
    db,
    "approvedEmails",
    normalizedEmail
  );

  const snapshot = await getDoc(approvalRef);

  if (!snapshot.exists()) {
    throw new Error(
      "This email has not been approved for BookSwap GM registration. Please contact BookSwap GM if you believe this is a mistake."
    );
  }

  const approval = snapshot.data();

  if (
    approval.status !== "approved" ||
    approval.email !== normalizedEmail
  ) {
    throw new Error(
      "Your registration approval could not be confirmed."
    );
  }

  return approval;
}

// ==========================================
// USER PROFILES
// ==========================================

export async function createUserProfile(userId, profile) {
  if (!userId || !profile) {
    throw new Error("User and profile information are required.");
  }

  const username = cleanText(profile.username, 20).toLowerCase();
  const phone = cleanText(profile.phone, 30);

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    throw new Error(
      "Username must be 3–20 characters and contain only letters, numbers or underscores."
    );
  }

  if (!phone) {
    throw new Error("Please provide your phone number.");
  }

  const usernameRef = doc(db, "usernames", username);
  const userRef = doc(db, "users", userId);
  const privateRef = doc(db, "sellerPrivate", userId);

  await runTransaction(db, async (transaction) => {
    const usernameDoc = await transaction.get(usernameRef);
    const userDoc = await transaction.get(userRef);

    if (usernameDoc.exists()) {
      throw new Error("That username is already taken.");
    }

    if (userDoc.exists()) {
      throw new Error("A profile already exists for this account.");
    }

    transaction.set(usernameRef, {
      userId,
      createdAt: serverTimestamp()
    });

    transaction.set(userRef, {
      username,
      fullName: cleanText(profile.fullName, 120),
      email: cleanText(profile.email, 150).toLowerCase(),
      bio: cleanText(profile.bio, 500),
      school: cleanText(profile.school, 150),
      location: cleanText(profile.location, 120),
      photoURL: cleanText(profile.photoURL, 1000),
      createdAt: serverTimestamp()
    });

    transaction.set(privateRef, {
      userId,
      phone,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  });

  return true;
}

export async function getUserProfile(userId) {
  const snapshot = await getDoc(doc(db, "users", userId));
  return snapshot.exists() ? snapshot.data() : null;
}

export async function updateUserProfile(userId, changes) {
  const allowedFields = [
    "fullName",
    "bio",
    "school",
    "location",
    "photoURL"
  ];

  const safeChanges = {};

  for (const field of allowedFields) {
    if (changes[field] !== undefined) {
      safeChanges[field] = changes[field];
    }
  }

  await updateDoc(doc(db, "users", userId), {
    ...safeChanges,
    updatedAt: serverTimestamp()
  });
}

// ==========================================
// PRIVATE SELLER / BUYER CONTACT INFORMATION
// ==========================================

export async function getSellerPrivateDetails(userId) {
  if (!userId) {
    throw new Error("User ID is required.");
  }

  const snapshot = await getDoc(
    doc(db, "sellerPrivate", userId)
  );

  if (!snapshot.exists()) {
    return null;
  }

  return {
    id: snapshot.id,
    ...snapshot.data()
  };
}

export async function updateSellerPhone(userId, phone) {
  if (!userId) {
    throw new Error("User ID is required.");
  }

  const cleanPhone = cleanText(phone, 30);

  if (!cleanPhone) {
    throw new Error("Please enter a valid phone number.");
  }

  await updateDoc(
    doc(db, "sellerPrivate", userId),
    {
      phone: cleanPhone,
      updatedAt: serverTimestamp()
    }
  );

  return true;
}

// ==========================================
// BOOK LISTINGS
// ==========================================

export async function createBookListing(userId, bookData) {
  if (
    !bookData.title ||
    !bookData.subject ||
    bookData.price === undefined
  ) {
    throw new Error(
      "Please provide the book title, subject and price."
    );
  }

  const price = Number(bookData.price);

  if (!Number.isFinite(price) || price <= 0) {
    throw new Error("Enter a valid selling price.");
  }

  const profile = await getUserProfile(userId);

  if (!profile) {
    throw new Error(
      "Your user profile could not be found. Please complete your profile first."
    );
  }

  const listing = {
    title: bookData.title.trim(),
    subject: bookData.subject.trim(),
    description: bookData.description || "",
    price,
    currency: "GMD",
    condition: bookData.condition || "Good",
    level: bookData.level || "Junior Secondary",
    location: bookData.location || profile.location || "",
    school: bookData.school || profile.school || "",
    images: bookData.images || [],
    image: bookData.images?.[0] || "",
    sellerId: userId,
    sellerUsername: profile.username,
    sellerPhoto: profile.photoURL || "",
    sellerSchool: profile.school || "",
    status: "active",
    likes: 0,
    likesCount: 0,
    savesCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  return await addDoc(collection(db, "books"), listing);
}

export async function getBookListings() {
  const booksQuery = query(
    collection(db, "books"),
    where("status", "==", "active"),
    limit(100)
  );

  const snapshot = await getDocs(booksQuery);

  const books = snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  return sortNewestFirst(books);
}

export async function getBookById(bookId) {
  const snapshot = await getDoc(doc(db, "books", bookId));

  if (!snapshot.exists()) return null;

  return {
    id: snapshot.id,
    ...snapshot.data()
  };
}

export async function updateBookListing(
  bookId,
  userId,
  changes
) {
  const bookRef = doc(db, "books", bookId);
  const snapshot = await getDoc(bookRef);

  if (!snapshot.exists()) {
    throw new Error("This listing does not exist.");
  }

  if (snapshot.data().sellerId !== userId) {
    throw new Error("You can only edit your own listings.");
  }

  if (
    snapshot.data().status === "payment_pending" ||
    snapshot.data().status === "sold"
  ) {
    throw new Error(
      "This book cannot be edited while a purchase is pending or completed."
    );
  }

  const allowedFields = [
    "title",
    "subject",
    "description",
    "price",
    "condition",
    "level",
    "location",
    "school",
    "images",
    "image"
  ];

  const safeChanges = {};

  for (const field of allowedFields) {
    if (changes[field] !== undefined) {
      safeChanges[field] = changes[field];
    }
  }

  if (changes.status !== undefined) {
    if (changes.status !== "active") {
      throw new Error(
        "Only BookSwap GM administrators can mark a book as sold."
      );
    }

    safeChanges.status = "active";
  }

  if (
    safeChanges.price !== undefined &&
    (!Number.isFinite(Number(safeChanges.price)) ||
      Number(safeChanges.price) <= 0)
  ) {
    throw new Error("Enter a valid selling price.");
  }

  await updateDoc(bookRef, {
    ...safeChanges,
    updatedAt: serverTimestamp()
  });
}

export async function deleteBookListing(bookId, userId) {
  const bookRef = doc(db, "books", bookId);
  const snapshot = await getDoc(bookRef);

  if (!snapshot.exists()) return;

  if (snapshot.data().sellerId !== userId) {
    throw new Error("You can only delete your own listings.");
  }

  if (
    snapshot.data().status === "payment_pending" ||
    snapshot.data().status === "sold"
  ) {
    throw new Error(
      "This book cannot be deleted while a purchase is pending or completed."
    );
  }

  await deleteDoc(bookRef);
}

export async function getMyListings(userId) {
  const listingsQuery = query(
    collection(db, "books"),
    where("sellerId", "==", userId),
    limit(100)
  );

  const snapshot = await getDocs(listingsQuery);

  const listings = snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  return sortNewestFirst(listings);
}

export async function markBookAsSold() {
  throw new Error(
    "Books are marked sold only after BookSwap GM verifies the buyer's payment."
  );
}

// ==========================================
// SAVED BOOKS
// ==========================================

export async function saveBook(userId, bookId) {
  await setDoc(
    doc(db, "users", userId, "savedBooks", bookId),
    {
      bookId,
      savedAt: serverTimestamp()
    }
  );
}

export async function unsaveBook(userId, bookId) {
  await deleteDoc(
    doc(db, "users", userId, "savedBooks", bookId)
  );
}

export async function getSavedBooks(userId) {
  const savedQuery = query(
    collection(db, "users", userId, "savedBooks"),
    limit(100)
  );

  const snapshot = await getDocs(savedQuery);

  const books = await Promise.all(
    snapshot.docs.map((item) => getBookById(item.id))
  );

  return sortNewestFirst(
    books.filter((book) => book !== null)
  );
}

// ==========================================
// BUYER CHECKOUT
// ==========================================

export async function createPurchaseOrder(buyerId, bookId) {
  if (!buyerId || !bookId) {
    throw new Error("Buyer and book information are required.");
  }

  const bookRef = doc(db, "books", bookId);
  const buyerRef = doc(db, "users", buyerId);

  // The buyer can read their own private contact information.
  const buyerPrivateRef = doc(
    db,
    "sellerPrivate",
    buyerId
  );

  const orderRef = doc(collection(db, "orders"));

  let createdOrder = null;

  await runTransaction(db, async (transaction) => {
    const bookSnapshot = await transaction.get(bookRef);
    const buyerSnapshot = await transaction.get(buyerRef);
    const buyerPrivateSnapshot = await transaction.get(
      buyerPrivateRef
    );

    if (!bookSnapshot.exists()) {
      throw new Error("This textbook is no longer available.");
    }

    if (!buyerSnapshot.exists()) {
      throw new Error("Please complete your account profile first.");
    }

    if (!buyerPrivateSnapshot.exists()) {
      throw new Error(
        "Your phone number could not be found. Please update your account contact information before placing an order."
      );
    }

    const book = bookSnapshot.data();
    const buyer = buyerSnapshot.data();
    const buyerPrivate = buyerPrivateSnapshot.data();

    const buyerPhone = cleanText(
      buyerPrivate.phone,
      30
    );

    if (!buyerPhone) {
      throw new Error(
        "Please add a valid phone number to your account before placing an order."
      );
    }

    if (book.status !== "active") {
      throw new Error(
        "Sorry, this textbook is no longer available for purchase."
      );
    }

    if (book.sellerId === buyerId) {
      throw new Error("You cannot purchase your own textbook.");
    }

    const breakdown = calculatePaymentBreakdown(book.price);

    createdOrder = {
      orderId: orderRef.id,
      bookId,
      bookTitle: book.title || "",
      bookImage: book.image || book.images?.[0] || "",
      bookSubject: book.subject || "",
      bookCondition: book.condition || "",
      bookLevel: book.level || "",

      buyerId,
      buyerName: buyer.fullName || "",
      buyerUsername: buyer.username || "",
      buyerEmail: buyer.email || "",
      buyerPhone,
      buyerLocation: buyer.location || "",

      sellerId: book.sellerId,
      sellerUsername: book.sellerUsername || "",
      sellerName: book.sellerName || "",

      ...breakdown,

      paymentMethod: "Wave",
      waveNumber: BOOKSWAP_WAVE_NUMBER,
      waveTransactionId: "",
      paymentStatus: "not_submitted",
      status: "awaiting_payment",
      payoutStatus: "not_due",
      payoutId: "",

      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };

    transaction.set(orderRef, createdOrder);

    transaction.update(bookRef, {
      status: "payment_pending",
      reservedBy: buyerId,
      reservedOrderId: orderRef.id,
      reservedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  });

  return {
    id: orderRef.id,
    ...createdOrder
  };
}

// ==========================================
// BUYER SUBMITS WAVE TRANSACTION ID
// ==========================================

export async function submitWavePayment(
  buyerId,
  orderId,
  transactionId
) {
  const cleanTransactionId = cleanText(transactionId, 120);

  if (cleanTransactionId.length < 4) {
    throw new Error("Please enter a valid Wave transaction ID.");
  }

  const orderRef = doc(db, "orders", orderId);

  await runTransaction(db, async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);

    if (!orderSnapshot.exists()) {
      throw new Error("This order could not be found.");
    }

    const order = orderSnapshot.data();

    if (order.buyerId !== buyerId) {
      throw new Error(
        "You cannot submit payment for another buyer's order."
      );
    }

    if (order.status !== "awaiting_payment") {
      throw new Error(
        "This order is not awaiting a payment submission."
      );
    }

    if (order.paymentStatus === "verified") {
      throw new Error("This payment has already been verified.");
    }

    transaction.update(orderRef, {
      waveTransactionId: cleanTransactionId,
      paymentMethod: "Wave",
      paymentStatus: "submitted",
      status: "payment_submitted",
      paymentSubmittedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  });

  return true;
}

// ==========================================
// BUYER: CONFIRM RECEIPT
// ==========================================

export async function confirmOrderReceipt(
  buyerId,
  orderId
) {
  if (!buyerId || !orderId) {
    throw new Error(
      "Buyer and order information are required."
    );
  }

  const orderRef = doc(db, "orders", orderId);

  await runTransaction(db, async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);

    if (!orderSnapshot.exists()) {
      throw new Error("This order could not be found.");
    }

    const order = orderSnapshot.data();

    if (order.buyerId !== buyerId) {
      throw new Error(
        "You cannot confirm receipt for another buyer's order."
      );
    }

    if (
      order.status !== "payment_verified" ||
      order.paymentStatus !== "verified"
    ) {
      throw new Error(
        "Receipt can only be confirmed after payment verification."
      );
    }

    const allowedStatuses = [
      "ready_for_collection",
      "dispatched",
      "completed"
    ];

    if (!allowedStatuses.includes(order.fulfilmentStatus)) {
      throw new Error(
        "Your textbook is not yet ready for collection or delivery."
      );
    }

    if (
      order.receiptStatus === "confirmed" ||
      order.receiptConfirmed === true
    ) {
      throw new Error(
        "You have already confirmed receipt of this textbook."
      );
    }

    transaction.update(orderRef, {
      receiptStatus: "confirmed",
      receiptConfirmed: true,
      receiptConfirmedBy: buyerId,
      receiptConfirmedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  });

  return true;
}

// ==========================================
// BUYER ORDER HISTORY
// ==========================================

export async function getBuyerOrders(buyerId) {
  const ordersQuery = query(
    collection(db, "orders"),
    where("buyerId", "==", buyerId),
    limit(100)
  );

  const snapshot = await getDocs(ordersQuery);

  const orders = snapshot.docs.map((item) => {
    const data = item.data();

    return {
      id: item.id,
      ...data,
      fulfilmentStatus:
        data.fulfilmentStatus || (
          data.paymentStatus === "verified"
            ? "awaiting_fulfilment"
            : ""
        ),
      receiptStatus: data.receiptStatus || "not_confirmed",
      receiptConfirmed: data.receiptConfirmed === true
    };
  });

  return sortNewestFirst(orders);
}

// ==========================================
// ADMIN: GET PAYMENT SUBMISSIONS
// ==========================================

export async function getPendingPaymentOrders() {
  const pendingQuery = query(
    collection(db, "orders"),
    where("status", "==", "payment_submitted"),
    limit(100)
  );

  const snapshot = await getDocs(pendingQuery);

  const orders = snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  return sortNewestFirst(orders);
}

// ==========================================
// ADMIN: GET ALL ORDERS
// ==========================================

export async function getAllOrders() {
  const ordersQuery = query(
    collection(db, "orders"),
    limit(200)
  );

  const snapshot = await getDocs(ordersQuery);

  const orders = snapshot.docs.map((item) => {
    const data = item.data();

    return {
      id: item.id,
      ...data,
      fulfilmentStatus:
        data.fulfilmentStatus || (
          data.paymentStatus === "verified"
            ? "awaiting_fulfilment"
            : ""
        ),
      receiptStatus: data.receiptStatus || "not_confirmed",
      receiptConfirmed: data.receiptConfirmed === true
    };
  });

  return sortNewestFirst(orders);
}

// ==========================================
// ADMIN: VERIFY WAVE PAYMENT
// ==========================================

export async function verifyWavePayment(
  orderId,
  adminId,
  verificationNote = ""
) {
  if (!adminId) {
    throw new Error("Administrator identity is required.");
  }

  const orderRef = doc(db, "orders", orderId);

  let payoutId = "";

  await runTransaction(db, async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);

    if (!orderSnapshot.exists()) {
      throw new Error("Order not found.");
    }

    const order = orderSnapshot.data();

    if (order.status !== "payment_submitted") {
      throw new Error(
        "Only submitted payments can be verified."
      );
    }

    if (!order.waveTransactionId) {
      throw new Error("This order has no Wave transaction ID.");
    }

    const bookRef = doc(db, "books", order.bookId);
    const payoutRef = doc(db, "sellerPayouts", orderId);

    const bookSnapshot = await transaction.get(bookRef);
    const payoutSnapshot = await transaction.get(payoutRef);

    if (!bookSnapshot.exists()) {
      throw new Error("The textbook listing could not be found.");
    }

    const book = bookSnapshot.data();

    if (
      book.status !== "payment_pending" ||
      book.reservedOrderId !== orderId ||
      book.reservedBy !== order.buyerId
    ) {
      throw new Error(
        "The textbook reservation does not match this order."
      );
    }

    if (payoutSnapshot.exists()) {
      throw new Error(
        "A payout record already exists for this order."
      );
    }

    payoutId = payoutRef.id;

    transaction.update(orderRef, {
      status: "payment_verified",
      paymentStatus: "verified",
      paymentVerifiedAt: serverTimestamp(),
      verifiedBy: adminId,
      verificationNote: cleanText(verificationNote, 500),
      fulfilmentStatus: "awaiting_fulfilment",
      fulfilmentUpdatedAt: serverTimestamp(),
      fulfilmentUpdatedBy: adminId,
      payoutStatus: "pending",
      payoutId,
      updatedAt: serverTimestamp()
    });

    transaction.update(bookRef, {
      status: "sold",
      soldTo: order.buyerId,
      soldOrderId: orderId,
      soldAt: serverTimestamp(),
      reservedBy: null,
      reservedOrderId: null,
      updatedAt: serverTimestamp()
    });

    transaction.set(payoutRef, {
      orderId,
      bookId: order.bookId,
      bookTitle: order.bookTitle,
      sellerId: order.sellerId,
      sellerUsername: order.sellerUsername || "",
      buyerId: order.buyerId,
      grossAmount: order.bookPrice,
      commissionRate: order.commissionRate,
      commissionAmount: order.commissionAmount,
      sellerAmount: order.sellerAmount,
      currency: "GMD",
      status: "pending",
      verifiedBy: adminId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    createNotification(
      transaction,
      order.buyerId,
      {
        type: "payment_verified",
        title: "Payment verified",
        message: `Your Wave payment for "${order.bookTitle}" has been verified successfully. BookSwap GM will update you about collection or delivery.`,
        orderId
      }
    );

    createNotification(
      transaction,
      order.sellerId,
      {
        type: "book_sold",
        title: "Your textbook has been sold",
        message: `Your textbook "${order.bookTitle}" has been purchased. The buyer's payment has been verified by BookSwap GM.`,
        orderId
      }
    );
  });

  return {
    success: true,
    payoutId
  };
}

// ==========================================
// ADMIN: UPDATE ORDER FULFILMENT
// ==========================================

export async function updateOrderFulfilment(
  orderId,
  adminId,
  newStatus,
  fulfilmentNote = ""
) {
  if (!adminId) {
    throw new Error("Administrator identity is required.");
  }

  if (!FULFILMENT_STATUSES.includes(newStatus)) {
    throw new Error("Invalid fulfilment status.");
  }

  const orderRef = doc(db, "orders", orderId);

  await runTransaction(db, async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);

    if (!orderSnapshot.exists()) {
      throw new Error("Order not found.");
    }

    const order = orderSnapshot.data();

    if (
      order.status !== "payment_verified" ||
      order.paymentStatus !== "verified"
    ) {
      throw new Error(
        "Only orders with verified payments can be updated for fulfilment."
      );
    }

    const currentStatus =
      order.fulfilmentStatus || "awaiting_fulfilment";

    const currentIndex =
      FULFILMENT_STATUSES.indexOf(currentStatus);

    const newIndex =
      FULFILMENT_STATUSES.indexOf(newStatus);

    if (currentIndex === -1) {
      throw new Error(
        "The existing fulfilment status is invalid."
      );
    }

    if (newIndex < currentIndex) {
      throw new Error(
        "Fulfilment cannot be moved backwards to an earlier stage."
      );
    }

    transaction.update(orderRef, {
      fulfilmentStatus: newStatus,
      fulfilmentNote: cleanText(fulfilmentNote, 500),
      fulfilmentUpdatedAt: serverTimestamp(),
      fulfilmentUpdatedBy: adminId,
      updatedAt: serverTimestamp()
    });

    if (newStatus !== currentStatus) {
      const fulfilmentMessages = {
        awaiting_fulfilment:
          "Your payment is verified. BookSwap GM is preparing your textbook.",
        ready_for_collection:
          "Your textbook is ready for collection. Please check your order details.",
        dispatched:
          "Your textbook has been dispatched. Please check your order details.",
        completed:
          "Your textbook fulfilment has been marked as completed."
      };

      createNotification(
        transaction,
        order.buyerId,
        {
          type: "fulfilment_update",
          title: "Order update",
          message: fulfilmentMessages[newStatus],
          orderId
        }
      );
    }
  });

  return true;
}

// ==========================================
// ADMIN: REJECT PAYMENT
// ==========================================

export async function rejectWavePayment(
  orderId,
  adminId,
  rejectionReason
) {
  if (!adminId) {
    throw new Error("Administrator identity is required.");
  }

  const reason = cleanText(rejectionReason, 500);

  if (!reason) {
    throw new Error("Please provide a reason for rejection.");
  }

  const orderRef = doc(db, "orders", orderId);

  await runTransaction(db, async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);

    if (!orderSnapshot.exists()) {
      throw new Error("Order not found.");
    }

    const order = orderSnapshot.data();

    if (order.status !== "payment_submitted") {
      throw new Error(
        "Only submitted payments can be rejected."
      );
    }

    const bookRef = doc(db, "books", order.bookId);
    const bookSnapshot = await transaction.get(bookRef);

    if (!bookSnapshot.exists()) {
      throw new Error(
        "The textbook listing could not be found."
      );
    }

    const book = bookSnapshot.data();

    if (
      book.status === "payment_pending" &&
      book.reservedOrderId === orderId
    ) {
      transaction.update(bookRef, {
        status: "active",
        reservedBy: null,
        reservedOrderId: null,
        reservedAt: null,
        updatedAt: serverTimestamp()
      });
    }

    transaction.update(orderRef, {
      status: "payment_rejected",
      paymentStatus: "rejected",
      rejectionReason: reason,
      rejectedBy: adminId,
      rejectedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    createNotification(
      transaction,
      order.buyerId,
      {
        type: "payment_rejected",
        title: "Payment could not be verified",
        message: `Your payment for "${order.bookTitle}" was not approved. Reason: ${reason}`,
        orderId
      }
    );
  });

  return true;
}

// ==========================================
// SELLER: GET PAYOUT HISTORY
// ==========================================

export async function getSellerPayouts(sellerId) {
  const payoutsQuery = query(
    collection(db, "sellerPayouts"),
    where("sellerId", "==", sellerId),
    limit(100)
  );

  const snapshot = await getDocs(payoutsQuery);

  const payouts = snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  return sortNewestFirst(payouts);
}

// ==========================================
// ADMIN: GET ALL SELLER PAYOUTS
// ==========================================

export async function getAllSellerPayouts() {
  const payoutsQuery = query(
    collection(db, "sellerPayouts"),
    limit(200)
  );

  const snapshot = await getDocs(payoutsQuery);

  const payouts = snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  return sortNewestFirst(payouts);
}

// ==========================================
// ADMIN: RECORD SELLER PAYOUT
// ==========================================

export async function markSellerPayoutPaid(
  payoutId,
  adminId,
  payoutReference = ""
) {
  if (!adminId) {
    throw new Error("Administrator identity is required.");
  }

  const cleanReference = cleanText(payoutReference, 120);

  if (!cleanReference) {
    throw new Error(
      "Please enter the Wave payout reference before recording payment."
    );
  }

  const payoutRef = doc(db, "sellerPayouts", payoutId);

  await runTransaction(db, async (transaction) => {
    const payoutSnapshot = await transaction.get(payoutRef);

    if (!payoutSnapshot.exists()) {
      throw new Error("Seller payout record not found.");
    }

    const payout = payoutSnapshot.data();

    if (payout.status !== "pending") {
      throw new Error("This payout is not pending.");
    }

    if (!payout.orderId) {
      throw new Error(
        "The payout does not have a valid order reference."
      );
    }

    const orderRef = doc(db, "orders", payout.orderId);
    const orderSnapshot = await transaction.get(orderRef);

    if (!orderSnapshot.exists()) {
      throw new Error(
        "The related order could not be found."
      );
    }

    const order = orderSnapshot.data();

    if (
      order.paymentStatus !== "verified" ||
      order.status !== "payment_verified"
    ) {
      throw new Error(
        "The related order does not have a verified payment."
      );
    }

    if (
      order.receiptStatus !== "confirmed" ||
      order.receiptConfirmed !== true ||
      order.receiptConfirmedBy !== order.buyerId
    ) {
      throw new Error(
        "Seller payout is blocked. The buyer must confirm receipt of the textbook first."
      );
    }

    if (order.payoutStatus === "paid") {
      throw new Error(
        "This order's seller payout has already been recorded as paid."
      );
    }

    if (
      Number(payout.sellerAmount) !==
      Number(order.sellerAmount)
    ) {
      throw new Error(
        "The payout amount does not match the verified order."
      );
    }

    transaction.update(payoutRef, {
      status: "paid",
      paidBy: adminId,
      payoutReference: cleanReference,
      paidAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    transaction.update(orderRef, {
      payoutStatus: "paid",
      payoutPaidAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    createNotification(
      transaction,
      order.sellerId,
      {
        type: "payout_paid",
        title: "Seller payout recorded",
        message: `Your payout of GMD ${Number(order.sellerAmount).toFixed(2)} for "${order.bookTitle}" has been recorded by BookSwap GM.`,
        orderId: order.orderId || payout.orderId
      }
    );
  });

  return true;
}

// ==========================================
// BOOKSWAP CUSTOMER CARE
// ==========================================

export async function createSupportTicket(
  customerId,
  customerProfile,
  ticketData
) {
  if (!customerId) {
    throw new Error("Please sign in to contact BookSwap GM Support.");
  }

  const customerName = cleanText(
    customerProfile?.fullName || customerProfile?.username,
    120
  );

  const customerEmail = cleanText(
    customerProfile?.email,
    150
  );

  const category = cleanText(ticketData?.category, 30);
  const subject = cleanText(ticketData?.subject, 150);
  const message = cleanText(ticketData?.message, 2000);
  const orderId = cleanText(ticketData?.orderId, 120);

  if (!SUPPORT_CATEGORIES.includes(category)) {
    throw new Error("Please select a valid support category.");
  }

  if (subject.length < 3) {
    throw new Error("Please enter a subject of at least 3 characters.");
  }

  if (!message) {
    throw new Error("Please enter your support message.");
  }

  const ticketRef = doc(collection(db, "supportTickets"));
  const firstMessageRef = doc(
    collection(db, "supportTickets", ticketRef.id, "messages")
  );

  await runTransaction(db, async (transaction) => {
    transaction.set(ticketRef, {
      customerId,
      customerName,
      customerEmail,
      category,
      subject,
      orderId,
      status: "open",
      lastMessage: message,
      lastMessageBy: "customer",
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    transaction.set(firstMessageRef, {
      senderId: customerId,
      senderRole: "customer",
      senderName: customerName || "Customer",
      text: message,
      createdAt: serverTimestamp()
    });
  });

  return {
    id: ticketRef.id,
    ticketId: ticketRef.id,
    customerId,
    customerName,
    customerEmail,
    category,
    subject,
    orderId,
    status: "open",
    lastMessage: message
  };
}

export async function getCustomerSupportTickets(customerId) {
  if (!customerId) {
    throw new Error("Customer ID is required.");
  }

  const ticketsQuery = query(
    collection(db, "supportTickets"),
    where("customerId", "==", customerId),
    limit(100)
  );

  const snapshot = await getDocs(ticketsQuery);

  const tickets = snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  return sortNewestFirst(tickets);
}

export async function getAllSupportTickets() {
  const ticketsQuery = query(
    collection(db, "supportTickets"),
    limit(200)
  );

  const snapshot = await getDocs(ticketsQuery);

  const tickets = snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  return sortNewestFirst(tickets);
}

export async function getSupportMessages(ticketId) {
  if (!ticketId) {
    throw new Error("Support ticket ID is required.");
  }

  const messagesQuery = query(
    collection(db, "supportTickets", ticketId, "messages"),
    limit(200)
  );

  const snapshot = await getDocs(messagesQuery);

  const messages = snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  return messages.sort((a, b) => {
    const dateA = a.createdAt?.toMillis?.() || 0;
    const dateB = b.createdAt?.toMillis?.() || 0;
    return dateA - dateB;
  });
}

export async function sendSupportMessage(
  ticketId,
  senderId,
  senderName,
  senderRole,
  messageText
) {
  if (!ticketId || !senderId) {
    throw new Error("Ticket and sender information are required.");
  }

  if (!["customer", "admin"].includes(senderRole)) {
    throw new Error("Invalid support sender role.");
  }

  const message = cleanText(messageText, 2000);

  if (!message) {
    throw new Error("Please enter a message.");
  }

  const ticketRef = doc(db, "supportTickets", ticketId);
  const messageRef = doc(
    collection(db, "supportTickets", ticketId, "messages")
  );

  await runTransaction(db, async (transaction) => {
    const ticketSnapshot = await transaction.get(ticketRef);

    if (!ticketSnapshot.exists()) {
      throw new Error("Support ticket not found.");
    }

    const ticket = ticketSnapshot.data();

    if (
      senderRole === "customer" &&
      ticket.customerId !== senderId
    ) {
      throw new Error("You cannot reply to another customer's ticket.");
    }

    if (
      senderRole === "customer" &&
      ticket.status === "closed"
    ) {
      throw new Error(
        "This support ticket is closed. Please open a new ticket."
      );
    }

    transaction.set(messageRef, {
      senderId,
      senderRole,
      senderName: cleanText(senderName, 120) || (
        senderRole === "admin" ? "BookSwap Support" : "Customer"
      ),
      text: message,
      createdAt: serverTimestamp()
    });

    transaction.update(ticketRef, {
      lastMessage: message,
      lastMessageBy: senderRole,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  });

  return {
    success: true,
    messageId: messageRef.id
  };
}

export async function updateSupportTicketStatus(
  ticketId,
  newStatus
) {
  if (!ticketId) {
    throw new Error("Support ticket ID is required.");
  }

  if (!SUPPORT_STATUSES.includes(newStatus)) {
    throw new Error("Invalid support ticket status.");
  }

  const ticketRef = doc(db, "supportTickets", ticketId);
  const snapshot = await getDoc(ticketRef);

  if (!snapshot.exists()) {
    throw new Error("Support ticket not found.");
  }

  await updateDoc(ticketRef, {
    status: newStatus,
    updatedAt: serverTimestamp()
  });

  return true;
}

export async function getSupportTicketById(ticketId) {
  if (!ticketId) {
    throw new Error("Support ticket ID is required.");
  }

  const snapshot = await getDoc(
    doc(db, "supportTickets", ticketId)
  );

  if (!snapshot.exists()) {
    return null;
  }

  return {
    id: snapshot.id,
    ...snapshot.data()
  };
}

// ==========================================
// PUBLIC WAITING LIST
// ==========================================

export async function submitWaitingListRequest(formData) {
  const fullName = cleanText(formData.fullName, 120);
  const phone = cleanText(formData.phone, 30);
  const email = cleanText(formData.email, 150).toLowerCase();
  const location = cleanText(formData.location, 120);

  if (!fullName || !phone || !email || !location) {
    throw new Error("Please complete all waiting-list fields.");
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Please enter a valid email address.");
  }

  const requestRef = await addDoc(
    collection(db, "waitingList"),
    {
      fullName,
      phone,
      email,
      location,
      status: "pending",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }
  );

  return {
    success: true,
    id: requestRef.id
  };
}

export async function getAllWaitingListRequests() {
  const requestsQuery = query(
    collection(db, "waitingList"),
    limit(500)
  );

  const snapshot = await getDocs(requestsQuery);

  const requests = snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  return sortNewestFirst(requests);
}

// ==========================================
// ADMIN: APPROVE OR REJECT A REQUEST
// ==========================================

export async function updateWaitingListStatus(
  requestId,
  adminId,
  newStatus
) {
  if (!requestId || !adminId) {
    throw new Error("Request and administrator IDs are required.");
  }

  if (!["approved", "rejected"].includes(newStatus)) {
    throw new Error("Invalid waiting-list status.");
  }

  const requestRef = doc(db, "waitingList", requestId);

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(requestRef);

    if (!snapshot.exists()) {
      throw new Error("Waiting-list request not found.");
    }

    const applicant = snapshot.data();

    if (applicant.status !== "pending") {
      throw new Error("This request has already been processed.");
    }

    const email = cleanText(
      applicant.email,
      150
    ).toLowerCase();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(
        "The applicant does not have a valid email address."
      );
    }

    if (newStatus === "approved") {
      const approvalRef = doc(
        db,
        "approvedEmails",
        email
      );

      const approvalSnapshot = await transaction.get(approvalRef);

      if (approvalSnapshot.exists()) {
        throw new Error(
          "An approval record already exists for this email address."
        );
      }

      transaction.set(approvalRef, {
        email,
        requestId,
        fullName: cleanText(applicant.fullName, 120),
        phone: cleanText(applicant.phone, 30),
        location: cleanText(applicant.location, 120),
        status: "approved",
        approvedBy: adminId,
        approvedAt: serverTimestamp(),
        createdAt: serverTimestamp()
      });
    }

    transaction.update(requestRef, {
      status: newStatus,
      reviewedBy: adminId,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  });

  return true;
}

// ==========================================
// ADMIN DASHBOARD STATISTICS
// ==========================================

export async function getAdminDashboardStats() {
  const usersSnapshot = await getDocs(
    query(collection(db, "users"), limit(500))
  );

  const booksSnapshot = await getDocs(
    query(collection(db, "books"), limit(500))
  );

  const ordersSnapshot = await getDocs(
    query(collection(db, "orders"), limit(500))
  );

  const users = usersSnapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  const books = booksSnapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  const orders = ordersSnapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  const sellerIds = new Set(
    books
      .map((book) => book.sellerId)
      .filter(Boolean)
  );

  const buyerIds = new Set(
    orders
      .map((order) => order.buyerId)
      .filter(Boolean)
  );

  const availableBooks = books.filter(
    (book) => book.status === "active"
  ).length;

  const pendingBooks = books.filter(
    (book) => book.status === "payment_pending"
  ).length;

  const soldBooks = books.filter(
    (book) => book.status === "sold"
  ).length;

  return {
    totalUsers: users.length,
    totalSellers: sellerIds.size,
    totalBuyers: buyerIds.size,
    totalBooks: books.length,
    availableBooks,
    pendingBooks,
    soldBooks
  };
}

// ==========================================
// ADMIN: GET SELLER PROFILES
// ==========================================

export async function getAllSellerProfiles() {
  const booksSnapshot = await getDocs(
    query(collection(db, "books"), limit(500))
  );

  const usersSnapshot = await getDocs(
    query(collection(db, "users"), limit(500))
  );

  const privateSnapshot = await getDocs(
    query(collection(db, "sellerPrivate"), limit(500))
  );

  const books = booksSnapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  const users = new Map(
    usersSnapshot.docs.map((item) => [
      item.id,
      {
        id: item.id,
        ...item.data()
      }
    ])
  );

  const privateProfiles = new Map(
    privateSnapshot.docs.map((item) => [
      item.id,
      item.data()
    ])
  );

  const sellerIds = [
    ...new Set(
      books
        .map((book) => book.sellerId)
        .filter(Boolean)
    )
  ];

  return sellerIds.map((sellerId) => {
    const profile = users.get(sellerId) || {};
    const privateProfile = privateProfiles.get(sellerId) || {};

    const sellerBooks = books.filter(
      (book) => book.sellerId === sellerId
    );

    return {
      id: sellerId,
      username: profile.username || "",
      fullName: profile.fullName || "",
      email: profile.email || "",
      phone: privateProfile.phone || "",
      school: profile.school || "",
      location: profile.location || "",
      totalBooks: sellerBooks.length,
      availableBooks: sellerBooks.filter(
        (book) => book.status === "active"
      ).length,
      soldBooks: sellerBooks.filter(
        (book) => book.status === "sold"
      ).length
    };
  });
}

// ==========================================
// ADMIN: BUYER MANAGEMENT
// ==========================================

export async function getAllBuyerProfiles() {
  // Retrieve orders to identify actual buyers.
  const ordersSnapshot = await getDocs(
    query(collection(db, "orders"), limit(500))
  );

  const orders = ordersSnapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  // Collect unique buyer IDs.
  const buyerIds = [
    ...new Set(
      orders
        .map((order) => order.buyerId)
        .filter(Boolean)
    )
  ];

  if (buyerIds.length === 0) {
    return [];
  }

  // Retrieve registered user profiles.
  const usersSnapshot = await getDocs(
    query(collection(db, "users"), limit(500))
  );

  // Retrieve private contact information.
  const privateSnapshot = await getDocs(
    query(collection(db, "sellerPrivate"), limit(500))
  );

  const users = new Map(
    usersSnapshot.docs.map((item) => [
      item.id,
      {
        id: item.id,
        ...item.data()
      }
    ])
  );

  const privateProfiles = new Map(
    privateSnapshot.docs.map((item) => [
      item.id,
      item.data()
    ])
  );

  const buyers = buyerIds.map((buyerId) => {
    const profile = users.get(buyerId) || {};
    const privateProfile = privateProfiles.get(buyerId) || {};

    const buyerOrders = orders.filter(
      (order) => order.buyerId === buyerId
    );

    // Prefer the phone number saved on the order.
    // Fall back to the user's private profile for older orders.
    const latestOrder = sortNewestFirst(
      [...buyerOrders]
    )[0];

    const phone =
      latestOrder?.buyerPhone ||
      privateProfile.phone ||
      "";

    const totalSpent = buyerOrders
      .filter((order) => (
        order.paymentStatus === "verified" ||
        order.status === "payment_verified"
      ))
      .reduce(
        (total, order) => total + Number(order.bookPrice || 0),
        0
      );

    return {
      id: buyerId,
      fullName:
        profile.fullName ||
        latestOrder?.buyerName ||
        "",
      username:
        profile.username ||
        latestOrder?.buyerUsername ||
        "",
      email:
        profile.email ||
        latestOrder?.buyerEmail ||
        "",
      phone,
      school: profile.school || "",
      location:
        profile.location ||
        latestOrder?.buyerLocation ||
        "",
      totalOrders: buyerOrders.length,
      totalSpent: Math.round(totalSpent * 100) / 100,
      orders: sortNewestFirst([...buyerOrders])
    };
  });

  return buyers.sort((a, b) =>
    a.fullName.localeCompare(b.fullName)
  );
}

// ==========================================
// ADMIN: GET ONE BUYER'S PURCHASE HISTORY
// ==========================================

export async function getBuyerPurchaseHistory(buyerId) {
  if (!buyerId) {
    throw new Error("Buyer ID is required.");
  }

  const ordersQuery = query(
    collection(db, "orders"),
    where("buyerId", "==", buyerId),
    limit(200)
  );

  const snapshot = await getDocs(ordersQuery);

  const orders = snapshot.docs.map((item) => ({
    id: item.id,
    ...item.data()
  }));

  return sortNewestFirst(orders);
}

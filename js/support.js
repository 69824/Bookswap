import { auth } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  SUPPORT_CATEGORIES, SUPPORT_STATUSES, getUserProfile, createSupportTicket,
  getCustomerSupportTickets, getAllSupportTickets, getSupportMessages,
  sendSupportMessage, updateSupportTicketStatus
} from "./database.js";

const esc = (v = "") => String(v).replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));
const label = v => esc(String(v || "").replace(/_/g, " ").replace(/^./, c => c.toUpperCase()));
const when = t => t?.toDate?.().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) || "";
const options = (list, selected) => list.map(v =>
  `<option value="${v}" ${v === selected ? "selected" : ""}>${label(v)}</option>`).join("");

document.head.insertAdjacentHTML("beforeend", `<style>
.sp{max-width:720px;margin:0 auto;padding:12px;display:grid;gap:10px;text-align:left}
.sp input,.sp select,.sp textarea{width:100%;padding:12px;border:1px solid #d5dbe7;border-radius:10px;font:inherit}
.sp button{padding:11px 16px;border:0;border-radius:10px;background:#1749D2;color:#fff;font:inherit;font-weight:700;cursor:pointer}
.sp .sp-item{background:#fff;color:#17233C;border:1px solid #E8ECF3;text-align:left;font-weight:400}
.sp-msg{padding:10px 14px;border-radius:14px;background:#EAF0FF;white-space:pre-wrap;overflow-wrap:anywhere}
.sp-admin{background:#E8F6EE}
.sp small{color:#5c677d}
</style>`);

// view = { root, user, admin }
async function showList(view) {
  const { root, user, admin } = view;
  const token = view.token = Symbol();
  root.innerHTML = `<div class="sp">Loading support tickets...</div>`;
  try {
    const tickets = admin ? await getAllSupportTickets() : await getCustomerSupportTickets(user.uid);
    if (view.token !== token) return;
    tickets.sort((a, b) => (b.lastMessageAt?.toMillis?.() || 0) - (a.lastMessageAt?.toMillis?.() || 0));

    const form = admin ? "" : `<form class="sp" data-new>
      <select name="category" aria-label="Category" required>${options(SUPPORT_CATEGORIES)}</select>
      <input name="subject" placeholder="Subject" aria-label="Subject" minlength="3" maxlength="150" required>
      <input name="orderId" placeholder="Order ID (optional)" aria-label="Order ID" maxlength="120">
      <textarea name="message" placeholder="How can we help?" aria-label="Message" rows="4" maxlength="2000" required></textarea>
      <button>Send message</button><small data-error role="alert"></small></form>`;

    root.innerHTML = form + `<div class="sp">${tickets.map((t, i) => `
      <button type="button" class="sp-item" data-open="${i}">
        <strong>${esc(t.subject)}</strong><br>
        <small>${admin ? esc(t.customerName || t.customerEmail) + ", " : ""}${label(t.status)}${
          !["closed", "resolved"].includes(t.status) && t.lastSenderRole === (admin ? "customer" : "admin")
            ? (admin ? " (needs reply)" : " (new reply)") : ""}, ${when(t.lastMessageAt)}</small>
      </button>`).join("") || "<small>No support tickets yet.</small>"}</div>`;

    root.querySelectorAll("[data-open]").forEach(b =>
      b.onclick = () => showThread(view, tickets[b.dataset.open]));

    root.querySelector("[data-new]")?.addEventListener("submit", async event => {
      event.preventDefault();
      const f = event.target, button = f.querySelector("button");
      button.disabled = true;
      try {
        const profile = await getUserProfile(user.uid);
        const ticket = await createSupportTicket(user.uid,
          { ...profile, email: user.email }, Object.fromEntries(new FormData(f)));
        showThread(view, ticket);
      } catch (error) {
        f.querySelector("[data-error]").textContent = error.message;
        button.disabled = false;
      }
    });
  } catch (error) {
    console.error(error);
    root.innerHTML = `<div class="sp">Could not load support tickets. ${esc(error.message)}</div>`;
  }
}

async function showThread(view, ticket) {
  const { root, user, admin } = view;
  const token = view.token = Symbol();
  root.innerHTML = `<div class="sp">Loading conversation...</div>`;
  try {
    const messages = await getSupportMessages(ticket.id);
    if (view.token !== token) return;
    root.innerHTML = `<div class="sp">
      <button type="button" data-back>Back to tickets</button>
      <h3>${esc(ticket.subject)}</h3>
      <small>${label(ticket.category)}${ticket.orderId ? ", order " + esc(ticket.orderId) : ""}${
        admin ? ", " + esc(ticket.customerEmail) : ""}</small>
      ${admin ? `<select data-status aria-label="Ticket status">${options(SUPPORT_STATUSES, ticket.status)}</select>` : ""}
      ${messages.map(m => `<div class="sp-msg ${m.senderRole === "admin" ? "sp-admin" : ""}">
        <small>${m.senderRole === "admin" ? "BookSwap Support" : esc(ticket.customerName || "Customer")}, ${when(m.createdAt)}</small>
        <div>${esc(m.text)}</div></div>`).join("")}
      ${!admin && ["closed", "resolved"].includes(ticket.status)
        ? "<small>This ticket is finished. Go back to open a new one.</small>" : `
      <form class="sp" data-reply>
        <textarea name="text" rows="3" maxlength="2000" aria-label="Reply" placeholder="Write a reply" required></textarea>
        <button>Send reply</button></form>`}
      <small data-error role="alert"></small></div>`;

    const fail = error => root.querySelector("[data-error]").textContent = error.message;
    root.querySelector("[data-back]").onclick = () => showList(view);

    root.querySelector("[data-status]")?.addEventListener("change", async event => {
      try {
        await updateSupportTicketStatus(ticket.id, event.target.value);
        ticket.status = event.target.value;
      } catch (error) { fail(error); }
    });

    root.querySelector("[data-reply]")?.addEventListener("submit", async event => {
      event.preventDefault();
      const button = event.target.querySelector("button");
      button.disabled = true;
      try {
        await sendSupportMessage(ticket.id, user.uid,
          admin ? "BookSwap Support" : ticket.customerName,
          admin ? "admin" : "customer", event.target.elements.text.value);
        showThread(view, ticket);
      } catch (error) { fail(error); button.disabled = false; }
    });
  } catch (error) {
    console.error(error);
    root.innerHTML = `<div class="sp">Could not load this conversation. ${esc(error.message)}</div>`;
  }
}

export function renderAdminSupport(root) {
  // A separate child, so switching tabs detaches it and late loads cannot overwrite other tabs.
  const box = document.createElement("div");
  root.replaceChildren(box);
  showList({ root: box, user: auth.currentUser, admin: true });
}

// Customer page (does nothing on admin.html)
const page = document.getElementById("messagesPage");
const list = document.getElementById("conversationList");

if (page && list) {
  const view = { root: list, user: null, admin: false };
  const refresh = () => {
    if (view.user) return showList(view);
    view.token = null;
    list.innerHTML = `<div class="sp">Sign in to contact BookSwap GM Support.</div>`;
  };
  onAuthStateChanged(auth, user => { view.user = user; refresh(); });

  let wasActive = false;
  new MutationObserver(() => {
    const active = page.classList.contains("active");
    if (active && !wasActive) refresh();
    wasActive = active;
  }).observe(page, { attributes: true, attributeFilter: ["class"] });
}

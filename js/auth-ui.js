
// js/auth-ui.js

import {
  registerUser,
  loginUser,
  logoutUser,
  watchAuthState
} from "./auth.js";

// -----------------------------
// AUTH TAB SWITCHING
// -----------------------------

const authTabs = document.querySelectorAll("[data-auth-tab]");

authTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    const selected = tab.dataset.authTab;

    authTabs.forEach((item) => {
      item.classList.remove("active");
    });

    tab.classList.add("active");

    document.getElementById("loginForm")
      ?.classList.toggle("hidden", selected !== "login");

    document.getElementById("registerForm")
      ?.classList.toggle("hidden", selected !== "register");
  });
});

// -----------------------------
// DISPLAY MESSAGES
// -----------------------------

function showMessage(elementId, message, success = false) {
  const element = document.getElementById(elementId);

  if (!element) return;

  element.textContent = message;
  element.className = success
    ? "form-message success"
    : "form-message error";
}

// -----------------------------
// FIREBASE ERROR MESSAGES
// -----------------------------

function friendlyError(error) {
  const messages = {
    "auth/email-already-in-use": "This email is already registered.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/weak-password": "Please choose a stronger password.",
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/user-disabled": "This account has been disabled.",
    "auth/too-many-requests": "Too many attempts. Please try again later."
  };

  return messages[error.code] || error.message || "Something went wrong.";
}

// -----------------------------
// REGISTRATION
// -----------------------------

const registerForm = document.getElementById("registerForm");

registerForm?.addEventListener("submit", async (event) => {
  event.preventDefault();

  const button = registerForm.querySelector("button[type='submit']");

  const fullName = document.getElementById("registerFullName").value.trim();
  const username = document.getElementById("registerUsername").value.trim();
  const email = document.getElementById("registerEmail").value.trim();
  const phone = document.getElementById("registerPhone").value.trim();
  const school = document.getElementById("registerSchool").value.trim();
  const location = document.getElementById("registerLocation").value;
  const password = document.getElementById("registerPassword").value;
  const confirmPassword = document.getElementById("confirmPassword").value;

  if (!phone) {
    showMessage("registerMessage", "Please enter your phone number.");
    return;
  }

  if (password !== confirmPassword) {
    showMessage("registerMessage", "Passwords do not match.");
    return;
  }

  if (!document.getElementById("acceptTerms").checked) {
    showMessage("registerMessage", "Please accept the terms and conditions.");
    return;
  }

  button.disabled = true;
  button.textContent = "Creating Account...";

  try {
    await registerUser({
      fullName,
      username,
      email,
      phone,
      school,
      location,
      password
    });

    showMessage(
      "registerMessage",
      "Your account has been created successfully!",
      true
    );

    registerForm.reset();

    // The authentication listener will update the interface.
  } catch (error) {
    showMessage("registerMessage", friendlyError(error));
  } finally {
    button.disabled = false;
    button.textContent = "Create My Account";
  }
});

// -----------------------------
// LOGIN
// -----------------------------

const loginForm = document.getElementById("loginForm");

loginForm?.addEventListener("submit", async (event) => {
  event.preventDefault();

  const button = loginForm.querySelector("button[type='submit']");

  const email = document.getElementById("loginEmail").value;
  const password = document.getElementById("loginPassword").value;

  button.disabled = true;
  button.textContent = "Logging in...";

  try {
    await loginUser(email, password);

    showMessage("loginMessage", "Login successful!", true);

    loginForm.reset();
  } catch (error) {
    showMessage("loginMessage", friendlyError(error));
  } finally {
    button.disabled = false;
    button.textContent = "Login to Account";
  }
});

// -----------------------------
// LOGOUT
// -----------------------------

document.getElementById("logoutButton")?.addEventListener("click", async () => {
  try {
    await logoutUser();
  } catch (error) {
    alert(friendlyError(error));
  }
});

// -----------------------------
// AUTHENTICATION LISTENER
// -----------------------------

watchAuthState((user) => {
  const authPage = document.getElementById("authPage");
  const profilePage = document.getElementById("profilePage");

  document.body.classList.toggle("logged-in", Boolean(user));

  if (!user) {
    if (authPage) authPage.classList.add("active");
    if (profilePage) profilePage.classList.remove("active");
  }
});

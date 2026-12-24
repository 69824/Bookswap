
// js/auth-ui.js

import {
  registerUser,
  loginUser,
  logoutUser,
  watchAuthState,
  resendVerificationEmail
} from "./auth.js";

import {
  submitWaitingListRequest
} from "./database.js";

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
    "auth/email-already-in-use":
      "This email is already registered. Please log in instead.",

    "auth/invalid-email":
      "Please enter a valid email address.",

    "auth/weak-password":
      "Please choose a stronger password.",

    "auth/invalid-credential":
      "Incorrect email or password.",

    "auth/user-disabled":
      "This account has been disabled.",

    "auth/too-many-requests":
      "Too many attempts. Please try again later.",

    "auth/email-not-verified":
      "Your email has not been verified yet. Check your inbox and verify your email before logging in.",

    "permission-denied":
      "Permission denied. Please contact BookSwap GM support.",

    "unavailable":
      "Service temporarily unavailable. Please try again."
  };

  return messages[error.code] || error.message || "Something went wrong.";
}

// -----------------------------
// RESEND VERIFICATION BUTTON
// -----------------------------

function showResendVerificationButton() {
  const loginForm = document.getElementById("loginForm");
  const loginMessage = document.getElementById("loginMessage");

  if (!loginForm || !loginMessage) return;

  // Avoid creating duplicate buttons.
  if (document.getElementById("resendVerificationBtn")) return;

  const resendButton = document.createElement("button");

  resendButton.type = "button";
  resendButton.id = "resendVerificationBtn";
  resendButton.className = "primary-btn full-btn";
  resendButton.textContent = "Resend verification email";

  resendButton.addEventListener("click", async () => {
    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;

    if (!email || !password) {
      showMessage(
        "loginMessage",
        "Enter your email and password first."
      );
      return;
    }

    resendButton.disabled = true;
    resendButton.textContent = "Sending verification email...";

    try {
      await resendVerificationEmail(email, password);

      showMessage(
        "loginMessage",
        "A new verification email has been sent. Please check your inbox.",
        true
      );

      resendButton.remove();

    } catch (error) {
      console.error("Verification email error:", error);

      showMessage(
        "loginMessage",
        friendlyError(error)
      );

    } finally {
      if (resendButton.isConnected) {
        resendButton.disabled = false;
        resendButton.textContent = "Resend verification email";
      }
    }
  });

  loginMessage.insertAdjacentElement("afterend", resendButton);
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
    const result = await registerUser({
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
      `Your account has been created. We have sent a verification email to ${result.email}. Open that email and click the verification link. After verifying, return here and log in to complete your profile.`,
      true
    );

    registerForm.reset();

  } catch (error) {
    console.error("Registration error:", error);

    showMessage(
      "registerMessage",
      friendlyError(error)
    );

  } finally {
    button.disabled = false;
    button.textContent = "Create my account →";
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

    showMessage(
      "loginMessage",
      "Login successful!",
      true
    );

    loginForm.reset();

    document.getElementById("resendVerificationBtn")?.remove();

  } catch (error) {
    console.error("Login error:", error);

    showMessage(
      "loginMessage",
      friendlyError(error)
    );

    if (error.code === "auth/email-not-verified") {
      showResendVerificationButton();
    }

  } finally {
    button.disabled = false;
    button.textContent = "Login to account →";
  }
});

// -----------------------------
// WAITING LIST SUBMISSION
// -----------------------------

const waitingListForm = document.getElementById("waitingListForm");

waitingListForm?.addEventListener("submit", async (event) => {
  event.preventDefault();

  const button = waitingListForm.querySelector("button[type='submit']");

  const fullName = document.getElementById("waitingFullName").value.trim();
  const phone = document.getElementById("waitingPhone").value.trim();
  const email = document.getElementById("waitingEmail").value.trim();
  const location = document.getElementById("waitingLocation").value.trim();

  if (!fullName || !phone || !email || !location) {
    showMessage(
      "waitingListMessage",
      "Please complete all fields before submitting."
    );
    return;
  }

  button.disabled = true;
  button.textContent = "Joining waiting list...";

  try {
    await submitWaitingListRequest({
      fullName,
      phone,
      email,
      location
    });

    showMessage(
      "waitingListMessage",
      "Success! You have joined the BookSwap GM waiting list. We will contact you when there is an update.",
      true
    );

    waitingListForm.reset();

  } catch (error) {
    console.error("Waiting-list submission error:", error);

    showMessage(
      "waitingListMessage",
      friendlyError(error)
    );

  } finally {
    button.disabled = false;
    button.textContent = "Join the waiting list →";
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

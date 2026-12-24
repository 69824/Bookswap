
// js/auth.js

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
  sendEmailVerification,
  reload
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

import { auth } from "./firebase-config.js";

import {
  createUserProfile
} from "./database.js";

// -----------------------------
// REGISTRATION DRAFT STORAGE
// -----------------------------

function getDraftKey(email) {
  return `bookswap_registration_${email.trim().toLowerCase()}`;
}

function saveRegistrationDraft(email, profile) {
  localStorage.setItem(
    getDraftKey(email),
    JSON.stringify(profile)
  );
}

function getRegistrationDraft(email) {
  const saved = localStorage.getItem(getDraftKey(email));

  if (!saved) return null;

  try {
    return JSON.parse(saved);
  } catch {
    return null;
  }
}

function removeRegistrationDraft(email) {
  localStorage.removeItem(getDraftKey(email));
}

// -----------------------------
// REGISTER USER
// -----------------------------

export async function registerUser(formData) {
  const email = formData.email.trim().toLowerCase();
  const password = formData.password;
  const username = formData.username.trim().toLowerCase();
  const phone = (formData.phone || "").trim();
  const fullName = (formData.fullName || "").trim();
  const school = (formData.school || "").trim();
  const location = (formData.location || "").trim();

  if (!fullName) {
    throw new Error("Please enter your full name.");
  }

  if (!username) {
    throw new Error("Please choose a username.");
  }

  if (!phone) {
    throw new Error("Please enter your phone number.");
  }

  if (password.length < 6) {
    throw new Error("Your password must contain at least 6 characters.");
  }

  const profileDraft = {
    username,
    fullName,
    email,
    phone,
    school,
    location,
    bio: "",
    photoURL: ""
  };

  // Save profile information until email verification.
  saveRegistrationDraft(email, profileDraft);

  let credential;

  try {
    credential = await createUserWithEmailAndPassword(
      auth,
      email,
      password
    );

    await updateProfile(credential.user, {
      displayName: fullName
    });

    // Send Firebase verification email.
    await sendEmailVerification(credential.user);

    // Do not create the Firestore marketplace profile yet.
    await signOut(auth);

    return {
      success: true,
      email,
      verificationSent: true
    };

  } catch (error) {
    // Keep the draft so the applicant can try again.
    if (credential?.user) {
      try {
        await signOut(auth);
      } catch (signOutError) {
        console.error("Sign-out error:", signOutError);
      }
    }

    throw error;
  }
}

// -----------------------------
// COMPLETE REGISTRATION PROFILE
// -----------------------------

export async function completeRegistrationProfile(user, profileData = null) {
  if (!user) {
    throw new Error("Please sign in first.");
  }

  await reload(user);

  if (!user.emailVerified) {
    throw new Error("Please verify your email before completing your profile.");
  }

  const email = user.email.trim().toLowerCase();

  const profile = profileData || getRegistrationDraft(email);

  if (!profile) {
    throw new Error(
      "Your registration details were not found on this device. Please contact BookSwap GM support."
    );
  }

  if (profile.email.trim().toLowerCase() !== email) {
    throw new Error("Your registration email does not match your account.");
  }

  await createUserProfile(user.uid, {
    username: profile.username,
    fullName: profile.fullName,
    email,
    phone: profile.phone,
    bio: profile.bio || "",
    school: profile.school || "",
    location: profile.location || "",
    photoURL: profile.photoURL || ""
  });

  removeRegistrationDraft(email);

  return user;
}

// -----------------------------
// LOGIN USER
// -----------------------------

export async function loginUser(email, password) {
  const normalizedEmail = email.trim().toLowerCase();

  const credential = await signInWithEmailAndPassword(
    auth,
    normalizedEmail,
    password
  );

  const user = credential.user;

  await reload(user);

  // Require email verification.
  if (!user.emailVerified) {
    await signOut(auth);

    const error = new Error(
      "Please verify your email before logging in. Check your inbox for the Firebase verification email."
    );

    error.code = "auth/email-not-verified";

    throw error;
  }

  // If a registration draft exists, finish creating the profile.
  const draft = getRegistrationDraft(normalizedEmail);

  if (draft) {
    try {
      await completeRegistrationProfile(user, draft);
    } catch (error) {
      console.error("Profile completion error:", error);
      throw error;
    }
  }

  return user;
}

// -----------------------------
// RESEND VERIFICATION EMAIL
// -----------------------------

export async function resendVerificationEmail(email, password) {
  const credential = await signInWithEmailAndPassword(
    auth,
    email.trim().toLowerCase(),
    password
  );

  await reload(credential.user);

  if (credential.user.emailVerified) {
    await signOut(auth);

    throw new Error("Your email is already verified. You can log in.");
  }

  try {
    await sendEmailVerification(credential.user);
  } finally {
    await signOut(auth);
  }

  return true;
}

// -----------------------------
// LOGOUT
// -----------------------------

export async function logoutUser() {
  await signOut(auth);
}

// -----------------------------
// AUTHENTICATION LISTENER
// -----------------------------

export function watchAuthState(callback) {
  return onAuthStateChanged(auth, callback);
}

// -----------------------------
// CURRENT USER
// -----------------------------

export function getCurrentUser() {
  return auth.currentUser;
}

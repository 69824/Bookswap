
// js/auth.js

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

import { auth } from "./firebase-config.js";

import {
  createUserProfile
} from "./database.js";


// -----------------------------
// REGISTER
// -----------------------------

export async function registerUser(formData) {
  const email = formData.email.trim().toLowerCase();
  const password = formData.password;

  const username = formData.username.trim().toLowerCase();

  const phone = (formData.phone || "").trim();

  const fullName = (formData.fullName || "").trim();

  if (!fullName) {
    throw new Error("Please enter your full name.");
  }

  if (!phone) {
    throw new Error("Please enter your phone number.");
  }

  if (password.length < 6) {
    throw new Error(
      "Your password must contain at least 6 characters."
    );
  }

  const credential = await createUserWithEmailAndPassword(
    auth,
    email,
    password
  );

  try {
    // Update Firebase Authentication profile.
    await updateProfile(credential.user, {
      displayName: fullName || username
    });

    // Save the user's information in Firestore.
    await createUserProfile(credential.user.uid, {
      username,
      fullName,
      email,
      phone,
      bio: "",
      school: formData.school || "",
      location: formData.location || "",
      photoURL: ""
    });

    return credential.user;

  } catch (error) {

    // Remove the newly created account if profile creation fails.
    await credential.user.delete();

    throw error;
  }
}


// -----------------------------
// LOGIN
// -----------------------------

export async function loginUser(email, password) {
  const credential = await signInWithEmailAndPassword(
    auth,
    email.trim().toLowerCase(),
    password
  );

  return credential.user;
}


// -----------------------------
// LOGOUT
// -----------------------------

export async function logoutUser() {
  await signOut(auth);
}


// -----------------------------
// AUTHENTICATION SESSION
// -----------------------------

export function watchAuthState(callback) {
  return onAuthStateChanged(auth, callback);
}


// -----------------------------
// GET CURRENT USER
// -----------------------------

export function getCurrentUser() {
  return auth.currentUser;
}

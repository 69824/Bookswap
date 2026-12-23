
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";

import {
  getAuth
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

import {
  getFirestore
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDbJVKnvpp7kykEYoi3UhRUk7BXOuEZfIE",
  authDomain: "bookswap-gm.firebaseapp.com",
  projectId: "bookswap-gm",
  storageBucket: "bookswap-gm.firebasestorage.app",
  messagingSenderId: "514162452973",
  appId: "1:514162452973:web:aa73c3bc4b28e9489c1fe4"
};
const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

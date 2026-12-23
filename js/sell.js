
import { auth } from "./firebase-config.js";

import {
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

import { uploadBookImage } from "./cloudinary.js";
import { createBookListing } from "./database.js";

// ==========================================
// ELEMENTS
// ==========================================

const sellForm = document.getElementById("sellForm");
const imageInput = document.getElementById("bookImages");
const imagePreview = document.getElementById("imagePreview");
const publishButton = document.getElementById("publishBookBtn");
const sellMessage = document.getElementById("sellMessage");

let currentUser = null;
let selectedFiles = [];
let isPublishing = false;

// ==========================================
// MESSAGE DISPLAY
// ==========================================

function showMessage(message, type = "error") {
  if (!sellMessage) return;

  sellMessage.textContent = message;
  sellMessage.className = `sell-message ${type}`;
}

// ==========================================
// PUBLISHING BUTTON
// ==========================================

function setPublishing(status) {
  isPublishing = status;

  if (!publishButton) return;

  publishButton.disabled = status;

  publishButton.textContent = status
    ? "Publishing your listing..."
    : "Publish book listing";
}

// ==========================================
// AUTHENTICATION
// ==========================================

onAuthStateChanged(auth, (user) => {
  currentUser = user;

  if (!user) {
    if (publishButton) {
      publishButton.disabled = true;
    }

    showMessage("Please log in before publishing a book.");
    return;
  }

  if (publishButton && !isPublishing) {
    publishButton.disabled = false;
  }

  showMessage("", "success");
});

// ==========================================
// IMAGE VALIDATION
// ==========================================

function validateImages(files) {
  if (files.length < 1) {
    throw new Error("Please select at least one book photo.");
  }

  if (files.length > 5) {
    throw new Error("You can upload a maximum of 5 photos.");
  }

  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp"
  ];

  for (const file of files) {
    if (!allowedTypes.includes(file.type)) {
      throw new Error(
        `${file.name} is not supported. Use JPG, PNG or WebP.`
      );
    }

    if (file.size > 5 * 1024 * 1024) {
      throw new Error(
        `${file.name} is larger than 5 MB.`
      );
    }
  }
}

// ==========================================
// IMAGE PREVIEW
// ==========================================

if (imageInput && imagePreview) {
  imageInput.addEventListener("change", () => {
    selectedFiles = Array.from(imageInput.files || []);

    imagePreview.innerHTML = "";

    try {
      if (selectedFiles.length === 0) {
        showMessage("");
        return;
      }

      validateImages(selectedFiles);

      selectedFiles.forEach((file) => {
        const imageUrl = URL.createObjectURL(file);

        const wrapper = document.createElement("div");
        wrapper.className = "preview-item";

        const image = document.createElement("img");

        image.src = imageUrl;
        image.alt = "Book photo preview";
        image.className = "preview-photo";

        image.onload = () => {
          URL.revokeObjectURL(imageUrl);
        };

        image.onerror = () => {
          URL.revokeObjectURL(imageUrl);
        };

        wrapper.appendChild(image);
        imagePreview.appendChild(wrapper);
      });

      showMessage(
        `${selectedFiles.length} photo(s) selected successfully.`,
        "success"
      );

    } catch (error) {
      selectedFiles = [];
      imageInput.value = "";
      imagePreview.innerHTML = "";

      showMessage(error.message);
    }
  });
}

// ==========================================
// GET FORM DATA
// ==========================================

function getListingData() {
  const listing = {
    title: document.getElementById("bookTitle")?.value.trim() || "",
    subject: document.getElementById("bookSubject")?.value.trim() || "",
    description: document.getElementById("bookDescription")?.value.trim() || "",
    price: Number(document.getElementById("bookPrice")?.value),
    condition: document.getElementById("bookCondition")?.value || "",
    level: document.getElementById("bookLevel")?.value || "",
    location: document.getElementById("bookLocation")?.value || "",
    school: document.getElementById("bookSchool")?.value.trim() || ""
  };

  if (
    !listing.title ||
    !listing.subject ||
    !listing.description ||
    !listing.condition ||
    !listing.level ||
    !listing.location
  ) {
    throw new Error("Please complete all required book details.");
  }

  if (
    !Number.isFinite(listing.price) ||
    listing.price < 1 ||
    listing.price > 100000
  ) {
    throw new Error("Enter a valid price between D1 and D100,000.");
  }

  return listing;
}

// ==========================================
// PUBLISH BOOK LISTING
// ==========================================

if (sellForm) {
  sellForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (isPublishing) return;

    if (!currentUser) {
      showMessage("Please log in before publishing a book.");
      return;
    }

    try {
      validateImages(selectedFiles);

      const listing = getListingData();

      setPublishing(true);

      // STEP 1: Upload photographs
      showMessage(
        "Uploading your book photos...",
        "success"
      );

      const imageUrls = await Promise.all(
        selectedFiles.map((file) => uploadBookImage(file))
      );

      if (!imageUrls.length) {
        throw new Error("Your book photos could not be uploaded.");
      }

      // STEP 2: Prepare listing
      listing.images = imageUrls;
      listing.image = imageUrls[0];
      listing.currency = "GMD";

      // STEP 3: Save listing in Firestore
      showMessage(
        "Saving your book listing to BookSwap GM...",
        "success"
      );

      const listingRef = await createBookListing(
        currentUser.uid,
        listing
      );

      // STEP 4: Success
      showMessage(
        "Your book has been published successfully!",
        "success"
      );

      // Clear the form
      sellForm.reset();

      selectedFiles = [];
      imagePreview.innerHTML = "";

      if (imageInput) {
        imageInput.value = "";
      }

      // Notify app.js to reload the Firestore marketplace feed
      window.dispatchEvent(
        new CustomEvent("bookswap:listing-published", {
          detail: {
            listingId: listingRef.id
          }
        })
      );

    } catch (error) {
      console.error("Book publishing error:", error);

      showMessage(
        error.message || "Something went wrong. Please try again."
      );

    } finally {
      setPublishing(false);
    }
  });
} else {
  console.error("BookSwap GM: sellForm was not found in the HTML.");
}

// ==========================================
// INITIAL STATE
// ==========================================

if (!imageInput) {
  console.error("BookSwap GM: bookImages input was not found.");
}

if (!publishButton) {
  console.error("BookSwap GM: publishBookBtn was not found.");
}

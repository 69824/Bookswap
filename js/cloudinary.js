
const CLOUDINARY_CLOUD_NAME = "kqyhrrh2";
const CLOUDINARY_UPLOAD_PRESET = "bookswapgm_books";

export async function uploadBookImage(file) {
  if (!file) {
    throw new Error("No image selected.");
  }

  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp"
  ];

  if (!allowedTypes.includes(file.type)) {
    throw new Error("Only JPG, PNG and WebP images are allowed.");
  }

  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Image must be smaller than 5MB.");
  }

  const formData = new FormData();

  formData.append("file", file);
  formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  formData.append("folder", "bookswap-gm/books");

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
    {
      method: "POST",
      body: formData
    }
  );

  const result = await response.json();

  if (!response.ok) {
    console.error("Cloudinary upload error:", result);

    throw new Error(
      result.error?.message || "Image upload failed."
    );
  }

  if (!result.secure_url) {
    throw new Error("Image URL was not returned by Cloudinary.");
  }

  return result.secure_url;
}

/** Resize a photo in the browser so uploads stay small on mobile data. Returns a JPEG data URL. */
export function shrinkImage(file: File, max = 1200, quality = 0.75): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error("That file isn't a photo. Choose a JPG, PNG or WebP image."));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * s);
      cv.height = Math.round(img.height * s);
      const ctx = cv.getContext("2d");
      if (!ctx) return reject(new Error("This browser can't process photos."));
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      if (Math.min(img.width, img.height) < 400) return reject(new Error("That photo is too small. Use one at least 400 pixels on each side."));
      resolve(cv.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("We couldn't read that photo. Try another one."));
    };
    img.src = url;
  });
}

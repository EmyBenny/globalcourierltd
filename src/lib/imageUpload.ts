export async function compressParcelPhotoFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Unable to read image "${file.name}".`));
      el.src = objectUrl;
    });

    const renderCompressed = (maxDimension: number, quality: number): string => {
      const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
      const width = Math.max(1, Math.round((img.width || maxDimension) * scale));
      const height = Math.max(1, Math.round((img.height || maxDimension) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Browser canvas is unavailable for image compression.');
      }
      ctx.drawImage(img, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', quality);
    };

    let dataUrl = renderCompressed(960, 0.75);
    if (dataUrl.length > 210000) {
      dataUrl = renderCompressed(720, 0.6);
    }
    if (dataUrl.length > 235000) {
      dataUrl = renderCompressed(540, 0.5);
    }
    if (dataUrl.length > 245000) {
      throw new Error(`Image "${file.name}" is still too large after compression.`);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

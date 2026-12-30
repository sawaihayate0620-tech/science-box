/**
 * Copyright 2026 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express governing permissions and
 * limitations under the License.
 */

import { FilePayload } from '../types';

/**
 * Resizes an image file so that its longest side is at most `maxDimension` (default 1024px)
 * and compresses it to JPEG with the given quality (default 0.7).
 * Returns a FilePayload suitable for localStorage and rendering.
 */
export async function compressAndResizeImage(
  file: File | Blob,
  fileName: string = 'handwritten_note.jpg',
  maxDimension: number = 1024,
  quality: number = 0.7
): Promise<FilePayload> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onerror = () => {
      reject(new Error('画像の読み込みに失敗しました'));
    };

    reader.onload = () => {
      const dataUrl = reader.result as string;
      const img = new Image();

      img.onerror = () => {
        reject(new Error('画像の解析に失敗しました'));
      };

      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          // Fallback to original if canvas context unavailable
          resolve({
            name: fileName || 'photo.jpg',
            mimeType: file.type || 'image/jpeg',
            data: dataUrl,
          });
          return;
        }

        // Fill white background for transparent PNGs converted to JPEG
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, width, height);

        try {
          const compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve({
            name: fileName.replace(/\.[^/.]+$/, '') + '.jpg',
            mimeType: 'image/jpeg',
            data: compressedDataUrl,
          });
        } catch {
          // Fallback to original dataUrl
          resolve({
            name: fileName || 'photo.jpg',
            mimeType: file.type || 'image/jpeg',
            data: dataUrl,
          });
        }
      };

      img.src = dataUrl;
    };

    reader.readAsDataURL(file);
  });
}

/** Estimates the decoded byte size of a base64 data URL. */
export function estimateDataUrlByteSize(dataUrl: string): number {
  if (!dataUrl) return 0;
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

/**
 * Compresses a photo of a handwritten PAPER memo for correction records:
 * long edge capped at 1600px, converted to grayscale with a slight contrast
 * boost (handwriting is line art, so this cuts a multi-MB phone photo to
 * roughly 1/30 while keeping characters legible), JPEG quality 0.72.
 * Uses ctx.filter when available and falls back to manual per-pixel
 * grayscale+contrast (older Safari has no canvas filter support).
 */
export async function compressMemoPhoto(
  file: File | Blob,
  fileName: string = 'memo_photo.jpg'
): Promise<FilePayload> {
  const MAX_DIMENSION = 1600;
  const QUALITY = 0.72;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const img = new Image();
      img.onerror = () => reject(new Error('画像の解析に失敗しました'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
          if (width > height) {
            height = Math.round((height * MAX_DIMENSION) / width);
            width = MAX_DIMENSION;
          } else {
            width = Math.round((width * MAX_DIMENSION) / height);
            height = MAX_DIMENSION;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ name: fileName || 'memo_photo.jpg', mimeType: file.type || 'image/jpeg', data: dataUrl });
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        let usedFilter = false;
        try {
          ctx.filter = 'grayscale(1) contrast(1.08)';
          // Reading it back tells us whether the value stuck (unsupported browsers reset it)
          usedFilter = typeof ctx.filter === 'string' && ctx.filter.includes('grayscale');
        } catch {
          usedFilter = false;
        }
        ctx.drawImage(img, 0, 0, width, height);
        try {
          ctx.filter = 'none';
        } catch {
          // noop
        }
        if (!usedFilter) {
          // Manual grayscale + contrast fallback
          try {
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const px = imageData.data;
            const contrast = 1.08;
            for (let i = 0; i < px.length; i += 4) {
              const gray = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
              const v = Math.max(0, Math.min(255, (gray - 128) * contrast + 128));
              px[i] = v;
              px[i + 1] = v;
              px[i + 2] = v;
            }
            ctx.putImageData(imageData, 0, 0);
          } catch {
            // If pixel access fails (tainted canvas etc.), keep the color version
          }
        }
        try {
          const compressedDataUrl = canvas.toDataURL('image/jpeg', QUALITY);
          resolve({
            name: fileName.replace(/\.[^/.]+$/, '') + '.jpg',
            mimeType: 'image/jpeg',
            data: compressedDataUrl,
          });
        } catch {
          resolve({ name: fileName || 'memo_photo.jpg', mimeType: file.type || 'image/jpeg', data: dataUrl });
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Extracts an image File from a React ClipboardEvent if present.
 */
export function extractImageFileFromClipboard(e: React.ClipboardEvent): File | null {
  if (!e.clipboardData) return null;

  const items = e.clipboardData.items;
  if (!items) return null;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.type && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }

  // Also check files list
  const files = e.clipboardData.files;
  if (files && files.length > 0) {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (file.type && file.type.startsWith('image/')) {
        return file;
      }
    }
  }

  return null;
}

"use client"

import { useRef, useEffect, useState } from 'react';

export default function Page() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let cancelled = false;
    const image = new Image();

    image.onload = () => {
      if (cancelled) return;

      const scale = Math.min(1, 640 / image.naturalWidth);
      const width = Math.round(image.naturalWidth * scale);
      const height = Math.round(image.naturalHeight * scale);
      // Keep the halftone grid separate from the resolution of the dot edges.
      const pixelRatio = Math.max(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      canvas.style.width = `${width}px`;
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);

      // Sample one tone per cell; darker source areas become larger white dots.
      const dotSpacing = 4;
      const sample = document.createElement('canvas');
      sample.width = Math.ceil(width / dotSpacing);
      sample.height = Math.ceil(height / dotSpacing);
      const sampleCtx = sample.getContext('2d');
      if (!sampleCtx) return;
      sampleCtx.imageSmoothingQuality = 'high';
      sampleCtx.drawImage(image, 0, 0, sample.width, sample.height);
      const { data } = sampleCtx.getImageData(0, 0, sample.width, sample.height);
      const cellWidth = width / sample.width;
      const cellHeight = height / sample.height;

      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#fff';

      for (let y = 0; y < sample.height; y++) {
        for (let x = 0; x < sample.width; x++) {
          const offset = (y * sample.width + x) * 4;
          const luminance =
            0.2126 * data[offset] +
            0.7152 * data[offset + 1] +
            0.0722 * data[offset + 2];
          const darkness = Math.max(0, Math.min(1, luminance / 255));
          const radius = Math.sqrt(darkness) * Math.hypot(cellWidth, cellHeight) / 2;

          ctx.beginPath();
          ctx.arc((x + 0.5) * cellWidth, (y + 0.5) * cellHeight, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    image.onerror = () => {
      if (!cancelled) setError(true);
    };
    image.src = "/IMG_5687.jpeg";

    return () => {
      cancelled = true;
      image.onload = null;
      image.onerror = null;
    };
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Inverted halftone photograph with white dots on black"
        style={{ display: 'block', maxWidth: '100%', height: 'auto' }}
      />
      {error && <p role="alert">Unable to load the photograph.</p>}
    </>
  )
}

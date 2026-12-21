import { useMemo } from 'react';
import QRCode from 'qrcode';

interface QrCodeSvgProps {
  value: string;
  size?: number;
  label?: string;
}

/**
 * Renders a crisp, high-contrast ISO/IEC 18004 scannable QR code as an inline
 * SVG with a 4-module quiet zone. Zero external network requests; CSP-safe.
 */
export function QrCodeSvg({
  value,
  size = 196,
  label = 'AURA pairing QR code',
}: QrCodeSvgProps) {
  const pathData = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const quiet = 4;
    const total = count + quiet * 2;
    const parts: string[] = [];

    for (let y = 0; y < count; y += 1) {
      for (let x = 0; x < count; x += 1) {
        if (qr.modules.get(x, y)) {
          parts.push(`M${x + quiet},${y + quiet}h1v1h-1z`);
        }
      }
    }

    return { total, d: parts.join('') };
  }, [value]);

  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${pathData.total} ${pathData.total}`}
      shapeRendering="crispEdges"
      className="rounded-xl border border-neutral-200 bg-white p-1.5 shadow-sm"
    >
      <rect width={pathData.total} height={pathData.total} fill="#ffffff" />
      <path d={pathData.d} fill="#111827" />
    </svg>
  );
}

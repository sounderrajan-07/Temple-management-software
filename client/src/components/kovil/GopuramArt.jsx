import React from 'react';

/**
 * Hand-authored layered South Indian Dravidian gopuram illustration
 * in maroon/gold tones for the Kovil Seva hero .maroon-panel.
 */
export default function GopuramArt({ className = '' }) {
  const kalasams = [104, 128, 152, 176, 200, 224, 248];
  const tiers = [
    { y: 74, x: 96, w: 160, h: 36, cols: 5 },
    { y: 112, x: 78, w: 196, h: 42, cols: 6 },
    { y: 156, x: 60, w: 232, h: 48, cols: 7 },
    { y: 206, x: 42, w: 268, h: 52, cols: 8 },
    { y: 260, x: 24, w: 304, h: 58, cols: 9 },
  ];

  return (
    <svg
      viewBox="0 0 352 360"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id="kovilGopuramGlow" cx="50%" cy="32%" r="54%">
          <stop offset="0%" stopColor="#ffb400" stopOpacity="0.4" />
          <stop offset="55%" stopColor="#ffb400" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#ffb400" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="kovilGoldBand" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#c47f00" />
          <stop offset="50%" stopColor="#ffd36b" />
          <stop offset="100%" stopColor="#c47f00" />
        </linearGradient>
        <linearGradient id="kovilTierFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8c1528" />
          <stop offset="100%" stopColor="#4f0612" />
        </linearGradient>
      </defs>

      {/* Halo behind the tower */}
      <circle cx="176" cy="146" r="144" fill="url(#kovilGopuramGlow)" />
      <circle cx="176" cy="146" r="118" stroke="#ffb400" strokeOpacity="0.22" strokeWidth="1" strokeDasharray="3 6" />
      <circle cx="176" cy="146" r="96" stroke="#ffb400" strokeOpacity="0.15" strokeWidth="1" />

      {/* Barrel-vaulted sala crown */}
      <path
        d="M98 72c0-28 24-40 78-40s78 12 78 40H98Z"
        fill="url(#kovilTierFill)"
        stroke="#ffb400"
        strokeWidth="1.5"
      />
      <rect x="92" y="68" width="168" height="8" rx="3" fill="url(#kovilGoldBand)" />

      {/* Seven golden kalasams */}
      {kalasams.map((cx) => (
        <g key={cx}>
          <path
            d={`M${cx} 13c3.5 4.2 5 7.4 5 10.6 0 3.2-2.2 5.4-5 5.4s-5-2.2-5-5.4c0-3.2 1.5-6.4 5-10.6Z`}
            fill="#ffd36b"
            stroke="#8a5600"
            strokeWidth="0.9"
          />
          <rect x={cx - 4} y="29" width="8" height="3.5" rx="1.5" fill="#ffb400" />
        </g>
      ))}

      {/* Stepped Dravidian tiers */}
      {tiers.map((tier, tIdx) => {
        const stepW = (tier.w - 28) / tier.cols;
        return (
          <g key={tIdx}>
            <rect
              x={tier.x}
              y={tier.y}
              width={tier.w}
              height={tier.h}
              rx="3"
              fill="url(#kovilTierFill)"
              stroke="#ffb400"
              strokeOpacity="0.6"
              strokeWidth="1.2"
            />
            {/* Tier cornice band */}
            <rect
              x={tier.x - 4}
              y={tier.y + tier.h - 7}
              width={tier.w + 8}
              height="7"
              rx="2"
              fill="url(#kovilGoldBand)"
            />
            {/* Miniature arched kudu shrines along each tier */}
            {Array.from({ length: tier.cols }).map((_, cIdx) => {
              const nx = tier.x + 14 + cIdx * stepW + stepW / 2;
              const nw = Math.min(18, stepW * 0.62);
              const nh = tier.h - 18;
              return (
                <path
                  key={cIdx}
                  d={`M${nx - nw / 2} ${tier.y + tier.h - 9}v${-nh * 0.58}c0-${nh * 0.34} ${nw / 2}-${nh * 0.44} ${nw / 2}-${nh * 0.44}s${nw / 2} ${nh * 0.1} ${nw / 2} ${nh * 0.44}v${nh * 0.58}Z`}
                  fill="#2f030a"
                  stroke="#ffb400"
                  strokeOpacity="0.55"
                  strokeWidth="1"
                />
              );
            })}
          </g>
        );
      })}

      {/* Central sanctum entrance archway */}
      <path
        d="M140 318v-42c0-20 16-36 36-36s36 16 36 36v42H140Z"
        fill="#240208"
        stroke="#ffb400"
        strokeWidth="2"
      />
      <path
        d="M150 318v-38c0-14 12-26 26-26s26 12 26 26v38"
        fill="#3b040e"
        stroke="#ffd36b"
        strokeOpacity="0.65"
        strokeWidth="1.2"
      />
      {/* Warm sanctum lamp glow inside archway */}
      <path
        d="M176 286c3.2 4.5 5 7.4 5 10.6a5 5 0 0 1-10 0c0-3.2 1.8-6.1 5-10.6Z"
        fill="#ffb400"
        fillOpacity="0.92"
      />
      <rect x="167" y="302" width="18" height="4" rx="2" fill="#ffd36b" />

      {/* Plinth foundation */}
      <rect x="12" y="318" width="328" height="12" rx="3" fill="url(#kovilGoldBand)" />
      <rect x="4" y="330" width="344" height="14" rx="4" fill="#3a040d" stroke="#ffb400" strokeOpacity="0.5" strokeWidth="1" />
    </svg>
  );
}

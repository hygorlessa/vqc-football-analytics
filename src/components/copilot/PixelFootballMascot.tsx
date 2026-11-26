import React from 'react';

export type MascotMood = 'idle' | 'thinking' | 'talking' | 'celebrating' | 'puzzled' | 'writing' | 'hiding' | 'peeking' | 'key' | 'timeout';

interface PixelFootballMascotProps {
  mood?: MascotMood;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  onClick?: () => void;
}

export const PixelFootballMascot: React.FC<PixelFootballMascotProps> = ({
  mood = 'idle',
  size = 'md',
  className = '',
  onClick
}) => {
  const sizeMap = {
    sm: 36,
    md: 52,
    lg: 72,
    xl: 96
  };

  const dim = sizeMap[size];

  return (
    <div
      onClick={onClick}
      className={`relative inline-flex items-center justify-center select-none cursor-pointer group transition-transform ${className}`}
      style={{ width: dim, height: dim }}
      title="Coach Pigskin — VQC Tactical Copilot"
    >
      <style>{`
        @keyframes vqc-mascot-float {
          0%, 100% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-4px) rotate(1deg); }
        }
        @keyframes vqc-mascot-celebrate {
          0%, 100% { transform: translateY(0px) scale(1); }
          30% { transform: translateY(-8px) scale(1.08) rotate(-3deg); }
          60% { transform: translateY(-2px) scale(0.96) rotate(3deg); }
        }
        @keyframes vqc-mascot-thinking {
          0%, 100% { transform: rotate(-2deg); }
          50% { transform: rotate(3deg); }
        }
        @keyframes vqc-mascot-blink {
          0%, 92%, 100% { transform: scaleY(1); }
          96% { transform: scaleY(0.1); }
        }
        @keyframes vqc-mascot-talk {
          0%, 100% { transform: scaleY(0.4); }
          50% { transform: scaleY(1.4); }
        }
        @keyframes vqc-mascot-led {
          0%, 100% { opacity: 0.3; }
          50% { opacity: 1; filter: drop-shadow(0 0 6px #06b6d4); }
        }
        .vqc-float { animation: vqc-mascot-float 3s ease-in-out infinite; }
        .vqc-celebrate { animation: vqc-mascot-celebrate 0.7s cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }
        .vqc-thinking { animation: vqc-mascot-thinking 1.2s ease-in-out infinite; }
        .vqc-blink { animation: vqc-mascot-blink 4s infinite; transform-origin: center; }
        .vqc-mouth-talk { animation: vqc-mascot-talk 0.3s ease-in-out infinite; transform-origin: center; }
        .vqc-mic-led { animation: vqc-mascot-led 1s ease-in-out infinite; }
        @keyframes vqc-mascot-dot { 0%, 100% { opacity: 0.2; } 50% { opacity: 1; } }
        @keyframes vqc-mascot-sparkle { 0%, 100% { opacity: 0; transform: scale(0.6); } 50% { opacity: 1; transform: scale(1); } }
        @keyframes vqc-mascot-wobble { 0%, 100% { transform: rotate(-6deg); } 50% { transform: rotate(6deg); } }
        .vqc-dot-1 { animation: vqc-mascot-dot 1s infinite; }
        .vqc-dot-2 { animation: vqc-mascot-dot 1s 0.2s infinite; }
        .vqc-dot-3 { animation: vqc-mascot-dot 1s 0.4s infinite; }
        .vqc-sparkle { animation: vqc-mascot-sparkle 0.9s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
        .vqc-puzzled { animation: vqc-mascot-wobble 2.4s ease-in-out infinite; }
        @keyframes vqc-mascot-writing { 0%, 100% { transform: translateY(0) rotate(-1deg); } 50% { transform: translateY(-1px) rotate(1.5deg); } }
        @keyframes vqc-line-write { 0% { transform: scaleX(0); } 55%, 100% { transform: scaleX(1); } }
        @keyframes vqc-pencil-move { 0% { transform: translate(-3px, 0); } 25% { transform: translate(0, 0.5px); } 50% { transform: translate(-3px, 2px); } 75% { transform: translate(0, 2.5px); } 100% { transform: translate(-3px, 4px); } }
        @keyframes vqc-look-around { 0%, 55%, 100% { transform: translateX(0); } 62%, 72% { transform: translateX(-1px); } 80%, 90% { transform: translateX(1px); } }
        .vqc-writing { animation: vqc-mascot-writing 0.9s ease-in-out infinite; }
        .vqc-line { transform-box: fill-box; transform-origin: left center; animation: vqc-line-write 2.4s steps(6, end) infinite; }
        .vqc-line-2 { animation-delay: 0.8s; }
        .vqc-line-3 { animation-delay: 1.6s; }
        .vqc-pencil { animation: vqc-pencil-move 2.4s linear infinite; }
        .vqc-look { animation: vqc-look-around 7s ease-in-out infinite; }
        @keyframes vqc-hands-press { 0% { transform: translateY(3px); opacity: 0; } 100% { transform: translateY(0); opacity: 1; } }
        @keyframes vqc-key-swing { 0%, 100% { transform: rotate(-8deg); } 50% { transform: rotate(8deg); } }
        @keyframes vqc-peek-finger { 0%, 60%, 100% { transform: translateY(0); } 70%, 90% { transform: translateY(-1px); } }
        @keyframes vqc-t-raise { 0% { transform: translateY(5px); opacity: 0; } 100% { transform: translateY(0); opacity: 1; } }
        .vqc-t-sign { animation: vqc-t-raise 0.25s ease-out both; }
        .vqc-hands { animation: vqc-hands-press 0.35s ease-out both; }
        .vqc-key { transform-box: fill-box; transform-origin: 20% 50%; animation: vqc-key-swing 1.4s ease-in-out infinite; }
        .vqc-peek { animation: vqc-peek-finger 2.2s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .vqc-float, .vqc-celebrate, .vqc-thinking, .vqc-puzzled, .vqc-blink, .vqc-mouth-talk, .vqc-mic-led, .vqc-dot-1, .vqc-dot-2, .vqc-dot-3, .vqc-sparkle, .vqc-writing, .vqc-line, .vqc-pencil, .vqc-look, .vqc-hands, .vqc-key, .vqc-peek, .vqc-t-sign { animation: none !important; }
        }      `}</style>

      {/* SVG Retro Pixel Art Football (24x24 pixel grid) */}
      <svg
        viewBox="0 0 24 24"
        width={dim}
        height={dim}
        shapeRendering="crispEdges"
        className={`filter drop-shadow-[0_4px_12px_rgba(6,182,212,0.3)] transition-transform ${
          mood === 'celebrating'
            ? 'vqc-celebrate'
            : mood === 'thinking'
            ? 'vqc-thinking'
            : mood === 'puzzled'
            ? 'vqc-puzzled'
            : mood === 'writing'
            ? 'vqc-writing'
            : 'vqc-float'
        }`}
      >
        {/* --- SHADOW --- */}
        <rect x="5" y="21" width="14" height="1" fill="#020617" opacity="0.6" />
        <rect x="7" y="22" width="10" height="1" fill="#020617" opacity="0.4" />

        {/* --- FOOTBALL OUTLINE (Black/Dark Brown) --- */}
        <rect x="8" y="4" width="8" height="1" fill="#271306" />
        <rect x="5" y="5" width="3" height="1" fill="#271306" />
        <rect x="16" y="5" width="3" height="1" fill="#271306" />
        <rect x="3" y="6" width="2" height="2" fill="#271306" />
        <rect x="19" y="6" width="2" height="2" fill="#271306" />
        <rect x="2" y="8" width="1" height="8" fill="#271306" />
        <rect x="21" y="8" width="1" height="8" fill="#271306" />
        <rect x="3" y="16" width="2" height="2" fill="#271306" />
        <rect x="19" y="16" width="2" height="2" fill="#271306" />
        <rect x="5" y="18" width="3" height="1" fill="#271306" />
        <rect x="16" y="18" width="3" height="1" fill="#271306" />
        <rect x="8" y="19" width="8" height="1" fill="#271306" />

        {/* --- FOOTBALL BODY BASE (Leather Brown) --- */}
        <rect x="8" y="5" width="8" height="1" fill="#8B4513" />
        <rect x="5" y="6" width="14" height="2" fill="#9A5018" />
        <rect x="3" y="8" width="18" height="8" fill="#8B4513" />
        <rect x="5" y="16" width="14" height="2" fill="#783A0E" />
        <rect x="8" y="18" width="8" height="1" fill="#6B3410" />

        {/* --- HIGHLIGHT (Top specular shine) --- */}
        <rect x="9" y="5" width="6" height="1" fill="#BA6828" />
        <rect x="8" y="6" width="2" height="1" fill="#BA6828" />

        {/* --- WHITE LEATHER STRIPES (Left & Right ends) --- */}
        {/* Left Stripe */}
        <rect x="5" y="7" width="1" height="10" fill="#FFFFFF" />
        <rect x="6" y="8" width="1" height="8" fill="#E2E8F0" />
        {/* Right Stripe */}
        <rect x="18" y="7" width="1" height="10" fill="#FFFFFF" />
        <rect x="17" y="8" width="1" height="8" fill="#E2E8F0" />

        {/* --- WHITE STITCHED LACES --- */}
        {/* Horizontal Center Seam */}
        <rect x="9" y="7" width="6" height="1" fill="#FFFFFF" />
        {/* Vertical Cross Stitches */}
        <rect x="10" y="6" width="1" height="3" fill="#FFFFFF" />
        <rect x="12" y="6" width="1" height="3" fill="#FFFFFF" />
        <rect x="14" y="6" width="1" height="3" fill="#FFFFFF" />

        {/* --- COACH HEADSET --- */}
        {/* Headband Over Top */}
        <rect x="7" y="2" width="10" height="1" fill="#0F172A" />
        <rect x="6" y="3" width="1" height="2" fill="#334155" />
        <rect x="17" y="3" width="1" height="2" fill="#334155" />
        <rect x="8" y="1" width="8" height="1" fill="#0284C7" />

        {/* Left Ear Muff (Headphone Cup) */}
        <rect x="1" y="9" width="2" height="6" fill="#0F172A" />
        <rect x="1" y="10" width="1" height="4" fill="#0284C7" />
        <rect x="2" y="10" width="1" height="4" fill="#38BDF8" />

        {/* Right Ear Muff */}
        <rect x="21" y="9" width="2" height="6" fill="#0F172A" />
        <rect x="22" y="10" width="1" height="4" fill="#0284C7" />
        <rect x="21" y="10" width="1" height="4" fill="#38BDF8" />

        {/* Microphone Boom Arm (Curves from left ear towards mouth) */}
        <rect x="2" y="15" width="2" height="1" fill="#475569" />
        <rect x="4" y="16" width="3" height="1" fill="#475569" />
        <rect x="7" y="16" width="1" height="2" fill="#475569" />

        {/* Glowing Tactical Cyan LED on Mic Tip */}
        <rect x="8" y="17" width="2" height="1" fill="#06B6D4" className="vqc-mic-led" />
        <rect x="8" y="16" width="1" height="1" fill="#A5F3FC" />

        {/* --- MASCOT EYES --- */}
        {mood === 'hiding' ? null : mood === 'celebrating' ? (
          /* Happy "^ ^" eyes */
          <g>
            <rect x="8" y="11" width="1" height="1" fill="#FFFFFF" />
            <rect x="9" y="10" width="2" height="1" fill="#FFFFFF" />
            <rect x="11" y="11" width="1" height="1" fill="#FFFFFF" />

            <rect x="13" y="11" width="1" height="1" fill="#FFFFFF" />
            <rect x="14" y="10" width="2" height="1" fill="#FFFFFF" />
            <rect x="16" y="11" width="1" height="1" fill="#FFFFFF" />
          </g>
        ) : (
          /* Normal / Thinking Eyes with Blinking */
          <g className="vqc-blink">
            {/* Left Eye */}
            <rect x="8" y="11" width="3" height="3" fill="#FFFFFF" />
            <g className="vqc-look">
              <rect x="9" y="12" width="2" height="2" fill="#0F172A" />
              <rect x="10" y="12" width="1" height="1" fill="#38BDF8" />
            </g>

            {/* Right Eye */}
            <rect x="13" y="11" width="3" height="3" fill="#FFFFFF" />
            <g className="vqc-look">
              <rect x="14" y="12" width="2" height="2" fill="#0F172A" />
              <rect x="15" y="12" width="1" height="1" fill="#38BDF8" />
            </g>

            {/* Glasses / Coach Shades Rim (Optional sleek top frame) */}
            <rect x="7" y="10" width="10" height="1" fill="#047857" opacity="0.8" />
          </g>
        )}

        {/* --- MASCOT MOUTH --- */}
        {mood === 'talking' ? (
          <g className="vqc-mouth-talk">
            <rect x="11" y="15" width="2" height="2" fill="#1E293B" />
            <rect x="11" y="16" width="2" height="1" fill="#F43F5E" />
          </g>
        ) : mood === 'celebrating' ? (
          <g>
            <rect x="10" y="14" width="4" height="2" fill="#1E293B" />
            <rect x="11" y="15" width="2" height="1" fill="#F43F5E" />
          </g>
        ) : mood === 'puzzled' ? (
          /* Flat, unsure mouth */
          <rect x="10" y="15" width="4" height="1" fill="#271306" />
        ) : (
          /* Smirk / Confident Coach Smile */
          <g>
            <rect x="11" y="15" width="3" height="1" fill="#271306" />
            <rect x="13" y="14" width="1" height="1" fill="#271306" />
          </g>
        )}
        {/* --- MOOD OVERLAYS --- */}
        {mood === 'thinking' && (
          <g fill="#38BDF8">
            <rect className="vqc-dot-1" x="9" y="0" width="1" height="1" />
            <rect className="vqc-dot-2" x="11" y="0" width="1" height="1" />
            <rect className="vqc-dot-3" x="13" y="0" width="1" height="1" />
          </g>
        )}
        {mood === 'celebrating' && (
          <g fill="#FDE047">
            <rect className="vqc-sparkle" x="1" y="2" width="1" height="1" />
            <rect className="vqc-sparkle" x="22" y="3" width="1" height="1" style={{ animationDelay: '0.3s' }} />
            <rect className="vqc-sparkle" x="20" y="0" width="1" height="1" style={{ animationDelay: '0.6s' }} />
          </g>
        )}
        {mood === 'writing' && (
          <g data-testid="mascot-clipboard">
            <rect x="15" y="13" width="8" height="10" fill="#78350F" />
            <rect x="16" y="14" width="6" height="8" fill="#F8FAFC" />
            <rect x="17" y="12" width="4" height="2" fill="#94A3B8" />
            <rect className="vqc-line vqc-line-1" x="17" y="16" width="4" height="1" fill="#0EA5E9" />
            <rect className="vqc-line vqc-line-2" x="17" y="18" width="4" height="1" fill="#0EA5E9" />
            <rect className="vqc-line vqc-line-3" x="17" y="20" width="3" height="1" fill="#0EA5E9" />
            <g className="vqc-pencil">
              <rect x="21" y="15" width="1" height="3" fill="#FACC15" />
              <rect x="21" y="18" width="1" height="1" fill="#1E293B" />
            </g>
          </g>
        )}
        {/* Password typed: both gloves cover the eyes. */}
        {mood === 'hiding' && (
          <g data-testid="mascot-hands" className="vqc-hands">
            <rect x="6" y="10" width="6" height="5" fill="#271306" />
            <rect x="7" y="10" width="4" height="4" fill="#F1C9A0" />
            <rect x="7" y="13" width="4" height="1" fill="#D4A373" />
            <rect x="9" y="10" width="1" height="3" fill="#D4A373" />
            <rect x="12" y="10" width="6" height="5" fill="#271306" />
            <rect x="13" y="10" width="4" height="4" fill="#F1C9A0" />
            <rect x="13" y="13" width="4" height="1" fill="#D4A373" />
            <rect x="15" y="10" width="1" height="3" fill="#D4A373" />
          </g>
        )}
        {/* Password shown: one glove stays, the other lifts so one eye looks at the screen. */}
        {mood === 'peeking' && (
          <g data-testid="mascot-peek">
            <g className="vqc-hands">
              <rect x="6" y="10" width="6" height="5" fill="#271306" />
              <rect x="7" y="10" width="4" height="4" fill="#F1C9A0" />
              <rect x="7" y="13" width="4" height="1" fill="#D4A373" />
              <rect x="9" y="10" width="1" height="3" fill="#D4A373" />
            </g>
            <g className="vqc-peek">
              <rect x="15" y="6" width="6" height="4" fill="#271306" />
              <rect x="16" y="7" width="4" height="2" fill="#F1C9A0" />
              <rect x="16" y="9" width="1" height="1" fill="#D4A373" />
            </g>
          </g>
        )}
        {/* Recovery: holds a golden key. */}
        {mood === 'key' && (
          <g data-testid="mascot-key" className="vqc-key">
            <rect x="16" y="14" width="5" height="1" fill="#A16207" />
            <rect x="15" y="15" width="1" height="3" fill="#A16207" />
            <rect x="21" y="15" width="1" height="3" fill="#A16207" />
            <rect x="16" y="18" width="5" height="1" fill="#A16207" />
            <rect x="16" y="15" width="5" height="3" fill="#FACC15" />
            <rect x="17" y="16" width="3" height="1" fill="#271306" />
            <rect x="21" y="19" width="2" height="1" fill="#A16207" />
            <rect x="18" y="19" width="3" height="1" fill="#FACC15" />
            <rect x="18" y="20" width="1" height="2" fill="#FACC15" />
            <rect x="20" y="20" width="1" height="1" fill="#FACC15" />
            <rect x="17" y="21" width="2" height="1" fill="#A16207" />
          </g>
        )}
        {/* Timeout: a coach's "T" with his hands, one flat glove across the other. */}
        {mood === 'timeout' && (
          <g data-testid="mascot-timeout" className="vqc-t-sign">
            <rect x="18" y="11" width="4" height="8" fill="#271306" />
            <rect x="19" y="11" width="2" height="7" fill="#F1C9A0" />
            <rect x="19" y="17" width="2" height="1" fill="#D4A373" />
            <rect x="15" y="7" width="8" height="5" fill="#271306" />
            <rect x="16" y="8" width="6" height="3" fill="#F1C9A0" />
            <rect x="16" y="10" width="6" height="1" fill="#D4A373" />
          </g>
        )}
        {mood === 'puzzled' && (
          <g fill="#FDE047">
            <rect x="19" y="0" width="2" height="1" />
            <rect x="21" y="1" width="1" height="1" />
            <rect x="20" y="2" width="1" height="1" />
            <rect x="20" y="4" width="1" height="1" />
          </g>
        )}
      </svg>

      {/* Online indicator badge */}
      <span className="absolute -bottom-0.5 -right-0.5 flex h-3 w-3">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
        <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500 border border-slate-900 shadow"></span>
      </span>
    </div>
  );
};

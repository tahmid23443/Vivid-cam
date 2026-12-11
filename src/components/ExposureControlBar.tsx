import React from 'react';
import { Plus, Minus } from 'lucide-react';
import { soundEngine } from '../engine/soundEffects';

interface ExposureControlBarProps {
  exposureEV: number;
  onChangeExposureEV: (ev: number) => void;
  onClose?: () => void;
}

export const ExposureControlBar: React.FC<ExposureControlBarProps> = ({
  exposureEV,
  onChangeExposureEV,
  onClose,
}) => {
  const stepEV = (delta: number) => {
    soundEngine.playTick();
    const next = Math.max(-2, Math.min(2, Number((exposureEV + delta).toFixed(1))));
    onChangeExposureEV(next);
  };

  return (
    <div
      className="w-full max-w-md mx-auto rounded-2xl bg-[#111113]/96 border border-white/15 px-4 py-3 text-white shadow-2xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-medium text-white/80">Exposure Compensation</span>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold font-mono-nums text-[#FFD60A]">
            {exposureEV > 0 ? `+${exposureEV.toFixed(1)}` : exposureEV.toFixed(1)} EV
          </span>
          {Math.abs(exposureEV) >= 0.05 && (
            <button
              type="button"
              onClick={() => onChangeExposureEV(0)}
              className="text-[11px] text-white/70 hover:text-white px-1.5 py-0.5 rounded bg-white/10"
            >
              Reset
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="text-[11px] font-semibold text-white/85 hover:text-white px-2 py-0.5 rounded bg-white/15"
            >
              Done
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => stepEV(-0.3)}
          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          aria-label="Decrease exposure"
        >
          <Minus className="w-4 h-4" />
        </button>

        <div className="flex-1 relative py-2">
          <input
            type="range"
            min={-2}
            max={2}
            step={0.1}
            value={exposureEV}
            onChange={(e) => onChangeExposureEV(Number(e.target.value))}
            aria-label="Exposure compensation EV"
            className="ios-slider w-full"
          />
          <div className="flex justify-between text-[10px] font-mono-nums text-white/45 mt-1 px-1">
            <span>-2.0</span>
            <span>-1.0</span>
            <span>0.0</span>
            <span>+1.0</span>
            <span>+2.0</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => stepEV(0.3)}
          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          aria-label="Increase exposure"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

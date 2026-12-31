import './TransitLoadingAnimation.css';
import { isPrague, isRijeka, network, timetableCity } from '../services/network';

type TransitMode = 'train' | 'bus' | 'tram';

interface TransitLoadingAnimationProps {
  mode: TransitMode;
  label: string;
  compact?: boolean;
}

const STOPS = 5;
const VEHICLE_IMAGE: Record<TransitMode, string> = {
  // Rijeka i većina gradova nemaju tramvaja
  tram: timetableCity ? `/vehicle-icons/city/${network}${timetableCity.trams ? '-tram' : ''}.webp` : isRijeka ? '/vehicle-icons/autotrolej/man12.webp' : isPrague ? '/vehicle-icons/pid-tram.webp' : '/vehicle-icons/zet-tram.webp',
  bus: timetableCity ? `/vehicle-icons/city/${network}.webp` : isRijeka ? '/vehicle-icons/autotrolej/man12.webp' : isPrague ? '/vehicle-icons/pid-bus.webp' : '/vehicle-icons/zet-bus.webp',
  train: '/vehicle-icons/hzpp-train.webp',
};

/** Vozilo vozi od stajališta do stajališta, staje i pali ih. Animacija je u CSS-u (vidi TransitLoadingAnimation.css). */
export default function TransitLoadingAnimation({ mode, label, compact = false }: TransitLoadingAnimationProps) {
  return (
    <div className={`transit-loader${compact ? ' transit-loader--compact' : ''}`} role="status" aria-live="polite" aria-busy="true">
      <div className={`transit-loader__scene transit-loader__scene--${mode}`} aria-hidden="true">
        <div className="transit-loader__line">
          {Array.from({ length: STOPS }, (_, i) => (
            <span key={i} className="transit-loader__stop" style={{ left: `${(i / (STOPS - 1)) * 100}%` }}>
              <span className="transit-loader__ring" />
            </span>
          ))}
        </div>
        <div className="transit-loader__vehicle">
          <img src={VEHICLE_IMAGE[mode]} alt="" width={260} draggable={false} />
        </div>
      </div>
      <span className="transit-loader__label">{label}</span>
    </div>
  );
}

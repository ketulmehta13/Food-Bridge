import { FOOD_TYPES } from '../../../constants/index.js';

// Small coloured pill: Veg (green), Non-veg (red), Vegan (teal).
const STYLES = {
  [FOOD_TYPES.VEG]: { text: 'Veg', className: 'bg-green-100 text-green-800 ring-green-600/20' },
  [FOOD_TYPES.NON_VEG]: { text: 'Non-veg', className: 'bg-red-100 text-red-800 ring-red-600/20' },
  [FOOD_TYPES.VEGAN]: { text: 'Vegan', className: 'bg-teal-100 text-teal-800 ring-teal-600/20' },
};

export default function FoodTypeBadge({ type }) {
  const style = STYLES[type];
  if (!style) return null;
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${style.className}`}>
      {style.text}
    </span>
  );
}

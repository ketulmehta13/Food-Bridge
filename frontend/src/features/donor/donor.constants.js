// Shared food enums (re-exported so existing donor imports keep working).
export { FOOD_TYPES, FOOD_CATEGORIES, FOOD_UNITS } from '../../constants/index.js';

export const SAFETY_CHECKS = Object.freeze([
  ['preparedHygienically', 'Prepared hygienically'],
  ['storedAtSafeTemperature', 'Stored at a safe temperature'],
  ['packedAndCovered', 'Packed and covered'],
  ['notSpoiled', 'Not spoiled'],
]);

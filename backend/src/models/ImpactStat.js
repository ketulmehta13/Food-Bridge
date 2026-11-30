import mongoose from 'mongoose';
import { IMPACT_SCOPES, USER_TYPES } from '../constants/index.js';

// Pre-computed impact totals, so dashboards never aggregate all donations on each request.
// One document per (scope, refId, month). Written only by services/impact.service.js.
//   scope GLOBAL: refId "global"         scope CITY: refId = normalized city
//   scope USER:   refId = user id, userType DONOR | NGO
//   month: "YYYY-MM" (Asia/Kolkata) or "ALL" for all-time totals

const counter = { type: Number, default: 0, min: 0 };

const impactStatSchema = new mongoose.Schema(
  {
    scope: { type: String, enum: Object.values(IMPACT_SCOPES), required: true },
    refId: { type: String, required: true, maxlength: 100 },
    userType: { type: String, enum: Object.values(USER_TYPES) },
    month: { type: String, required: true, match: /^(\d{4}-(0[1-9]|1[0-2])|ALL)$/ },
    mealsSaved: counter,
    kgSaved: counter,
    co2AvoidedKg: counter,
    donationsCount: counter,
  },
  { timestamps: true }
);

impactStatSchema.index({ scope: 1, refId: 1, month: 1 }, { unique: true });
impactStatSchema.index({ scope: 1, userType: 1, month: 1, mealsSaved: -1 }); // leaderboard

export const ImpactStat = mongoose.model('ImpactStat', impactStatSchema);

import mongoose from 'mongoose';
import { CLAIM_REQUEST_STATUS } from '../constants/index.js';

// A request by an NGO for PART of an available donation (e.g. 2 of the 10 pizzas). Owner: Jay.
// The donor approves or rejects it (or it is approved at once when the donor allowed that).
// On approval the donation is split: the requested part becomes a new donation, CLAIMED by the
// NGO, and the original keeps the rest. Written only by services/claimRequest.service.js.

const { ObjectId } = mongoose.Schema.Types;

const requestedItemSchema = new mongoose.Schema(
  {
    index: { type: Number, required: true, min: 0 }, // position in the donation's items at request time
    name: { type: String, required: true, trim: true, maxlength: 100 },
    unit: { type: String, required: true, trim: true, maxlength: 20 },
    quantity: { type: Number, required: true, min: 0.01, max: 10000 },
  },
  { _id: false }
);

const claimRequestSchema = new mongoose.Schema(
  {
    donation: { type: ObjectId, ref: 'Donation', required: true },
    donor: { type: ObjectId, ref: 'User', required: true },
    ngo: { type: ObjectId, ref: 'User', required: true },
    items: {
      type: [requestedItemSchema],
      validate: { validator: (arr) => arr.length >= 1, message: 'Request at least one item' },
    },
    status: { type: String, enum: Object.values(CLAIM_REQUEST_STATUS), default: CLAIM_REQUEST_STATUS.PENDING },
    expiresAt: { type: Date, required: true },
    autoApproved: { type: Boolean, default: false },
    decidedAt: Date,
    reason: { type: String, trim: true, maxlength: 300 }, // why it was rejected / closed
    // The new donation created for the NGO on approval (or the original, when it took everything).
    resultDonation: { type: ObjectId, ref: 'Donation' },
  },
  { timestamps: true }
);

claimRequestSchema.index({ donation: 1, status: 1, createdAt: 1 }); // the donor's request list
claimRequestSchema.index({ ngo: 1, createdAt: -1 }); // "my requests"
claimRequestSchema.index({ status: 1, expiresAt: 1 }); // expiry job
// One open request per NGO per donation (a decided one does not block a new request).
claimRequestSchema.index(
  { donation: 1, ngo: 1 },
  { unique: true, partialFilterExpression: { status: CLAIM_REQUEST_STATUS.PENDING } }
);

claimRequestSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

export const ClaimRequest = mongoose.model('ClaimRequest', claimRequestSchema);

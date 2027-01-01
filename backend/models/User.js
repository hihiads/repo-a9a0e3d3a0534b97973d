import mongoose from 'mongoose';

const rareVehicleFollowSchema = new mongoose.Schema({
  vehicleId: { type: String, required: true },
  language: { type: String, enum: ['hr', 'en'], required: true }
}, { _id: false });

const designCheckoutAttemptSchema = new mongoose.Schema({
  id: { type: String, required: true },
  priceId: { type: String, required: true },
  email: { type: String, required: true },
  origin: { type: String, required: true },
  liveMode: { type: Boolean, required: true },
  createdAt: { type: Date, required: true },
  requestJson: { type: String, required: true },
  sessionId: { type: String, default: null },
  status: { type: String, enum: ['creating', 'open', 'processing', 'expired', 'failed', 'paid'], required: true }
}, { _id: false });

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    index: true
  },
  passwordHash: {
    type: String,
    required: true
  },
  googleSubject: {
    type: String,
    default: undefined,
    unique: true,
    sparse: true
  },
  emailVerified: {
    type: Boolean,
    default: false
  },
  // '10-15' ostaje za račune otvorene prije granice od 13 godina (Google Play: publika 13+)
  ageRange: { type: String, enum: ['10-15', '13-15', '16+'], default: null },
  guardianEmail: { type: String, default: null },
  guardianConsentAt: { type: Date, default: null },
  termsVersion: { type: String, default: null },
  termsAcceptedAt: { type: Date, default: null },
  rareVehicleFollows: { type: [rareVehicleFollowSchema], default: undefined, select: false },
  rareAlertDay: { type: new mongoose.Schema({ date: String, vehicles: [String] }, { _id: false }), select: false },
  vehicleReportsBlockedUntil: { type: Date, select: false },
  jamModerator: { type: Boolean, default: undefined, select: false },
  premiumDesignPurchasedAt: { type: Date, default: null, select: false },
  premiumDesignCheckoutAttempt: { type: designCheckoutAttemptSchema, default: null, select: false },
  premiumDesignPaymentId: { type: String, default: null, select: false },
  sessionVersion: {
    type: Number,
    default: 0
  },
  activeDays: { type: [String], default: undefined, index: true, sparse: true },
  emailVerificationToken: {
    type: String,
    default: null
  },
  emailVerificationExpires: {
    type: Date,
    default: null
  },
  passwordResetToken: {
    type: String,
    default: null
  },
  passwordResetExpires: {
    type: Date,
    default: null
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

userSchema.index({ 'rareVehicleFollows.vehicleId': 1 }, { sparse: true });
userSchema.index({ emailVerificationToken: 1 }, { sparse: true });
userSchema.index({ passwordResetToken: 1 }, { sparse: true });
userSchema.index({ createdAt: 1 }, { expireAfterSeconds: 86400, partialFilterExpression: { emailVerified: false } });

export default mongoose.model('User', userSchema);

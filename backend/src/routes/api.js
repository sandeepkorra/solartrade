import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { body, param } from 'express-validator';
import { authenticate, authorize, asyncRoute, validate } from '../middleware.js';
import { User, SolarPlant, SmartMeter, MeterReading, EnergyListing, Match, Transaction, Settlement, GridZone, GridReading, PricingRule, PriceHistory, Notification, Dispute, CarbonCertificate } from '../models.js';
import { simulateReading } from '../services/simulation.js';

const api = Router();
const tokenFor = (user) => jwt.sign({ id: user._id, role: user.role, name: user.name }, process.env.JWT_SECRET, { expiresIn: '7d' });
const publicUser = (user) => ({ id: user._id, name: user.name, email: user.email, role: user.role, zone: user.zone, status: user.status });
const notify = async (io, user, title, message, type = 'INFO') => {
  const notification = await Notification.create({ user, title, message, type });
  io?.to(`user:${user}`).emit('notification:new', notification);
  return notification;
};
const rows = (query) => query.sort({ createdAt: -1 });

api.post('/auth/register', [body('name').trim().notEmpty(), body('email').isEmail(), body('password').isLength({ min: 8 }), body('role').optional().isIn(['prosumer', 'consumer']), validate], asyncRoute(async (req, res) => {
  const { name, email, password, role = 'consumer', zone = 'North Loop' } = req.body;
  const user = await User.create({ name, email, password: await bcrypt.hash(password, 12), role, zone });
  if (role === 'prosumer') {
    const plant = await SolarPlant.create({ user: user._id, name: `${name}'s rooftop`, capacityKw: 6, source: 'Rooftop solar', location: zone });
    await SmartMeter.create({ user: user._id, plant: plant._id, serial: `SM-${String(user._id).slice(-8)}`, zone });
  }
  res.status(201).json({ success: true, data: { user: publicUser(user), token: tokenFor(user) } });
}));
api.post('/auth/login', [body('email').isEmail(), body('password').notEmpty(), validate], asyncRoute(async (req, res) => {
  const user = await User.findOne({ email: req.body.email.toLowerCase() }).select('+password');
  if (!user || !(await bcrypt.compare(req.body.password, user.password))) return res.status(401).json({ success: false, message: 'Email or password is incorrect' });
  if (user.status !== 'ACTIVE') return res.status(403).json({ success: false, message: 'This account is inactive' });
  res.json({ success: true, data: { user: publicUser(user), token: tokenFor(user) } });
}));
api.get('/auth/me', authenticate, asyncRoute(async (req, res) => res.json({ success: true, data: publicUser(await User.findById(req.user.id)) })));

api.use(authenticate);

// Smart meter: six endpoints.
api.post('/meters/simulate', authorize('admin'), asyncRoute(async (req, res) => res.status(201).json({ success: true, data: await simulateReading(req.app.get('io')) })));
api.get('/meters/current', asyncRoute(async (req, res) => {
  const reading = await MeterReading.findOne({ user: req.user.id }).sort({ timestamp: -1 });
  res.json({ success: true, data: reading });
}));
api.get('/meters/history', asyncRoute(async (req, res) => res.json({ success: true, data: await MeterReading.find({ user: req.user.role === 'admin' && req.query.userId ? req.query.userId : req.user.id }).sort({ timestamp: -1 }).limit(Math.min(Number(req.query.limit) || 100, 500)) })));
api.get('/meters/generated', asyncRoute(async (req, res) => { const result = await MeterReading.aggregate([{ $match: { user: new (await import('mongoose')).default.Types.ObjectId(req.user.id) } }, { $group: { _id: null, totalKwh: { $sum: '$generation' } } }]); res.json({ success: true, data: { totalKwh: result[0]?.totalKwh || 0 } }); }));
api.get('/meters/consumed', asyncRoute(async (req, res) => { const result = await MeterReading.aggregate([{ $match: { user: new (await import('mongoose')).default.Types.ObjectId(req.user.id) } }, { $group: { _id: null, totalKwh: { $sum: '$consumption' } } }]); res.json({ success: true, data: { totalKwh: result[0]?.totalKwh || 0 } }); }));
api.get('/meters/balance', asyncRoute(async (req, res) => { const reading = await MeterReading.findOne({ user: req.user.id }).sort({ timestamp: -1 }); res.json({ success: true, data: { surplus: reading?.surplus || 0, deficit: reading?.gridImport || 0 } }); }));

// Marketplace: seven endpoints.
api.post('/listings', authorize('prosumer'), [body('availableKwh').isFloat({ gt: 0 }), body('pricePerKwh').isFloat({ gt: 0 }), validate], asyncRoute(async (req, res) => {
  const listing = await EnergyListing.create({ seller: req.user.id, availableKwh: req.body.availableKwh, pricePerKwh: req.body.pricePerKwh, zone: req.body.zone || 'North Loop', expiresAt: req.body.expiresAt || new Date(Date.now() + 86400000), energyType: req.body.energyType || 'Solar' });
  const io = req.app.get('io');
  io?.emit('marketplace:update', { type: 'listing:created', id: listing._id });
  const consumers = await User.find({ role: 'consumer', status: 'ACTIVE' }).select('_id');
  await Promise.all(consumers.map((consumer) => notify(io, consumer._id, 'Fresh solar energy', `${listing.availableKwh} kWh is available in ${listing.zone}.`, 'MARKETPLACE')));
  res.status(201).json({ success: true, data: listing });
}));
api.get('/listings', asyncRoute(async (_req, res) => res.json({ success: true, data: await EnergyListing.find({ status: 'AVAILABLE', expiresAt: { $gt: new Date() } }).populate('seller', 'name zone').sort({ createdAt: -1 }) })));
api.get('/listings/search', asyncRoute(async (req, res) => {
  const filter = { status: 'AVAILABLE', expiresAt: { $gt: new Date() } };
  if (req.query.zone) filter.zone = new RegExp(String(req.query.zone), 'i');
  if (req.query.maxPrice) filter.pricePerKwh = { $lte: Number(req.query.maxPrice) };
  if (req.query.minKwh) filter.availableKwh = { $gte: Number(req.query.minKwh) };
  res.json({ success: true, data: await EnergyListing.find(filter).populate('seller', 'name zone').sort({ pricePerKwh: 1 }) });
}));
api.get('/listings/mine', authorize('prosumer'), asyncRoute(async (req, res) => res.json({ success: true, data: await EnergyListing.find({ seller: req.user.id }).sort({ createdAt: -1 }) })));
api.get('/listings/:id', [param('id').isMongoId(), validate], asyncRoute(async (req, res) => { const listing = await EnergyListing.findById(req.params.id).populate('seller', 'name zone'); if (!listing) return res.status(404).json({ success: false, message: 'Listing not found' }); res.json({ success: true, data: listing }); }));
api.put('/listings/:id', authorize('prosumer'), asyncRoute(async (req, res) => { const listing = await EnergyListing.findOneAndUpdate({ _id: req.params.id, seller: req.user.id, status: 'AVAILABLE' }, { $set: { availableKwh: req.body.availableKwh, pricePerKwh: req.body.pricePerKwh, expiresAt: req.body.expiresAt } }, { new: true, runValidators: true }); if (!listing) return res.status(404).json({ success: false, message: 'Active listing not found' }); res.json({ success: true, data: listing }); }));
api.delete('/listings/:id', authorize('prosumer'), asyncRoute(async (req, res) => { const listing = await EnergyListing.findOneAndUpdate({ _id: req.params.id, seller: req.user.id, status: 'AVAILABLE' }, { status: 'CANCELLED' }, { new: true }); if (!listing) return res.status(404).json({ success: false, message: 'Active listing not found' }); res.json({ success: true, data: listing }); }));

// Buyer/seller matching: five endpoints.
api.get('/matching/sellers', authorize('consumer'), asyncRoute(async (req, res) => { const needed = Number(req.query.kwh) || 1; const candidates = await EnergyListing.find({ status: 'AVAILABLE', availableKwh: { $gte: needed }, expiresAt: { $gt: new Date() } }).populate('seller', 'name zone'); const sorted = candidates.sort((a, b) => (a.zone === req.user.zone ? -1 : 0) - (b.zone === req.user.zone ? -1 : 0) || a.pricePerKwh - b.pricePerKwh); res.json({ success: true, data: sorted }); }));
api.get('/matching/buyers/:listingId', authorize('prosumer'), asyncRoute(async (req, res) => { const listing = await EnergyListing.findOne({ _id: req.params.listingId, seller: req.user.id }); if (!listing) return res.status(404).json({ success: false, message: 'Listing not found' }); res.json({ success: true, data: await User.find({ role: 'consumer', zone: listing.zone, status: 'ACTIVE' }).select('name email zone') }); }));
api.post('/matching/auto', authorize('consumer'), [body('kwh').isFloat({ gt: 0 }), validate], asyncRoute(async (req, res) => { const listing = await EnergyListing.findOne({ status: 'AVAILABLE', availableKwh: { $gte: req.body.kwh }, expiresAt: { $gt: new Date() } }).populate('seller'); if (!listing) return res.status(404).json({ success: false, message: 'No seller currently meets this request' }); const score = Math.round((listing.zone === req.user.zone ? 50 : 15) + Math.max(0, 35 - listing.pricePerKwh * 100)); const match = await Match.create({ buyer: req.user.id, seller: listing.seller._id, listing: listing._id, requestedKwh: req.body.kwh, score }); await notify(req.app.get('io'), listing.seller._id, 'Buyer match found', `${req.user.name} is interested in ${req.body.kwh} kWh.`, 'MATCH'); res.status(201).json({ success: true, data: await Match.findById(match._id).populate('seller', 'name zone').populate('listing') }); }));
api.get('/matching/results', asyncRoute(async (req, res) => { const query = req.user.role === 'admin' ? {} : { $or: [{ buyer: req.user.id }, { seller: req.user.id }] }; res.json({ success: true, data: await Match.find(query).populate('buyer seller', 'name zone').populate('listing').sort({ createdAt: -1 }) }); }));
api.delete('/matching/:id', asyncRoute(async (req, res) => { const match = await Match.findOneAndUpdate({ _id: req.params.id, $or: [{ buyer: req.user.id }, { seller: req.user.id }] }, { status: 'CANCELLED' }, { new: true }); if (!match) return res.status(404).json({ success: false, message: 'Match not found' }); res.json({ success: true, data: match }); }));

// Transactions and settlement: six endpoints.
api.post('/transactions', authorize('consumer'), [body('listingId').isMongoId(), body('energyKwh').isFloat({ gt: 0 }), validate], asyncRoute(async (req, res) => {
  const listing = await EnergyListing.findOne({ _id: req.body.listingId, status: 'AVAILABLE' });
  if (!listing || listing.expiresAt <= new Date() || listing.availableKwh < req.body.energyKwh) return res.status(400).json({ success: false, message: 'Listing is unavailable or has insufficient energy' });
  if (String(listing.seller) === req.user.id) return res.status(400).json({ success: false, message: 'You cannot buy your own listing' });
  const totalAmount = Number((listing.pricePerKwh * req.body.energyKwh).toFixed(2));
  const platformFee = Number((totalAmount * 0.03).toFixed(2));
  const transaction = await Transaction.create({ buyer: req.user.id, seller: listing.seller, listing: listing._id, energyKwh: req.body.energyKwh, pricePerKwh: listing.pricePerKwh, totalAmount, platformFee, settlementAmount: Number((totalAmount - platformFee).toFixed(2)), status: 'CONFIRMED' });
  listing.availableKwh = Number((listing.availableKwh - req.body.energyKwh).toFixed(2));
  if (!listing.availableKwh) listing.status = 'SOLD';
  await listing.save();
  await notify(req.app.get('io'), listing.seller, 'Purchase confirmed', `${req.body.energyKwh} kWh has been reserved.`, 'TRANSACTION');
  await notify(req.app.get('io'), req.user.id, 'Purchase confirmed', `Your ${req.body.energyKwh} kWh order is confirmed.`, 'TRANSACTION');
  req.app.get('io')?.emit('transaction:update', transaction);
  res.status(201).json({ success: true, data: transaction });
}));
api.get('/transactions/ledger', asyncRoute(async (req, res) => { const filter = req.user.role === 'admin' ? {} : { $or: [{ buyer: req.user.id }, { seller: req.user.id }] }; res.json({ success: true, data: await Settlement.find(filter).populate('buyer seller', 'name email').populate('transaction').sort({ createdAt: -1 }) }); }));
api.get('/transactions', asyncRoute(async (req, res) => { const filter = req.user.role === 'admin' ? {} : { $or: [{ buyer: req.user.id }, { seller: req.user.id }] }; res.json({ success: true, data: await Transaction.find(filter).populate('buyer seller', 'name zone').populate('listing').sort({ createdAt: -1 }) }); }));
api.get('/transactions/:id', asyncRoute(async (req, res) => { const transaction = await Transaction.findById(req.params.id).populate('buyer seller', 'name email zone'); if (!transaction) return res.status(404).json({ success: false, message: 'Transaction not found' }); if (req.user.role !== 'admin' && ![String(transaction.buyer._id), String(transaction.seller._id)].includes(req.user.id)) return res.status(403).json({ success: false, message: 'Not allowed to view this transaction' }); res.json({ success: true, data: transaction }); }));
api.patch('/transactions/:id/status', authorize('admin'), asyncRoute(async (req, res) => { const allowed = ['PENDING', 'MATCHED', 'CONFIRMED', 'ENERGY_DELIVERED', 'SETTLED', 'CANCELLED', 'DISPUTED']; if (!allowed.includes(req.body.status)) return res.status(400).json({ success: false, message: 'Invalid transaction status' }); const transaction = await Transaction.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true }); if (!transaction) return res.status(404).json({ success: false, message: 'Transaction not found' }); res.json({ success: true, data: transaction }); }));
api.post('/transactions/:id/settle', asyncRoute(async (req, res) => { const transaction = await Transaction.findById(req.params.id); if (!transaction) return res.status(404).json({ success: false, message: 'Transaction not found' }); if (req.user.role !== 'admin' && ![String(transaction.buyer), String(transaction.seller)].includes(req.user.id)) return res.status(403).json({ success: false, message: 'Not allowed to settle this transaction' }); if (transaction.status === 'SETTLED') return res.status(409).json({ success: false, message: 'Transaction is already settled' }); transaction.status = 'SETTLED'; await transaction.save(); const settlement = await Settlement.create({ transaction: transaction._id, buyer: transaction.buyer, seller: transaction.seller, energyKwh: transaction.energyKwh, totalAmount: transaction.totalAmount, platformFee: transaction.platformFee, settlementAmount: transaction.settlementAmount, status: 'SETTLED' }); await notify(req.app.get('io'), transaction.seller, 'Settlement complete', `Settlement of $${transaction.settlementAmount} is recorded.`, 'SETTLEMENT'); await notify(req.app.get('io'), transaction.buyer, 'Energy delivered', `${transaction.energyKwh} kWh order has been settled.`, 'SETTLEMENT'); res.json({ success: true, data: { transaction, settlement } }); }));

// Grid dashboard: five endpoints.
api.get('/grid/current', asyncRoute(async (_req, res) => res.json({ success: true, data: await GridReading.findOne().sort({ timestamp: -1 }) })));
api.get('/grid/history', asyncRoute(async (req, res) => res.json({ success: true, data: await GridReading.find().sort({ timestamp: -1 }).limit(Math.min(Number(req.query.limit) || 100, 500)) })));
api.get('/grid/generation', asyncRoute(async (_req, res) => { const row = await GridReading.aggregate([{ $group: { _id: null, total: { $sum: '$generation' }, latest: { $max: '$generation' } } }]); res.json({ success: true, data: { totalKwh: row[0]?.total || 0, currentKw: row[0]?.latest || 0 } }); }));
api.get('/grid/consumption', asyncRoute(async (_req, res) => { const row = await GridReading.aggregate([{ $group: { _id: null, total: { $sum: '$consumption' }, latest: { $max: '$consumption' } } }]); res.json({ success: true, data: { totalKwh: row[0]?.total || 0, currentKw: row[0]?.latest || 0 } }); }));
api.get('/grid/health', asyncRoute(async (_req, res) => { const current = await GridReading.findOne().sort({ timestamp: -1 }); const status = !current ? 'NO_DATA' : current.load > 1000 ? 'HIGH_LOAD' : 'STABLE'; res.json({ success: true, data: { status, currentLoad: current?.load || 0, gridImport: current?.gridImport || 0, gridExport: current?.gridExport || 0 } }); }));

// Dynamic pricing: five endpoints.
const computePrice = async () => { const rule = await PricingRule.findOne({ active: true }).sort({ createdAt: -1 }) || { basePrice: 0.18, peakMultiplier: 1.2 }; const grid = await GridReading.findOne().sort({ timestamp: -1 }); const supply = grid?.generation || 0; const demand = grid?.consumption || 0; const hour = new Date().getHours(); const peak = hour >= 17 && hour < 22; const ratio = demand / Math.max(supply, 0.1); return { price: Number((rule.basePrice * (peak ? rule.peakMultiplier : 1) * Math.min(1.5, Math.max(0.65, ratio))).toFixed(3)), demand, supply, peak }; };
api.get('/pricing/current', asyncRoute(async (_req, res) => res.json({ success: true, data: await computePrice() })));
api.post('/pricing/calculate', asyncRoute(async (_req, res) => { const data = await computePrice(); const history = await PriceHistory.create(data); req.app.get('io')?.emit('pricing:update', history); res.json({ success: true, data: history }); }));
api.put('/pricing/rules', authorize('admin'), asyncRoute(async (req, res) => { const rule = await PricingRule.create({ basePrice: req.body.basePrice ?? 0.18, peakMultiplier: req.body.peakMultiplier ?? 1.2, supplyWeight: req.body.supplyWeight ?? 0.35, demandWeight: req.body.demandWeight ?? 0.45, active: true }); res.json({ success: true, data: rule }); }));
api.get('/pricing/history', asyncRoute(async (_req, res) => res.json({ success: true, data: await PriceHistory.find().sort({ timestamp: -1 }).limit(100) })));
api.get('/pricing/forecast', asyncRoute(async (_req, res) => { const current = await computePrice(); res.json({ success: true, data: Array.from({ length: 12 }, (_, index) => ({ hour: `${String((new Date().getHours() + index) % 24).padStart(2, '0')}:00`, price: Number((current.price * (index >= 8 && index <= 12 ? 1.12 : 0.94 + Math.random() * 0.12)).toFixed(3)) })) }); }));

// Notifications: five endpoints.
api.post('/notifications', asyncRoute(async (req, res) => res.status(201).json({ success: true, data: await notify(req.app.get('io'), req.user.id, req.body.title, req.body.message, req.body.type) })));
api.get('/notifications', asyncRoute(async (req, res) => res.json({ success: true, data: await Notification.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(100) })));
api.patch('/notifications/:id/read', asyncRoute(async (req, res) => { const item = await Notification.findOneAndUpdate({ _id: req.params.id, user: req.user.id }, { read: true }, { new: true }); if (!item) return res.status(404).json({ success: false, message: 'Notification not found' }); res.json({ success: true, data: item }); }));
api.patch('/notifications/read-all', asyncRoute(async (req, res) => { const result = await Notification.updateMany({ user: req.user.id, read: false }, { read: true }); res.json({ success: true, data: { modifiedCount: result.modifiedCount } }); }));
api.delete('/notifications/:id', asyncRoute(async (req, res) => { const result = await Notification.deleteOne({ _id: req.params.id, user: req.user.id }); if (!result.deletedCount) return res.status(404).json({ success: false, message: 'Notification not found' }); res.json({ success: true, data: { deleted: true } }); }));

// Admin and grid management: five endpoints.
api.get('/admin/users', authorize('admin'), asyncRoute(async (req, res) => { const filter = req.query.role ? { role: req.query.role } : {}; res.json({ success: true, data: await User.find(filter).select('-password').sort({ createdAt: -1 }) }); }));
api.patch('/admin/users/:id/status', authorize('admin'), asyncRoute(async (req, res) => { if (!['ACTIVE', 'SUSPENDED'].includes(req.body.status)) return res.status(400).json({ success: false, message: 'Status must be ACTIVE or SUSPENDED' }); const user = await User.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true }).select('-password'); if (!user) return res.status(404).json({ success: false, message: 'User not found' }); res.json({ success: true, data: user }); }));
api.get('/admin/grid-stats', authorize('admin'), asyncRoute(async (_req, res) => { const users = await User.countDocuments({ status: 'ACTIVE' }); const current = await GridReading.findOne().sort({ timestamp: -1 }); res.json({ success: true, data: { activeUsers: users, generation: current?.generation || 0, consumption: current?.consumption || 0, gridLoad: current?.load || 0 } }); }));
api.route('/admin/zones').get(authorize('admin'), asyncRoute(async (_req, res) => res.json({ success: true, data: await GridZone.find().sort({ name: 1 }) }))).post(authorize('admin'), asyncRoute(async (req, res) => res.status(201).json({ success: true, data: await GridZone.create(req.body) })));
api.get('/admin/analytics', authorize('admin'), asyncRoute(async (_req, res) => { const [users, transactions, traded, certificates] = await Promise.all([User.countDocuments(), Transaction.countDocuments(), Transaction.aggregate([{ $match: { status: 'SETTLED' } }, { $group: { _id: null, energy: { $sum: '$energyKwh' }, revenue: { $sum: '$platformFee' } } }]), CarbonCertificate.aggregate([{ $group: { _id: null, avoided: { $sum: '$co2AvoidedKg' } } }])]); res.json({ success: true, data: { users, transactions, energyTraded: traded[0]?.energy || 0, platformRevenue: traded[0]?.revenue || 0, co2AvoidedKg: certificates[0]?.avoided || 0 } }); }));

// Disputes: five endpoints.
api.post('/disputes', asyncRoute(async (req, res) => { const transaction = await Transaction.findById(req.body.transactionId); if (!transaction || ![String(transaction.buyer), String(transaction.seller)].includes(req.user.id)) return res.status(400).json({ success: false, message: 'A related transaction is required' }); transaction.status = 'DISPUTED'; await transaction.save(); const dispute = await Dispute.create({ transaction: transaction._id, buyer: transaction.buyer, seller: transaction.seller, reason: req.body.reason, description: req.body.description, evidence: req.body.evidence }); res.status(201).json({ success: true, data: dispute }); }));
api.get('/disputes', asyncRoute(async (req, res) => { const filter = req.user.role === 'admin' ? {} : { $or: [{ buyer: req.user.id }, { seller: req.user.id }] }; res.json({ success: true, data: await Dispute.find(filter).populate('buyer seller transaction', 'name email status').sort({ createdAt: -1 }) }); }));
api.get('/disputes/:id', asyncRoute(async (req, res) => { const dispute = await Dispute.findById(req.params.id).populate('buyer seller transaction'); if (!dispute) return res.status(404).json({ success: false, message: 'Dispute not found' }); if (req.user.role !== 'admin' && ![String(dispute.buyer._id), String(dispute.seller._id)].includes(req.user.id)) return res.status(403).json({ success: false, message: 'Not allowed to view this dispute' }); res.json({ success: true, data: dispute }); }));
api.patch('/disputes/:id/status', authorize('admin'), asyncRoute(async (req, res) => { if (!['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'REJECTED'].includes(req.body.status)) return res.status(400).json({ success: false, message: 'Invalid dispute status' }); const dispute = await Dispute.findByIdAndUpdate(req.params.id, { status: req.body.status, adminResponse: req.body.adminResponse }, { new: true }); if (!dispute) return res.status(404).json({ success: false, message: 'Dispute not found' }); res.json({ success: true, data: dispute }); }));
api.post('/disputes/:id/resolve', authorize('admin'), asyncRoute(async (req, res) => { const dispute = await Dispute.findByIdAndUpdate(req.params.id, { status: req.body.status === 'REJECTED' ? 'REJECTED' : 'RESOLVED', resolution: req.body.resolution, adminResponse: req.body.adminResponse, resolvedAt: new Date() }, { new: true }); if (!dispute) return res.status(404).json({ success: false, message: 'Dispute not found' }); await Promise.all([notify(req.app.get('io'), dispute.buyer, 'Dispute updated', `Your dispute is ${dispute.status.toLowerCase()}.`, 'DISPUTE'), notify(req.app.get('io'), dispute.seller, 'Dispute updated', `A dispute is ${dispute.status.toLowerCase()}.`, 'DISPUTE')]); res.json({ success: true, data: dispute }); }));

// Simulated carbon certificates: five endpoints. These are not regulated credits.
api.get('/carbon/savings', asyncRoute(async (req, res) => { const filter = req.user.role === 'admin' ? {} : { $or: [{ buyer: req.user.id }, { seller: req.user.id }] }; const rows = await Transaction.aggregate([{ $match: { ...filter, status: 'SETTLED' } }, { $group: { _id: null, energyKwh: { $sum: '$energyKwh' } } }]); const energyKwh = rows[0]?.energyKwh || 0; res.json({ success: true, data: { energyKwh, co2AvoidedKg: Number((energyKwh * 0.82).toFixed(2)), label: 'Project estimate; not a verified offset' } }); }));
api.post('/carbon/certificates', asyncRoute(async (req, res) => { const settled = await Transaction.aggregate([{ $match: { status: 'SETTLED', $or: [{ buyer: new (await import('mongoose')).default.Types.ObjectId(req.user.id) }, { seller: new (await import('mongoose')).default.Types.ObjectId(req.user.id) }] } }, { $group: { _id: null, energyKwh: { $sum: '$energyKwh' } } }]); const energyKwh = Number((settled[0]?.energyKwh || 0).toFixed(2)); if (!energyKwh) return res.status(400).json({ success: false, message: 'No settled energy is available for a certificate' }); const cert = await CarbonCertificate.create({ certificateId: `SUN-${Date.now()}`, verificationCode: `${Math.random().toString(36).slice(2, 10).toUpperCase()}`, user: req.user.id, energyKwh, co2AvoidedKg: Number((energyKwh * 0.82).toFixed(2)), source: 'Peer-to-peer solar', verificationStatus: 'SIMULATED' }); await notify(req.app.get('io'), req.user.id, 'Certificate generated', 'Your project carbon certificate is ready.', 'CARBON'); res.status(201).json({ success: true, data: cert }); }));
api.get('/carbon/certificates', asyncRoute(async (req, res) => { const filter = req.user.role === 'admin' && req.query.userId ? { user: req.query.userId } : { user: req.user.id }; res.json({ success: true, data: await CarbonCertificate.find(filter).sort({ createdAt: -1 }) }); }));
api.get('/carbon/certificates/:id', asyncRoute(async (req, res) => { const cert = await CarbonCertificate.findById(req.params.id).populate('user', 'name email'); if (!cert) return res.status(404).json({ success: false, message: 'Certificate not found' }); if (req.user.role !== 'admin' && String(cert.user._id) !== req.user.id) return res.status(403).json({ success: false, message: 'Not allowed to view this certificate' }); res.json({ success: true, data: cert }); }));
api.get('/carbon/verify/:code', asyncRoute(async (req, res) => { const cert = await CarbonCertificate.findOne({ verificationCode: req.params.code }).populate('user', 'name'); if (!cert) return res.status(404).json({ success: false, message: 'Certificate code not found' }); res.json({ success: true, data: { certificateId: cert.certificateId, owner: cert.user.name, energyKwh: cert.energyKwh, co2AvoidedKg: cert.co2AvoidedKg, verificationStatus: cert.verificationStatus, note: 'Simulated project certificate; not a legally recognized carbon credit.' } }); }));

export default api;

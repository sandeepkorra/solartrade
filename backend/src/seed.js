import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User, SolarPlant, SmartMeter, MeterReading, EnergyListing, Transaction, Settlement, Notification, GridZone, GridReading, PricingRule } from './models.js';

await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/solar_trade');
const password = await bcrypt.hash('SolarDemo2026!', 12);
const profiles = [
  { name: 'Maya Chen', email: 'maya@sunshare.local', role: 'prosumer', zone: 'North Loop' },
  { name: 'Amir Patel', email: 'amir@sunshare.local', role: 'prosumer', zone: 'North Loop' },
  { name: 'Elena Ruiz', email: 'elena@sunshare.local', role: 'prosumer', zone: 'River District' },
  { name: 'Noah Williams', email: 'noah@sunshare.local', role: 'consumer', zone: 'North Loop' },
  { name: 'Grace Kim', email: 'grace@sunshare.local', role: 'consumer', zone: 'River District' },
  { name: 'Grid Operator', email: 'admin@sunshare.local', role: 'admin', zone: 'All zones' }
];
const users = {};
for (const profile of profiles) {
  users[profile.role + profile.name] = await User.findOneAndUpdate({ email: profile.email }, { $setOnInsert: { ...profile, password, status: 'ACTIVE' } }, { upsert: true, new: true });
}
const prosumers = [users['prosumerMaya Chen'], users['prosumerAmir Patel'], users['prosumerElena Ruiz']];
for (const [index, user] of prosumers.entries()) {
  const plant = await SolarPlant.findOneAndUpdate({ user: user._id }, { $setOnInsert: { name: `${user.name}'s rooftop`, capacityKw: 5 + index * 2, source: 'Rooftop solar', location: user.zone } }, { upsert: true, new: true });
  const serial = `SM-${String(user._id).slice(-8)}`;
  const meter = await SmartMeter.findOneAndUpdate({ user: user._id }, { $setOnInsert: { serial, zone: user.zone, plant: plant._id } }, { upsert: true, new: true });
  if (!await MeterReading.exists({ meter: meter._id })) {
    for (let offset = 11; offset >= 0; offset -= 1) {
      const generation = Number((5 + Math.sin(offset / 2) * 2 + Math.random()).toFixed(2));
      const consumption = Number((3 + Math.random() * 1.5).toFixed(2));
      const surplus = Math.max(0, Number((generation - consumption).toFixed(2)));
      await MeterReading.create({ meter: meter._id, user: user._id, generation, consumption, surplus, gridImport: Math.max(0, Number((consumption - generation).toFixed(2))), gridExport: surplus, voltage: 230, current: Number((generation * 1000 / 230).toFixed(2)), power: Math.round(generation * 1000), timestamp: new Date(Date.now() - offset * 3600000) });
    }
  }
}
for (const user of [users['consumerNoah Williams'], users['consumerGrace Kim']]) {
  const meter = await SmartMeter.findOneAndUpdate({ user: user._id }, { $setOnInsert: { serial: `SM-${String(user._id).slice(-8)}`, zone: user.zone } }, { upsert: true, new: true });
  if (!await MeterReading.exists({ meter: meter._id })) {
    for (let offset = 11; offset >= 0; offset -= 1) {
      const consumption = Number((2 + Math.random() * 3).toFixed(2));
      await MeterReading.create({ meter: meter._id, user: user._id, generation: 0, consumption, surplus: 0, gridImport: consumption, gridExport: 0, voltage: 230, current: Number((consumption * 1000 / 230).toFixed(2)), power: Math.round(consumption * 1000), timestamp: new Date(Date.now() - offset * 3600000) });
    }
  }
}
if (!await EnergyListing.exists({ status: 'AVAILABLE' })) {
  await EnergyListing.insertMany([
    { seller: users['prosumerMaya Chen']._id, availableKwh: 18.5, pricePerKwh: 0.16, zone: 'North Loop', expiresAt: new Date(Date.now() + 86400000), energyType: 'Rooftop solar' },
    { seller: users['prosumerAmir Patel']._id, availableKwh: 12, pricePerKwh: 0.145, zone: 'North Loop', expiresAt: new Date(Date.now() + 86400000), energyType: 'Rooftop solar' },
    { seller: users['prosumerElena Ruiz']._id, availableKwh: 24, pricePerKwh: 0.17, zone: 'River District', expiresAt: new Date(Date.now() + 86400000), energyType: 'Community solar' }
  ]);
}
await GridZone.findOneAndUpdate({ name: 'North Loop' }, { $setOnInsert: { capacityKw: 900, status: 'ACTIVE' } }, { upsert: true });
await GridZone.findOneAndUpdate({ name: 'River District' }, { $setOnInsert: { capacityKw: 650, status: 'ACTIVE' } }, { upsert: true });
if (!await GridReading.exists()) {
  for (let offset = 23; offset >= 0; offset -= 1) {
    const generation = Number((45 + Math.random() * 25).toFixed(1));
    const consumption = Number((52 + Math.random() * 28).toFixed(1));
    await GridReading.create({ zone: 'All zones', generation, consumption, gridImport: Math.max(0, consumption - generation), gridExport: Math.max(0, generation - consumption), load: consumption, timestamp: new Date(Date.now() - offset * 3600000) });
  }
}
if (!await Transaction.exists()) {
  const settledTransaction = await Transaction.create({ buyer: users['consumerNoah Williams']._id, seller: users['prosumerMaya Chen']._id, energyKwh: 8, pricePerKwh: 0.16, totalAmount: 1.28, platformFee: 0.04, settlementAmount: 1.24, status: 'SETTLED' });
  await Settlement.create({ transaction: settledTransaction._id, buyer: settledTransaction.buyer, seller: settledTransaction.seller, energyKwh: 8, totalAmount: 1.28, platformFee: 0.04, settlementAmount: 1.24, status: 'SETTLED' });
  await Transaction.create({ buyer: users['consumerGrace Kim']._id, seller: users['prosumerElena Ruiz']._id, energyKwh: 5.5, pricePerKwh: 0.17, totalAmount: 0.94, platformFee: 0.03, settlementAmount: 0.91, status: 'ENERGY_DELIVERED' });
}
for (const user of [users['prosumerMaya Chen'], users['consumerNoah Williams'], users['adminGrid Operator']]) {
  if (!await Notification.exists({ user: user._id })) await Notification.create({ user: user._id, title: 'Welcome to Sunshare', message: 'Your neighborhood energy dashboard is ready.', type: 'INFO' });
}
if (!await PricingRule.exists()) await PricingRule.create({ basePrice: 0.16, peakMultiplier: 1.22, active: true });
console.log('Seed complete. Demo password for all accounts: SolarDemo2026!');
console.log('Prosumer: maya@sunshare.local | Consumer: noah@sunshare.local | Admin: admin@sunshare.local');
await mongoose.disconnect();

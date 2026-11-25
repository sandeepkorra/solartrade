import { User, SmartMeter, MeterReading, GridReading } from '../models.js';

export async function simulateReading(io) {
  const meterUsers = await User.find({ role: { $in: ['prosumer', 'consumer'] }, status: 'ACTIVE' });
  if (!meterUsers.length) return null;
  let totalGeneration = 0;
  let totalConsumption = 0;
  for (const user of meterUsers) {
    const generation = user.role === 'prosumer' ? Number((Math.random() * 10).toFixed(2)) : 0;
    const consumption = Number((1 + Math.random() * 5).toFixed(2));
    const surplus = Math.max(0, Number((generation - consumption).toFixed(2)));
    const gridImport = Math.max(0, Number((consumption - generation).toFixed(2)));
    let meter = await SmartMeter.findOne({ user: user._id });
    if (!meter) meter = await SmartMeter.create({ user: user._id, serial: `SM-${String(user._id).slice(-8)}`, zone: user.zone });
    const reading = await MeterReading.create({ meter: meter._id, user: user._id, generation, consumption, surplus, gridImport, gridExport: surplus, voltage: 228 + Math.random() * 8, current: Number((generation * 1000 / 230).toFixed(2)), power: Number((generation * 1000).toFixed(0)) });
    totalGeneration += generation;
    totalConsumption += consumption;
    io?.to(`user:${user._id}`).emit('meter:reading', reading);
  }
  const gridReading = await GridReading.create({ zone: 'All zones', generation: Number(totalGeneration.toFixed(2)), consumption: Number(totalConsumption.toFixed(2)), gridImport: Number(Math.max(0, totalConsumption - totalGeneration).toFixed(2)), gridExport: Number(Math.max(0, totalGeneration - totalConsumption).toFixed(2)), load: Number(totalConsumption.toFixed(2)) });
  io?.emit('grid:update', gridReading);
  return gridReading;
}

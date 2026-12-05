import mongoose from 'mongoose';

import { config } from './config';

export async function connectDb(): Promise<void> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(config.MONGO_URL);
  console.log(`[db] connected to ${config.MONGO_URL}`);
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
  console.log('[db] disconnected');
}

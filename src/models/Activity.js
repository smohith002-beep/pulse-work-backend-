import mongoose from 'mongoose';

const activitySchema = new mongoose.Schema({
  action: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  task: { type: mongoose.Schema.Types.ObjectId, ref: 'Task' },
  endpoint: String,
  details: mongoose.Schema.Types.Mixed
}, { timestamps: true });

export default mongoose.model('Activity', activitySchema);

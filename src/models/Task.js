import mongoose from 'mongoose';

const attachmentSchema = new mongoose.Schema({
  name: { type: String, required: true },
  url: { type: String, required: true },
  mimeType: String,
  size: Number,
  publicId: String,
  resourceType: String,
  deliveryType: String,
  format: String
}, { _id: true, timestamps: true });

const taskSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  status: { type: String, enum: ['Pending', 'In Progress', 'Completed'], default: 'Pending' },
  priority: { type: String, enum: ['Low', 'Medium', 'High'], default: 'Medium' },
  dueDate: { type: Date, required: true },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  attachments: [attachmentSchema],
  aiSummary: { type: String, default: '' },
  documentAnswers: [{
    question: String,
    answer: String,
    sources: [String],
    createdAt: { type: Date, default: Date.now }
  }]
}, { timestamps: true });

taskSchema.index({ title: 'text', description: 'text' });
export default mongoose.model('Task', taskSchema);

import mongoose from "mongoose";

// Running number for customer and order IDs. $inc is atomic, so two tills can't get the same number.
const CounterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } });
const Counter = mongoose.models.Counter || mongoose.model("Counter", CounterSchema);

export async function nextNumber(name, start = 1) {
  const doc = await Counter.findOneAndUpdate(
    { _id: name },
    [{ $set: { seq: { $add: [{ $ifNull: ["$seq", start - 1] }, 1] } } }],
    { new: true, upsert: true }
  );
  return doc.seq;
}

export default Counter;

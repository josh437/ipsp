import express from "express";
import fetch from "node-fetch";
import cors from "cors";

const app = express();
app.use(cors());
app.use(express.json());

const SEMAPHORE_API_KEY = "YOUR_SEMAPHORE_API_KEY"; // replace with your real key

app.post("/notify", async (req, res) => {
  const { name, status, contact, location } = req.body;
  const message = `🔎 Lost & Found Alert:
Item: ${name}
Status: ${status}
Location: ${location}
Contact: ${contact}`;

  const params = new URLSearchParams({
    apikey: SEMAPHORE_API_KEY,
    number: contact,  09630656901
    message,
    sendername: "LostFound"
  });

  try {
    const r = await fetch("https://semaphore.co/api/v4/messages", {
      method: "POST",
      body: params
    });
    const result = await r.json();
    console.log(result);
    res.json({ ok: true, result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.listen(3000, () => console.log("🚀 SMS Server running on http://localhost:3000"));

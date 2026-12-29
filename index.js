
const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

const PAGE_ID = process.env.PAGE_ID;
const PAGE_ACCESS_TOKEN = process.env.PAGE_ACCESS_TOKEN;
const APP_SECRET = process.env.APP_SECRET;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

// तुम्हारे बारे में जानकारी Render के BOT_PROFILE में रखी जाएगी।
const BOT_PROFILE = process.env.BOT_PROFILE || 
  "I am an AI assistant replying on behalf of the Instagram account owner. Do not invent personal facts.";

const processedMessages = new Set();

app.get("/", (req, res) => {
  res.send("Instagram AI Bot is Running!");
});

// Meta webhook verification
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }

  res.sendStatus(403);
});

// Generate natural AI reply
async function getAIReply(message) {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: "gpt-6.3-astra",
      instructions: `
You are an AI assistant replying on behalf of the Instagram account owner.

Owner information:
${BOT_PROFILE}

Rules:
- Reply naturally and conversationally, like a friendly chat.
- Detect the language used by the sender.
- Reply in the same language: Hindi, Hinglish, or English.
- Keep replies friendly, clear and reasonably short.
- Understand the conversation before replying.
- Never invent facts about the owner.
- Never reveal private information that is not in the owner information.
- Do not pretend to be a human. If asked, explain that you are an AI assistant.
- Do not send spam or unsolicited messages.
`,
      input: message,
      max_output_tokens: 250
    })
  });

  const data = await response.json();

  if (!response.ok) {
    console.error("AI error:", data);
    throw new Error("AI response failed");
  }

  return data.output_text?.trim() || "Sorry, abhi reply nahi kar pa raha.";
}

// Send reply to Instagram
async function sendInstagramReply(recipientId, message) {
  const url =
    `https://graph.facebook.com/v27.0/${PAGE_ID}/messages` +
    `?access_token=${PAGE_ACCESS_TOKEN}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      recipient: { id: recipientId },
      messaging_type: "RESPONSE",
      message: { text: message.slice(0, 900) }
    })
  });

  const data = await response.json();

  if (!response.ok) {
    console.error("Instagram send error:", data);
    throw new Error("Instagram message failed");
  }

  console.log("Reply sent successfully");
}

// Process incoming Instagram messages
async function processWebhook(event) {
  if (event.object !== "instagram") return;

  for (const entry of event.entry || []) {
    for (const item of entry.messaging || []) {
      const senderId = item.sender?.id;
      const message = item.message;

      if (!senderId || !message?.text || message.is_echo) continue;

      const messageId = message.mid;

      if (messageId && processedMessages.has(messageId)) continue;

      if (messageId) {
        processedMessages.add(messageId);
        if (processedMessages.size > 2000) {
          processedMessages.clear();
        }
      }

      try {
        const aiReply = await getAIReply(message.text);
        await sendInstagramReply(senderId, aiReply);
      } catch (error) {
        console.error("Message processing failed:", error.message);
      }
    }
  }
}

// Receive Instagram webhook
app.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  (req, res) => {
    const signature = req.get("X-Hub-Signature-256");

    if (!APP_SECRET || !signature || !Buffer.isBuffer(req.body)) {
      return res.sendStatus(403);
    }

    const expected =
      "sha256=" +
      crypto
        .createHmac("sha256", APP_SECRET)
        .update(req.body)
        .digest("hex");

    const received = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);

    if (
      received.length !== expectedBuffer.length ||
      !crypto.timingSafeEqual(received, expectedBuffer)
    ) {
      return res.sendStatus(403);
    }

    let event;

    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch {
      return res.sendStatus(400);
    }

    res.sendStatus(200);
    void processWebhook(event);
  }
);

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

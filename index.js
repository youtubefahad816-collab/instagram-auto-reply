
const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

const PAGE_ID = process.env.PAGE_ID;
const PAGE_ACCESS_TOKEN = process.env.PAGE_ACCESS_TOKEN;
const APP_SECRET = process.env.APP_SECRET;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const BOT_PROFILE = process.env.BOT_PROFILE || "I am an AI assistant replying on behalf of the Instagram account owner.";

const processedMessages = new Set();

app.get("/", (req, res) => {
  res.send("Instagram AI Bot is Running!");
});

app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
});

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
- Reply naturally and conversationally.
- Reply in the same language as the sender.
- Understand the message before replying.
- Keep replies friendly and reasonably short.
- Never invent facts about the owner.
- Never reveal private information.
- Be transparent that you are an AI assistant if asked.
- Never send unsolicited messages.
`,
      input: message,
      max_output_tokens: 250
    })
  });

  const data = await response.json();

  if (!response.ok) {
    console.error("AI API error:", data);
    throw new Error("AI response failed");
  }

  return data.output_text?.trim() || "Sorry, abhi reply nahi kar pa raha.";
}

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

  console.log("Instagram reply sent successfully");
}

async function handleMessage(senderId, message) {
  if (!senderId || !message?.text || message.is_echo) return;

  const messageId = message.mid;

  if (messageId && processedMessages.has(messageId)) return;

  if (messageId) {
    processedMessages.add(messageId);
    if (processedMessages.size > 2000) {
      processedMessages.clear();
    }
  }

  try {
    console.log("Incoming message event received");

    const reply = await getAIReply(message.text);
    await sendInstagramReply(senderId, reply);
  } catch (error) {
    console.error("Message processing failed:", error.message);
  }
}

async function processWebhook(event) {
  if (event.object !== "instagram") {
    console.log("Webhook object:", event.object);
    return;
  }

  for (const entry of event.entry || []) {
    // Instagram messaging format
    for (const item of entry.messaging || []) {
      await handleMessage(item.sender?.id, item.message);
    }

    // Changes format
    for (const change of entry.changes || []) {
      if (change.field === "messages") {
        const value = change.value;
        await handleMessage(value?.sender?.id, value?.message);
      }
    }
  }
}

app.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  (req, res) => {
    console.log("Webhook POST received");

    const signature = req.get("X-Hub-Signature-256");

    if (!APP_SECRET || !signature || !Buffer.isBuffer(req.body)) {
      console.log("Webhook signature missing or invalid");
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
      console.log("Webhook signature verification failed");
      return res.sendStatus(403);
    }

    let event;

    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch {
      console.log("Invalid webhook JSON");
      return res.sendStatus(400);
    }

    console.log("Webhook signature verified");
    console.log("Webhook object:", event.object);

    res.sendStatus(200);
    void processWebhook(event);
  }
);

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

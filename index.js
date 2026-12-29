
const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

const PAGE_ID = process.env.PAGE_ID;
const PAGE_ACCESS_TOKEN = process.env.PAGE_ACCESS_TOKEN;
const APP_SECRET = process.env.APP_SECRET;
const VERIFY_TOKEN = process.env.VERIFY_TOKEN;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

const BOT_PROFILE =
  process.env.BOT_PROFILE ||
  "I am an AI assistant replying on behalf of the Instagram account owner. Never invent personal facts.";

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
    console.log("Webhook verified");
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
});

// Generate AI reply
async function getAIReply(message) {
  const response = await fetch(
    "https://api.openai.com/v1/responses",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        instructions: `
You are an AI assistant replying on behalf of an Instagram account owner.

Owner information:
${BOT_PROFILE}

Rules:
- Reply naturally like a friendly chat.
- Reply in the same language as the sender.
- Understand Hindi, Hinglish and English.
- Keep replies clear and reasonably short.
- Answer general questions helpfully.
- Use owner information when asked about the owner.
- Never invent facts.
- Never reveal private information.
- Be transparent that you are an AI assistant if asked.
- Never send unsolicited messages.
`,
        input: message,
        max_output_tokens: 250
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    console.error("OpenAI API error:", data);
    throw new Error("AI response failed");
  }

  const answer = data.output_text?.trim();

  if (!answer) {
    throw new Error("AI returned an empty response");
  }

  return answer;
}

// Send Instagram reply
async function sendInstagramReply(recipientId, message) {
  const response = await fetch(
    `https://graph.facebook.com/v27.0/${PAGE_ID}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${PAGE_ACCESS_TOKEN}`
      },
      body: JSON.stringify({
        recipient: { id: recipientId },
        messaging_type: "RESPONSE",
        message: { text: message }
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    console.error("Instagram API error:", data);
    throw new Error("Instagram message failed");
  }

  console.log("Instagram reply sent successfully");
}

// Handle one incoming message
async function handleMessage(item) {
  const senderId = item.sender?.id;
  const message = item.message;

  if (!senderId || !message?.text || message.is_echo) {
    return;
  }

  const messageId = message.mid;

  if (messageId && processedMessages.has(messageId)) {
    return;
  }

  if (messageId) {
    processedMessages.add(messageId);
  }

  console.log("Incoming message event received");

  try {
    const reply = await getAIReply(message.text);
    await sendInstagramReply(senderId, reply);
  } catch (error) {
    console.error("Message processing failed:", error.message);
  }
}

// Process webhook event
async function processWebhook(event) {
  console.log("Processing webhook:", event.object);

  if (event.object !== "instagram") {
    return;
  }

  for (const entry of event.entry || []) {
    const messages = entry.messaging || [];

    console.log("Messaging events found:", messages.length);

    for (const item of messages) {
      await handleMessage(item);
    }
  }
}

// Receive webhook
app.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  (req, res) => {
    console.log("Webhook POST received");

    const signature = req.get("X-Hub-Signature-256");

    if (!APP_SECRET || !signature || !Buffer.isBuffer(req.body)) {
      console.log("Webhook signature missing");
      return res.sendStatus(403);
    }

    const expected =
      "sha256=" +
      crypto
        .createHmac("sha256", APP_SECRET)
        .update(req.body)
        .digest("hex");

    const receivedBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);

    if (
      receivedBuffer.length !== expectedBuffer.length ||
      !crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
    ) {
      console.log("Webhook signature verification failed");
      return res.sendStatus(403);
    }

    let event;

    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch (error) {
      console.error("Invalid webhook JSON");
      return res.sendStatus(400);
    }

    console.log("Webhook signature verified");
    console.log("Webhook object:", event.object);

    res.sendStatus(200);

    void processWebhook(event).catch(error => {
      console.error("Webhook processing error:", error);
    });
  }
);

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

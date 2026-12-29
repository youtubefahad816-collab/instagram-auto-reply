const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

app.get("/", (req, res) => {
  res.send("Instagram Bot Server is Running!");
});

app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === process.env.VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }

  res.sendStatus(403);
});

app.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  (req, res) => {
    const signature = req.get("X-Hub-Signature-256");
    const secret = process.env.APP_SECRET;

    if (!secret || !signature || !Buffer.isBuffer(req.body)) {
      return res.sendStatus(403);
    }

    const expected =
      "sha256=" +
      crypto
        .createHmac("sha256", secret)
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

    const event = JSON.parse(req.body.toString("utf8"));
    console.log("Instagram webhook received:", event);

    res.sendStatus(200);
  }
);

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

require("dotenv").config();

const nodemailer = require("nodemailer");
const emailService = require("../services/email.service");
const config = require("../config/config");

async function sendTestEmail(recipientEmail) {
  const fromAddress = config.email.from;
  if (!fromAddress) {
    console.error(
      "No From address is configured. Set the sender email on the admin Settings > Email tab first.",
    );
    return false;
  }

  const mailOptions = {
    from: fromAddress,
    to: recipientEmail,
    subject: "Nodemailer Test Email from Secure Paypal App",
    text: "Hello World! Your Nodemailer configuration is working correctly.",
    html: "<h1>Hello World!</h1><p>Your Nodemailer configuration is working correctly.</p>",
  };

  try {
    const transporter = emailService.getTransporter();
    console.log(`Attempting to send a test email to ${recipientEmail}...`);
    const info = await transporter.sendMail(mailOptions);
    console.log("Email sent successfully!");
    console.log("Message ID:", info.messageId);
    const previewUrl = nodemailer.getTestMessageUrl(info);
    if (previewUrl) console.log("Ethereal preview URL:", previewUrl);
    return true;
  } catch (error) {
    console.error("Failed to send email.");
    console.error(`  ${error.message}${error.code ? ` (${error.code})` : ""}`);
    return false;
  }
}

const recipient = process.argv[2];

if (!recipient) {
  console.error("Please provide a recipient's email address.");
  console.error("Usage: node scripts/test-email.js recipient@example.com");
  process.exit(1);
}

sendTestEmail(recipient).then((sent) => {
  process.exitCode = sent ? 0 : 1;
});

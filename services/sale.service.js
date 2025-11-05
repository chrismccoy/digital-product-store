const transactionService = require("./transaction.service");
const emailService = require("./email.service");
const { baseUrl } = require("../lib/seo");

function completeSale(req, transaction) {
  transactionService.appendTransaction(transaction);

  const redownloadUrl = `${baseUrl(req)}/redownload`;
  emailService
    .sendPurchaseReceipt(transaction, redownloadUrl)
    .then((sent) => {
      if (sent) transactionService.markEmailSent(transaction.id);
    })
    .catch((err) => console.error("Receipt email error:", err));
}

module.exports = completeSale;

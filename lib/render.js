function escapeHtml(value) {
  return String(value == null ? "" : value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}

function safeHref(href) {
  const value = String(href || "");
  if (/^\/(?!\/)/.test(value) || /^https?:\/\//i.test(value)) return value;
  return "/";
}

function noFileDownloadPage(
  rawName,
  rawMessage,
  rawHref = "/",
  rawText = "Return",
) {
  const name = escapeHtml(rawName);
  const message = escapeHtml(rawMessage);
  const backHref = escapeHtml(safeHref(rawHref));
  const backText = escapeHtml(rawText);
  return (
    `<!doctype html><meta charset="utf-8"><title>${name}</title>` +
    `<div style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;text-align:center;line-height:1.6">` +
    `<h1 style="font-size:1.25rem">${name}</h1><p>${message}</p>` +
    `<p><a href="${backHref}">${backText}</a></p></div>`
  );
}

module.exports = { noFileDownloadPage, escapeHtml };

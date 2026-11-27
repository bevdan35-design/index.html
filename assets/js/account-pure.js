/* Quire account helpers with no network or DOM access, so they can be
   tested in Node. account.js uses them to turn the invoice on screen into
   one saved row. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QuireAccount = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
  var STATUSES = { draft: 'Draft', sent: 'Sent', paid: 'Paid' };
  var MAX_DATA = 900000;

  function text(value) {
    return value == null ? '' : String(value);
  }

  function cleanEmail(value) {
    var s = text(value).trim();
    if (!s || s.length > 254 || !EMAIL.test(s)) return '';
    return s.toLowerCase();
  }

  /* First email address inside free text such as "jo@acme.com, 555-0100". */
  function findEmail(value) {
    var match = text(value).match(/[^@\s<>(),;:"'[\]]+@[^@\s<>(),;:"'[\]]+\.[A-Za-z]{2,}/);
    return match ? cleanEmail(match[0]) : '';
  }

  /* A payment link must be a plain https address, e.g. a Stripe Payment Link. */
  function cleanPayLink(value) {
    var s = text(value).trim();
    if (!s) return { ok: true, value: '' };
    if (s.length > 500) return { ok: false };
    try {
      var url = new URL(s);
      if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return { ok: false };
      return { ok: true, value: url.href };
    } catch (err) {
      return { ok: false };
    }
  }

  function isISODate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(text(value));
  }

  /* current: { invoice, totalMinor, totalText } from QuireApp.current().
     extra: { clientEmail, payLink, status, reminders }.
     Returns { row } or { error } with a sentence for the person. */
  function rowFromInvoice(current, extra) {
    var invoice = current && current.invoice;
    var opts = extra || {};
    if (!invoice || !invoice.id) return { error: 'There is no invoice on screen to save.' };
    var typedEmail = text(opts.clientEmail).trim();
    var email = cleanEmail(typedEmail);
    if (typedEmail && !email) return { error: 'That client email does not look right.' };
    var link = cleanPayLink(opts.payLink);
    if (!link.ok) return { error: 'The payment link must be a full address that starts with https://' };
    var status = Object.prototype.hasOwnProperty.call(STATUSES, opts.status) ? opts.status : 'draft';
    var reminders = opts.reminders !== false;
    if (status === 'sent' && reminders) {
      if (!email) return { error: 'Add the client email so reminders can go out, or untick reminders.' };
      if (!isISODate(invoice.due)) return { error: 'Add a due date so Quire knows when to send a reminder.' };
    }
    var data = JSON.parse(JSON.stringify(invoice));
    if (JSON.stringify(data).length > MAX_DATA) {
      data.logo = '';
      if (JSON.stringify(data).length > MAX_DATA) return { error: 'This invoice is too large to save online.' };
    }
    var total = Number(current.totalMinor);
    return {
      row: {
        local_id: text(invoice.id).slice(0, 64),
        number: text(invoice.number).slice(0, 64),
        client_name: text(invoice.to && invoice.to.name).slice(0, 200),
        client_email: email || null,
        currency: text(invoice.currency || 'USD').slice(0, 8),
        total_minor: Number.isFinite(total) ? Math.round(total) : 0,
        total_text: text(current.totalText).slice(0, 64),
        due_date: isISODate(invoice.due) ? invoice.due : null,
        status: status,
        pay_link: link.value || null,
        reminders_on: reminders,
        paid_at: status === 'paid' ? new Date().toISOString() : null,
        data: data
      }
    };
  }

  function statusLabel(status) {
    return STATUSES[status] || 'Draft';
  }

  return {
    cleanEmail: cleanEmail,
    findEmail: findEmail,
    cleanPayLink: cleanPayLink,
    rowFromInvoice: rowFromInvoice,
    statusLabel: statusLabel,
    STATUSES: STATUSES
  };
});

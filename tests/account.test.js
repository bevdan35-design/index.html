'use strict';

const assert = require('node:assert/strict');
const A = require('../assets/js/account-pure.js');

assert.equal(A.findEmail('Jo Smith, JO@Acme.com, 555-0100'), 'jo@acme.com');
assert.equal(A.findEmail('555-0100'), '');
assert.equal(A.cleanEmail('not an email'), '');
assert.equal(A.cleanEmail(' a@b.co '), 'a@b.co');

assert.deepEqual(A.cleanPayLink(''), { ok: true, value: '' });
assert.equal(A.cleanPayLink('https://buy.stripe.com/test_123').ok, true);
assert.equal(A.cleanPayLink('http://buy.stripe.com/x').ok, false);
assert.equal(A.cleanPayLink('javascript:alert(1)').ok, false);
assert.equal(A.cleanPayLink('https://user:pw@evil.example').ok, false);

function current(overrides) {
  const invoice = Object.assign({
    id: 'abc123', number: 'INV-001', currency: 'USD', due: '2026-12-01',
    to: { name: 'Acme', address: '', contact: '' }, logo: ''
  }, overrides);
  return { invoice, totalMinor: 12500, totalText: '$125.00' };
}

let out = A.rowFromInvoice(current(), { clientEmail: 'pay@acme.com', payLink: 'https://buy.stripe.com/x', status: 'sent', reminders: true });
assert.equal(out.error, undefined);
assert.equal(out.row.local_id, 'abc123');
assert.equal(out.row.client_email, 'pay@acme.com');
assert.equal(out.row.total_minor, 12500);
assert.equal(out.row.due_date, '2026-12-01');
assert.equal(out.row.status, 'sent');
assert.equal(out.row.paid_at, null);
assert.equal('user_id' in out.row, false);

out = A.rowFromInvoice(current(), { status: 'sent', reminders: true });
assert.match(out.error, /client email/);

out = A.rowFromInvoice(current({ due: '' }), { clientEmail: 'a@b.co', status: 'sent', reminders: true });
assert.match(out.error, /due date/);

out = A.rowFromInvoice(current({ due: '' }), { status: 'sent', reminders: false });
assert.equal(out.error, undefined);
assert.equal(out.row.due_date, null);

out = A.rowFromInvoice(current(), { status: 'paid' });
assert.equal(typeof out.row.paid_at, 'string');

out = A.rowFromInvoice(current(), { status: 'hacked' });
assert.equal(out.row.status, 'draft');

out = A.rowFromInvoice(current(), { clientEmail: 'nope' });
assert.match(out.error, /does not look right/);

out = A.rowFromInvoice(current({ logo: 'data:image/png;base64,' + 'A'.repeat(950000) }), {});
assert.equal(out.row.data.logo, '');

console.log('account.test.js: all assertions passed');

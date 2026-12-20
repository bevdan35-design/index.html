/* Quire studio tools: write from notes, client address book, repeat invoices,
   payment links with a QR code, and terms / reminder drafting.
   It works through the editor's own fields (setting a value and firing the same
   input event a person would), so totals, limits and autosave stay Quire's own.
   Everything is kept in this browser under "quire.studio.v1". */
(function () {
  'use strict';

  var KEY = 'quire.studio.v1';
  var AI = window.StudioAI;
  var el = function (id) { return document.getElementById(id); };

  /* ---------- storage ---------- */

  function blank() { return { clients: [], repeats: [], pay: { paypal: '', cashapp: '', venmo: '', zelle: '', otherLabel: '', otherUrl: '', showQR: true } }; }
  function load() {
    var s = blank();
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (raw && typeof raw === 'object') {
        if (Array.isArray(raw.clients)) s.clients = raw.clients.filter(function (c) { return c && typeof c.name === 'string'; }).slice(0, 500);
        if (Array.isArray(raw.repeats)) s.repeats = raw.repeats.filter(function (r) { return r && typeof r.name === 'string' && Array.isArray(r.items); }).slice(0, 100);
        if (raw.pay && typeof raw.pay === 'object') Object.keys(s.pay).forEach(function (k) { if (typeof raw.pay[k] === typeof s.pay[k]) s.pay[k] = raw.pay[k]; });
      }
    } catch (err) { /* keep blank */ }
    return s;
  }
  var store = load();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(store)); return true; }
    catch (err) { toast('This browser is out of room, so that was not saved.'); return false; }
  }

  /* ---------- helpers ---------- */

  function h(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, '');
      else if (v !== false && v != null) n.setAttribute(k, v);
    });
    (kids || []).forEach(function (c) { if (c != null) n.append(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function toast(msg) {
    var region = el('toasts');
    if (!region) return;
    while (region.children.length >= 3) region.firstElementChild.remove();
    var t = h('div', { class: 'toast', text: msg });
    region.append(t);
    setTimeout(function () { t.remove(); }, 5200);
  }
  function uid() { var a = new Uint8Array(6); crypto.getRandomValues(a); return 'c' + Array.prototype.map.call(a, function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function parseISO(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function today() { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
  function nice(d) { return d ? d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : ''; }
  function daysBetween(a, b) { return Math.round((b - a) / 86400000); }
  function money(n) { return (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, ''); }
  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { toast('Copied.'); }, function () { toast('Could not copy. Press and hold the text to select it.'); });
    toast('Could not copy. Press and hold the text to select it.');
  }

  /* ---------- talking to the editor ---------- */

  function setField(id, value) {
    var f = el(id);
    if (!f) return;
    f.value = value == null ? '' : String(value);
    f.dispatchEvent(new Event(f.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    if (f.tagName === 'SELECT') f.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function readItems() {
    return Array.prototype.map.call(document.querySelectorAll('#line-items .line'), function (row) {
      return {
        description: row.querySelector('[data-field="description"]').value,
        qty: row.querySelector('[data-field="qty"]').value,
        rate: row.querySelector('[data-field="rate"]').value
      };
    });
  }
  /* Replace the line items. Returns how many lines fit the current plan. */
  function writeItems(items) {
    var host = el('line-items');
    var guard = 0;
    while (host.querySelector('.line') && guard < 600) {
      var trash = host.querySelector('.line [data-action="trash"]');
      if (!trash) break;
      trash.click();
      guard += 1;
    }
    var placed = 0;
    for (var i = 0; i < items.length; i += 1) {
      var before = host.querySelectorAll('.line').length;
      el('add-line').click();
      if (host.querySelectorAll('.line').length === before) break;
      placed += 1;
    }
    var rows = host.querySelectorAll('.line');
    for (var j = 0; j < rows.length && j < items.length; j += 1) {
      ['description', 'qty', 'rate'].forEach(function (k) {
        var input = rows[j].querySelector('[data-field="' + k + '"]');
        input.value = items[j][k] == null ? '' : String(items[j][k]);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    if (placed < items.length) toast('Your plan holds ' + placed + ' line' + (placed === 1 ? '' : 's') + ', so ' + (items.length - placed) + ' did not fit.');
    return placed;
  }
  function snapshot() {
    return {
      to: { name: el('to-name').value, address: el('to-address').value, contact: el('to-contact').value },
      items: readItems(),
      currency: el('currency').value,
      taxLabel: el('tax-label').value, taxRate: el('tax-rate').value,
      discountType: el('discount-type').value, discountValue: el('discount-value').value,
      notes: el('notes').value, payment: el('payment').value, footer: el('footer').value
    };
  }

  /* ---------- notes to invoice (built-in rules) ---------- */

  var CURRENCY_SIGNS = { '$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₹': 'INR', '₦': 'NGN' };
  var NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
  function num(s) { return parseFloat(String(s).replace(/,/g, '')); }
  function tidy(s) {
    s = String(s || '').replace(/\s+/g, ' ').replace(/^[\s,.;:–—-]+|[\s,.;:–—-]+$/g, '').replace(/^(?:of|for|and|plus|the)\s+/i, '');
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }

  function parseSegment(seg) {
    var s = seg.trim();
    var m;
    var money = '[$€£¥₹₦]?\\s?' + NUM;
    /* $150/hr for 12 hours of brand design */
    m = new RegExp(money + '\\s*(?:/|per|an?)\\s*(hr|hour|day|week|month|year|session|item|page|unit|each)s?\\b\\s*(?:for|x|×)?\\s*' + NUM + '\\s*(?:hrs?|hours?|days?|weeks?|months?|years?|sessions?|items?|pages?|units?)?\\s*(?:of|for)?\\s*(.*)$', 'i').exec(s);
    if (m) return { description: tidy(m[4]) || tidy(m[2] + ' work'), qty: num(m[3]), rate: num(m[1]) };
    /* 12 hours of brand design at $150/hr */
    m = new RegExp(NUM + '\\s*(hrs?|hours?|days?|weeks?|months?|years?|sessions?|items?|pages?|units?|x|×)\\s*(?:of\\s+)?(.*?)\\s*(?:at|@|for)\\s*' + money + '\\s*(?:/\\s*\\w+|per\\s+\\w+|each|an?\\s+\\w+)?\\s*$', 'i').exec(s);
    if (m) return { description: tidy(m[3]) || tidy(m[2]), qty: num(m[1]), rate: num(m[4]) };
    /* 3 logos @ $50 each */
    m = new RegExp('^' + NUM + '\\s+(.*?)\\s*(?:at|@)\\s*' + money + '\\s*(?:each|apiece|/\\s*\\w+)?\\s*$', 'i').exec(s);
    if (m) return { description: tidy(m[2]), qty: num(m[1]), rate: num(m[3]) };
    /* $200 asset licensing / $200 for asset licensing */
    m = new RegExp('^' + money + '\\s*(?:for\\s+)?(.+)$', 'i').exec(s);
    if (m && /[a-z]/i.test(m[2])) return { description: tidy(m[2]), qty: 1, rate: num(m[1]) };
    /* asset licensing $200 / asset licensing: $200 */
    m = new RegExp('^(.+?)[\\s:–—-]+' + money + '\\s*(?:flat|total)?\\s*$', 'i').exec(s);
    if (m && /[a-z]/i.test(m[1])) return { description: tidy(m[1]), qty: 1, rate: num(m[2]) };
    return null;
  }

  function parseNotes(text) {
    var out = { client: '', contact: '', items: [], dueDays: null, dueDate: '', taxRate: '', discount: null, currency: '', po: '' };
    var t = ' ' + String(text || '').replace(/\s+/g, ' ').trim() + ' ';
    var m;
    Object.keys(CURRENCY_SIGNS).forEach(function (sign) { if (!out.currency && t.indexOf(sign) !== -1) out.currency = CURRENCY_SIGNS[sign]; });
    m = /\b(USD|EUR|GBP|CAD|AUD|JPY|INR|MXN|NGN|ZAR)\b/i.exec(t);
    if (m) out.currency = m[1].toUpperCase();
    m = /[\w.+-]+@[\w-]+\.[\w.-]+/.exec(t);
    if (m) { out.contact = m[0]; t = t.replace(m[0], ' '); }
    m = /\bP\.?O\.?\s*(?:#|number|no\.?)?\s*([A-Z0-9-]{2,20})\b/i.exec(t);
    if (m) { out.po = m[1]; t = t.replace(m[0], ' '); }
    m = /\bnet\s*(\d{1,3})\b/i.exec(t) || /\bdue\s+(?:in|within)\s+(\d{1,3})\s*days?\b/i.exec(t);
    if (m) { out.dueDays = parseInt(m[1], 10); t = t.replace(m[0], ' '); }
    m = /\bdue\s+(?:on|by)?\s*(\d{4}-\d{2}-\d{2})\b/i.exec(t);
    if (m) { out.dueDate = m[1]; t = t.replace(m[0], ' '); }
    if (/\bdue\s+(?:on|upon)\s+receipt\b/i.test(t)) { out.dueDays = 0; t = t.replace(/\bdue\s+(?:on|upon)\s+receipt\b/i, ' '); }
    m = new RegExp(NUM + '\\s*%\\s*(?:sales\\s+)?tax\\b', 'i').exec(t) || new RegExp('\\btax(?:\\s+(?:of|at))?\\s*' + NUM + '\\s*%', 'i').exec(t);
    if (m) { out.taxRate = String(num(m[1])); t = t.replace(m[0], ' '); }
    m = new RegExp(NUM + '\\s*%\\s*(?:off|discount)\\b', 'i').exec(t);
    if (m) { out.discount = { type: 'percent', value: String(num(m[1])) }; t = t.replace(m[0], ' '); }
    else {
      m = new RegExp('[$€£]\\s?' + NUM + '\\s*(?:off|discount)\\b', 'i').exec(t);
      if (m) { out.discount = { type: 'amount', value: String(num(m[1])) }; t = t.replace(m[0], ' '); }
    }
    m = /^\s*(?:please\s+)?(?:bill|invoice|charge)\s+(.+?)(?=\s+(?:[$€£¥₹₦]|\d|for\b))/i.exec(t);
    if (m) { out.client = tidy(m[1].replace(/\b(?:for|to)$/i, '')); t = t.slice(m.index + m[0].length); }
    else {
      m = /\b(?:for|to)\s+client\s+([A-Z][\w&.' -]{1,60})/.exec(t);
      if (m) { out.client = tidy(m[1]); t = t.replace(m[0], ' '); }
    }
    var parts = t.split(/\s*(?:\bplus\b|;|\+|\band also\b|\n|,\s*(?=(?:and\s+)?[$€£¥₹₦\d]))\s*|\s+and\s+(?=[$€£¥₹₦]|\d+\s*(?:hrs?|hours?|x|×))/i);
    parts.forEach(function (p) {
      var item = parseSegment(p.replace(/^\s*and\s+/i, ''));
      if (item && isFinite(item.qty) && isFinite(item.rate)) out.items.push({ description: item.description || 'Services', qty: money(item.qty), rate: money(item.rate) });
    });
    return out;
  }

  function validAIInvoice(j) {
    if (!j || typeof j !== 'object' || !Array.isArray(j.items)) return null;
    var items = j.items.filter(function (i) { return i && typeof i.description === 'string' && isFinite(parseFloat(i.qty)) && isFinite(parseFloat(i.rate)); })
      .slice(0, 500).map(function (i) { return { description: i.description.slice(0, 200), qty: money(parseFloat(i.qty)), rate: money(parseFloat(i.rate)) }; });
    if (!items.length) return null;
    return {
      client: typeof j.client === 'string' ? j.client.slice(0, 120) : '',
      contact: typeof j.contact === 'string' ? j.contact.slice(0, 160) : '',
      items: items,
      dueDays: Number.isInteger(j.dueDays) && j.dueDays >= 0 && j.dueDays < 400 ? j.dueDays : null,
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(j.dueDate || '') ? j.dueDate : '',
      taxRate: isFinite(parseFloat(j.taxRate)) ? String(parseFloat(j.taxRate)) : '',
      discount: j.discount && (j.discount.type === 'percent' || j.discount.type === 'amount') && isFinite(parseFloat(j.discount.value)) ? { type: j.discount.type, value: String(parseFloat(j.discount.value)) } : null,
      currency: /^[A-Z]{3}$/.test(j.currency || '') ? j.currency : '',
      po: typeof j.po === 'string' ? j.po.slice(0, 40) : ''
    };
  }

  function applyParsed(p) {
    if (p.client) setField('to-name', p.client);
    if (p.contact) setField('to-contact', p.contact);
    if (p.currency && el('currency').querySelector('option[value="' + p.currency + '"]')) setField('currency', p.currency);
    if (p.po) setField('po', p.po);
    var issued = parseISO(el('issued').value) || today();
    if (!el('issued').value) setField('issued', iso(issued));
    if (p.dueDate) setField('due', p.dueDate);
    else if (p.dueDays != null) setField('due', iso(addDays(issued, p.dueDays)));
    if (p.taxRate) setField('tax-rate', p.taxRate);
    if (p.discount) { setField('discount-type', p.discount.type); setField('discount-value', p.discount.value); }
    if (p.items.length) writeItems(p.items);
    if (p.dueDays != null && !el('payment').value.trim()) setField('payment', p.dueDays === 0 ? 'Payment is due on receipt.' : 'Payment is due within ' + p.dueDays + ' days (net ' + p.dueDays + ').');
  }

  function fromNotes(text, out, btn) {
    var rules = parseNotes(text);
    var system = 'You turn rough billing notes into invoice data. Reply with JSON only, no prose: {"client":string,"contact":string,"items":[{"description":string,"qty":number,"rate":number}],"dueDays":integer|null,"dueDate":"YYYY-MM-DD"|"","taxRate":number|null,"discount":{"type":"percent"|"amount","value":number}|null,"currency":"USD"|"EUR"|...|"","po":string}. rate is the price per unit; qty times rate is the line amount. "net 15" means dueDays 15. Never invent amounts that are not in the notes. Write each description as a short professional line item.';
    btn.disabled = true;
    out.textContent = 'Reading your notes…';
    return AI.ask({ system: system, prompt: text, maxTokens: 900 }).then(function (res) {
      var ai = res ? validAIInvoice(AI.extractJSON(res.text)) : null;
      var use = ai || rules;
      if (!use.items.length && !use.client) {
        out.textContent = 'I could not find amounts in that. Try something like: "Bill Acme Corp $150/hr for 12 hours of brand design plus $200 asset licensing, net 15".';
        return;
      }
      applyParsed(use);
      var lines = use.items.map(function (i) { return '• ' + i.description + ' — ' + i.qty + ' × ' + i.rate; });
      out.textContent = 'Filled in' + (use.client ? ' for ' + use.client : '') + ':\n' + lines.join('\n') + (use.dueDays != null ? '\nDue in ' + use.dueDays + ' days.' : '') + (!use.taxRate && !use.discount ? '\nTax and discount on the invoice were left as they were.' : '') + '\n(' + (ai ? 'Read by ' + res.via : 'Built-in rules') + '. Check the lines before you send it.)';
    }).catch(function (err) {
      if (rules.items.length || rules.client) {
        applyParsed(rules);
        out.textContent = 'The AI helper had a problem (' + err.message + '), so the built-in rules filled it in. Check the lines.';
      } else out.textContent = 'AI helper problem: ' + err.message;
    }).then(function () { btn.disabled = false; });
  }

  /* ---------- terms, descriptions, reminders ---------- */

  function invoiceFacts() {
    var issued = parseISO(el('issued').value), due = parseISO(el('due').value);
    return {
      number: el('number').value.trim(), client: el('to-name').value.trim(), from: el('from-name').value.trim(),
      contact: el('to-contact').value.trim(), total: (el('total-amount') && el('total-amount').textContent.trim()) || '',
      issued: issued, due: due, terms: issued && due ? daysBetween(issued, due) : null
    };
  }

  function rulesTerms(f) {
    var parts = [];
    if (f.due && f.terms != null) parts.push(f.terms <= 0 ? 'Payment is due on receipt.' : 'Payment is due within ' + f.terms + ' days, by ' + nice(f.due) + ' (net ' + f.terms + ').');
    else if (f.due) parts.push('Payment is due by ' + nice(f.due) + '.');
    else parts.push('Payment is due within 15 days of the invoice date.');
    parts.push('Please include invoice ' + (f.number || 'number') + ' with your payment.');
    parts.push('Thank you for your business.');
    return parts.join(' ');
  }

  function rulesReminder(f) {
    var t = today();
    var late = f.due ? daysBetween(f.due, t) : null;
    var subject, opener, ask;
    var ref = 'invoice ' + (f.number || '') + (f.total ? ' for ' + f.total : '');
    if (late == null || late < 0) {
      subject = 'Friendly reminder: ' + ref.trim() + (f.due ? ', due ' + nice(f.due) : '');
      opener = 'I hope you are doing well. This is a friendly reminder that ' + ref.trim() + (f.due ? ' is due on ' + nice(f.due) + '.' : ' is coming due.');
      ask = 'If it is already on its way, thank you, and please ignore this note.';
    } else if (late === 0) {
      subject = 'Invoice ' + (f.number || '') + ' is due today';
      opener = 'Just a quick note that ' + ref.trim() + ' is due today.';
      ask = 'If you have already sent it, thank you very much.';
    } else if (late <= 14) {
      subject = 'Following up: ' + ref.trim() + ' (' + late + ' day' + (late === 1 ? '' : 's') + ' past due)';
      opener = 'I wanted to follow up on ' + ref.trim() + ', which was due on ' + nice(f.due) + '.';
      ask = 'Could you let me know when I can expect payment? If anything on the invoice needs a second look, I am happy to help.';
    } else {
      subject = 'Second notice: ' + ref.trim() + ' is ' + late + ' days past due';
      opener = 'I am writing again about ' + ref.trim() + ', which was due on ' + nice(f.due) + ' and is now ' + late + ' days past due.';
      ask = 'Please send payment this week, or reply to set up a plan that works for you. I would like to get this settled together.';
    }
    var body = 'Hi' + (f.client ? ' ' + f.client : '') + ',\n\n' + opener + '\n\n' + ask + '\n\nPayment details are on the invoice. Thank you!\n\n' + (f.from || '');
    return { subject: subject.replace(/\s+/g, ' ').trim(), body: body.trim() };
  }

  function emailOf(text) { var m = /[\w.+-]+@[\w-]+\.[\w.-]+/.exec(text || ''); return m ? m[0] : ''; }

  /* ---------- payment links ---------- */

  var PAY_LABELS = ['PayPal:', 'Cash App:', 'Venmo:', 'Zelle:'];
  function payLines() {
    var p = store.pay, out = [];
    var handle = function (s) { return String(s || '').trim().replace(/^@|^\$/, ''); };
    if (p.paypal.trim()) out.push('PayPal: https://paypal.me/' + encodeURIComponent(handle(p.paypal)));
    if (p.cashapp.trim()) out.push('Cash App: https://cash.app/$' + encodeURIComponent(handle(p.cashapp)));
    if (p.venmo.trim()) out.push('Venmo: https://venmo.com/u/' + encodeURIComponent(handle(p.venmo)));
    if (p.zelle.trim()) out.push('Zelle: ' + p.zelle.trim());
    if (p.otherUrl.trim() && /^https:\/\/[^\s]+$/i.test(p.otherUrl.trim())) out.push((p.otherLabel.trim() || 'Pay online') + ': ' + p.otherUrl.trim());
    return out;
  }
  function applyPayLines() {
    var lines = payLines();
    if (!lines.length) { toast('Add at least one payment link first.'); return; }
    var other = store.pay.otherLabel.trim() ? store.pay.otherLabel.trim() + ':' : 'Pay online:';
    var keep = el('payment').value.split('\n').filter(function (l) {
      var s = l.trim();
      return s && !PAY_LABELS.concat([other]).some(function (lab) { return s.indexOf(lab) === 0; });
    });
    var text = keep.concat(lines).join('\n').slice(0, 800);
    setField('payment', text);
    toast('Payment links added to this invoice.');
    renderQR();
  }

  function firstLink(text) { var m = /https:\/\/[^\s]+/i.exec(text || ''); return m ? m[0] : ''; }

  function qrSvg(text) {
    if (typeof window.qrcode !== 'function') return null;
    var qr = window.qrcode(0, 'M');
    qr.addData(text, 'Byte');
    qr.make();
    var n = qr.getModuleCount(), pad = 2, size = n + pad * 2, d = '';
    for (var r = 0; r < n; r += 1) for (var c = 0; c < n; c += 1) if (qr.isDark(r, c)) d += 'M' + (c + pad) + ' ' + (r + pad) + 'h1v1h-1z';
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + size + ' ' + size);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'QR code for ' + text);
    svg.setAttribute('shape-rendering', 'crispEdges');
    var bg = document.createElementNS(NS, 'rect');
    bg.setAttribute('width', size); bg.setAttribute('height', size); bg.setAttribute('fill', '#ffffff');
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d); path.setAttribute('fill', '#0B0B0C');
    svg.append(bg, path);
    return svg;
  }

  function renderQR() {
    var box = el('sheet-qr');
    if (!box) return;
    var link = firstLink(el('payment').value);
    box.replaceChildren();
    if (!store.pay.showQR || !link) { box.hidden = true; return; }
    var svg = qrSvg(link);
    if (!svg) { box.hidden = true; return; }
    box.append(svg, h('span', { class: 'micro', text: 'Scan to pay' }));
    box.hidden = false;
  }

  /* ---------- UI ---------- */

  function panel(id, title, intro, body) {
    return h('section', { class: 'st-panel', id: id, role: 'tabpanel', 'aria-labelledby': id + '-tab', hidden: true }, [
      h('h3', { text: title }), intro ? h('p', { class: 'section-note', text: intro }) : null
    ].concat(body));
  }
  function lab(text, input, cls) { return h('label', { class: cls || '' }, [text, input]); }

  function notesPanel() {
    var ta = h('textarea', { id: 'st-notes', rows: '3', maxlength: '2000', placeholder: 'Bill Acme Corp $150/hr for 12 hours of brand design plus $200 asset licensing, net 15' });
    var out = h('p', { class: 'st-out pre', 'aria-live': 'polite' });
    var btn = h('button', { type: 'button', class: 'button-primary', text: 'Fill the invoice' });
    btn.addEventListener('click', function () { if (ta.value.trim()) fromNotes(ta.value.trim(), out, btn); else ta.focus(); });
    return panel('st-p-notes', 'Write it in plain words', 'Type what to bill, the way you would text it. Quire fills in the client, lines, tax, discount and due date. This replaces the lines on the invoice now open.', [lab('Your notes', ta, 'field-span'), h('div', { class: 'st-row' }, [btn]), out]);
  }

  function clientsPanel() {
    var list = h('ul', { class: 'st-list' });
    var search = h('input', { type: 'search', placeholder: 'Find a client', autocomplete: 'off' });
    function paint() {
      list.replaceChildren();
      var q = search.value.trim().toLowerCase();
      var shown = store.clients.filter(function (c) { return !q || (c.name + ' ' + c.address + ' ' + c.contact).toLowerCase().indexOf(q) !== -1; })
        .sort(function (a, b) { return a.name.localeCompare(b.name); });
      if (!shown.length) list.append(h('li', { class: 'st-empty', text: store.clients.length ? 'No client matches.' : 'No clients saved yet. Fill in Bill to, then tap Save this client.' }));
      shown.forEach(function (c) {
        list.append(h('li', { class: 'st-item' }, [
          h('div', null, [h('strong', { text: c.name }), h('span', { text: [c.contact, (c.address || '').split('\n')[0]].filter(Boolean).join(' · ') })]),
          h('div', { class: 'st-row' }, [
            h('button', { type: 'button', class: 'button-primary', text: 'Use', onclick: function () {
              setField('to-name', c.name); setField('to-address', c.address); setField('to-contact', c.contact);
              toast('Bill to set to ' + c.name + '.');
            } }),
            h('button', { type: 'button', class: 'button-ghost', text: 'Remove', onclick: function () {
              if (!window.confirm('Remove ' + c.name + ' from your address book? Invoices you already made keep their details.')) return;
              store.clients = store.clients.filter(function (x) { return x.id !== c.id; }); save(); paint();
            } })
          ])
        ]));
      });
    }
    search.addEventListener('input', paint);
    var saveBtn = h('button', { type: 'button', class: 'button-primary', text: 'Save this client' });
    saveBtn.addEventListener('click', function () {
      var name = el('to-name').value.trim();
      if (!name) { toast('Type the client name in Bill to first.'); el('to-name').focus(); return; }
      var rec = { id: uid(), name: name.slice(0, 120), address: el('to-address').value.slice(0, 400), contact: el('to-contact').value.slice(0, 160) };
      var existing = store.clients.filter(function (c) { return c.name.toLowerCase() === name.toLowerCase(); })[0];
      if (existing) { existing.address = rec.address; existing.contact = rec.contact; }
      else store.clients.push(rec);
      if (save()) toast((existing ? 'Updated ' : 'Saved ') + name + '.');
      paint();
    });
    paint();
    return panel('st-p-clients', 'Client address book', 'Save the people you bill so you can fill in Bill to with one tap. Kept in this browser only.', [h('div', { class: 'st-row' }, [saveBtn, search]), list]);
  }

  var EVERY = { week: 'Every week', two: 'Every 2 weeks', month: 'Every month', quarter: 'Every 3 months', year: 'Every year' };
  function advance(d, every) {
    var x = new Date(d.getTime());
    if (every === 'week') x.setDate(x.getDate() + 7);
    else if (every === 'two') x.setDate(x.getDate() + 14);
    else if (every === 'quarter') x.setMonth(x.getMonth() + 3);
    else if (every === 'year') x.setFullYear(x.getFullYear() + 1);
    else x.setMonth(x.getMonth() + 1);
    return x;
  }

  function makeFromRepeat(r) {
    var before = el('number').value;
    el('new-invoice').click();
    if (el('number').value === before && el('to-name').value.trim()) { toast('Quire could not start a new invoice. Free a draft slot first.'); return false; }
    setField('to-name', r.to.name); setField('to-address', r.to.address); setField('to-contact', r.to.contact);
    if (el('currency').querySelector('option[value="' + r.currency + '"]')) setField('currency', r.currency);
    setField('tax-label', r.taxLabel); setField('tax-rate', r.taxRate);
    setField('discount-type', r.discountType); setField('discount-value', r.discountValue);
    setField('notes', r.notes); setField('payment', r.payment); setField('footer', r.footer);
    var t = today();
    setField('issued', iso(t));
    if (r.termsDays != null) setField('due', iso(addDays(t, r.termsDays)));
    writeItems(r.items);
    var next = parseISO(r.next) || t;
    while (next <= t) next = advance(next, r.every);
    r.next = iso(next);
    r.lastMade = iso(t);
    save();
    renderQR();
    toast('Made a new invoice from "' + r.name + '". Next one is due ' + nice(next) + '.');
    return true;
  }

  function repeatsPanel() {
    var name = h('input', { type: 'text', maxlength: '80', placeholder: 'e.g. Monthly social media for Simple Smash' });
    var every = h('select');
    Object.keys(EVERY).forEach(function (k) { every.append(h('option', { value: k, text: EVERY[k] })); });
    every.value = 'month';
    var start = h('input', { type: 'date', value: iso(addDays(today(), 30)) });
    var list = h('ul', { class: 'st-list' });
    function paint() {
      list.replaceChildren();
      if (!store.repeats.length) { list.append(h('li', { class: 'st-empty', text: 'No repeat invoices yet. Set up an invoice you send often, then save it here.' })); return; }
      var t = today();
      store.repeats.slice().sort(function (a, b) { return (a.next || '').localeCompare(b.next || ''); }).forEach(function (r) {
        var next = parseISO(r.next);
        var due = next && next <= t;
        list.append(h('li', { class: 'st-item' + (due ? ' is-due' : '') }, [
          h('div', null, [
            h('strong', { text: r.name }),
            h('span', { text: EVERY[r.every] + ' · ' + r.items.length + ' line' + (r.items.length === 1 ? '' : 's') + ' · ' + (due ? 'ready to make now' : 'next ' + nice(next)) + (r.to.name ? ' · ' + r.to.name : '') })
          ]),
          h('div', { class: 'st-row' }, [
            h('button', { type: 'button', class: due ? 'button-primary' : 'button-ghost', text: 'Make it now', onclick: function () { if (makeFromRepeat(r)) paint(); } }),
            h('button', { type: 'button', class: 'button-ghost', text: 'Remove', onclick: function () {
              if (!window.confirm('Stop repeating "' + r.name + '"? Invoices already made stay in Drafts.')) return;
              store.repeats = store.repeats.filter(function (x) { return x.id !== r.id; }); save(); paint(); updateDueBadge();
            } })
          ])
        ]));
      });
      updateDueBadge();
    }
    var saveBtn = h('button', { type: 'button', class: 'button-primary', text: 'Save as a repeat invoice' });
    saveBtn.addEventListener('click', function () {
      var snap = snapshot();
      var items = snap.items.filter(function (i) { return i.description.trim() || i.rate.trim(); });
      if (!items.length) { toast('Add at least one line to the invoice first.'); return; }
      var issued = parseISO(el('issued').value), dueD = parseISO(el('due').value);
      var r = Object.assign(snap, {
        id: uid(), name: (name.value.trim() || (snap.to.name ? snap.to.name + ' — ' : '') + EVERY[every.value]).slice(0, 80),
        every: every.value, next: start.value || iso(advance(today(), every.value)),
        termsDays: issued && dueD ? Math.max(0, daysBetween(issued, dueD)) : 15, items: items
      });
      store.repeats.push(r);
      if (save()) toast('Saved. Quire will show "' + r.name + '" as ready on ' + nice(parseISO(r.next)) + '.');
      name.value = '';
      paint();
    });
    paint();
    return panel('st-p-repeat', 'Repeat invoices', 'Save the invoice on screen as a pattern. When it comes due, tap Make it now and Quire starts a new invoice with today\'s date and the same terms. Nothing is sent for you.', [
      h('div', { class: 'fields' }, [lab('Name', name, 'field-span'), lab('How often', every), lab('First one is due', start)]),
      h('div', { class: 'st-row' }, [saveBtn]), list
    ]);
  }

  function payPanel() {
    var p = store.pay;
    function inp(key, ph) {
      var i = h('input', { type: 'text', maxlength: '120', value: p[key], placeholder: ph, autocomplete: 'off', spellcheck: 'false' });
      i.addEventListener('input', function () { p[key] = i.value; save(); });
      return i;
    }
    var qr = h('input', { type: 'checkbox' });
    qr.checked = p.showQR;
    qr.addEventListener('change', function () { p.showQR = qr.checked; save(); renderQR(); });
    var addBtn = h('button', { type: 'button', class: 'button-primary', text: 'Add to this invoice' });
    addBtn.addEventListener('click', applyPayLines);
    return panel('st-p-pay', 'Payment links', 'Save how people pay you once. Tap Add to this invoice to put the links in Payment instructions. The first link can print as a QR code.', [
      h('div', { class: 'fields' }, [
        lab('PayPal.me name', inp('paypal', 'yourname')),
        lab('Cash App $Cashtag', inp('cashapp', '$yourtag')),
        lab('Venmo username', inp('venmo', '@yourname')),
        lab('Zelle email or phone', inp('zelle', 'you@example.com')),
        lab('Other link name', inp('otherLabel', 'Pay by card')),
        lab('Other link (https)', inp('otherUrl', 'https://…'))
      ]),
      h('label', { class: 'st-check' }, [qr, ' Print a QR code for the first link on the invoice']),
      h('div', { class: 'st-row' }, [addBtn])
    ]);
  }

  function writingPanel() {
    var out = h('textarea', { id: 'st-draft', rows: '9', 'aria-label': 'Draft' });
    var note = h('p', { class: 'section-note', 'aria-live': 'polite' });
    var copyBtn = h('button', { type: 'button', class: 'button-ghost', text: 'Copy' });
    copyBtn.addEventListener('click', function () { copy(out.value); });
    var mail = h('a', { class: 'button-ghost', href: '#', hidden: true, text: 'Open in my email' });
    function busy(b, on) { b.disabled = on; }
    var termsBtn = h('button', { type: 'button', class: 'button-ghost', text: 'Payment terms' });
    termsBtn.addEventListener('click', function () {
      var f = invoiceFacts();
      var base = rulesTerms(f);
      mail.hidden = true;
      out.value = base;
      note.textContent = 'Built-in rules. Tap Use as payment terms to put it on the invoice.';
      busy(termsBtn, true);
      AI.ask({ system: 'You write short, polite, professional invoice payment terms. Plain text, 2 to 3 sentences, no legal threats, no late fees unless given. Only use the facts provided.', prompt: 'Facts: ' + JSON.stringify({ invoice: f.number, client: f.client, total: f.total, issued: f.issued ? iso(f.issued) : '', due: f.due ? iso(f.due) : '', termsDays: f.terms }), maxTokens: 300 })
        .then(function (res) { if (res && res.text) { out.value = res.text.trim(); note.textContent = 'Written by ' + res.via + '. Read it before you use it.'; } })
        .catch(function (e) { note.textContent = 'AI helper problem: ' + e.message + '. Showing the built-in version.'; })
        .then(function () { busy(termsBtn, false); });
    });
    var useTerms = h('button', { type: 'button', class: 'button-ghost', text: 'Use as payment terms' });
    useTerms.addEventListener('click', function () {
      if (!out.value.trim()) return;
      var current = el('payment').value.trim();
      setField('payment', (out.value.trim() + (current ? '\n' + current : '')).slice(0, 800));
      renderQR();
      toast('Added to Payment instructions.');
    });
    var remindBtn = h('button', { type: 'button', class: 'button-ghost', text: 'Reminder email' });
    remindBtn.addEventListener('click', function () {
      var f = invoiceFacts();
      var r = rulesReminder(f);
      out.value = 'Subject: ' + r.subject + '\n\n' + r.body;
      note.textContent = 'Built-in rules. Nothing is sent for you.';
      var to = emailOf(f.contact);
      function setMail(subject, body) {
        mail.href = 'mailto:' + encodeURIComponent(to) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
        mail.hidden = !to;
      }
      setMail(r.subject, r.body);
      busy(remindBtn, true);
      AI.ask({ system: 'You write warm, polite payment reminder emails from a small business owner. Plain text. First line "Subject: ...", then a blank line, then the email. Under 120 words. No threats, no late fees unless given, no made-up facts.', prompt: 'Facts: ' + JSON.stringify({ invoice: f.number, client: f.client, from: f.from, total: f.total, due: f.due ? iso(f.due) : '', daysPastDue: f.due ? daysBetween(f.due, today()) : null }), maxTokens: 500 })
        .then(function (res) {
          if (!res || !res.text) return;
          var text = res.text.trim();
          out.value = text;
          var m = /^Subject:\s*(.+)\n+([\s\S]*)$/i.exec(text);
          if (m) setMail(m[1].trim(), m[2].trim());
          note.textContent = 'Written by ' + res.via + '. Read it before you send it. Nothing is sent for you.';
        })
        .catch(function (e) { note.textContent = 'AI helper problem: ' + e.message + '. Showing the built-in version.'; })
        .then(function () { busy(remindBtn, false); });
    });
    var descBtn = h('button', { type: 'button', class: 'button-ghost', text: 'Polish line descriptions' });
    descBtn.addEventListener('click', function () {
      var items = readItems();
      if (!items.some(function (i) { return i.description.trim(); })) { toast('Add line descriptions first.'); return; }
      busy(descBtn, true);
      function applyDescs(descs, via) {
        var rows = document.querySelectorAll('#line-items .line');
        descs.forEach(function (d, i) {
          if (!rows[i] || typeof d !== 'string' || !d.trim()) return;
          var input = rows[i].querySelector('[data-field="description"]');
          input.value = d.trim().slice(0, 200);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        note.textContent = 'Line descriptions polished by ' + via + '. Amounts were not changed.';
      }
      AI.ask({ system: 'You rewrite invoice line item descriptions to be clear and professional, under 12 words each. Keep the meaning. Never add prices. Reply with a JSON array of strings, same length and order as given.', prompt: JSON.stringify(items.map(function (i) { return i.description; })), maxTokens: 600 })
        .then(function (res) {
          var arr = res ? AI.extractJSON(res.text) : null;
          if (Array.isArray(arr) && arr.length === items.length) applyDescs(arr, res.via);
          else applyDescs(items.map(function (i) { return tidy(i.description); }), 'built-in rules (cleaned spacing and capitals)');
        })
        .catch(function (e) { applyDescs(items.map(function (i) { return tidy(i.description); }), 'built-in rules'); note.textContent += ' (AI helper problem: ' + e.message + ')'; })
        .then(function () { busy(descBtn, false); });
    });
    return panel('st-p-write', 'Terms and reminders', 'Draft payment terms, a polite reminder email, or cleaner line descriptions from the invoice on screen. Nothing is sent for you.', [
      h('div', { class: 'st-row' }, [termsBtn, remindBtn, descBtn]),
      lab('Draft', out, 'field-span'), note,
      h('div', { class: 'st-row' }, [copyBtn, useTerms, mail])
    ]);
  }

  var dueBadge = null;
  function updateDueBadge() {
    if (!dueBadge) return;
    var t = today();
    var n = store.repeats.filter(function (r) { var d = parseISO(r.next); return d && d <= t; }).length;
    dueBadge.textContent = n ? String(n) : '';
    dueBadge.hidden = !n;
  }

  function build() {
    var host = el('studio-tools');
    if (!host) return;
    var tabs = [
      ['st-p-notes', 'Write from notes'], ['st-p-clients', 'Clients'], ['st-p-repeat', 'Repeat'], ['st-p-pay', 'Payment links'], ['st-p-write', 'Terms & reminders']
    ];
    var bar = h('div', { class: 'st-tabs', role: 'tablist', 'aria-label': 'Studio tools' });
    var panels = [notesPanel(), clientsPanel(), repeatsPanel(), payPanel(), writingPanel()];
    function select(id) {
      bar.querySelectorAll('[role="tab"]').forEach(function (b) { var on = b.getAttribute('aria-controls') === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
      panels.forEach(function (p) { p.hidden = p.id !== id; });
    }
    tabs.forEach(function (t, i) {
      var b = h('button', { type: 'button', role: 'tab', id: t[0] + '-tab', 'aria-controls': t[0], 'aria-selected': i === 0 ? 'true' : 'false', tabindex: i === 0 ? '0' : '-1' }, [t[1]]);
      if (t[0] === 'st-p-repeat') { dueBadge = h('span', { class: 'st-due', hidden: true }); b.append(dueBadge); }
      b.addEventListener('click', function () { select(t[0]); });
      b.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        var j = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
        select(tabs[j][0]); el(tabs[j][0] + '-tab').focus();
      });
      bar.append(b);
    });
    var summary = h('summary', null, [h('span', { class: 'st-title', text: 'Studio tools' }), h('span', { class: 'st-sub', text: 'Plain-words billing, clients, repeat invoices, payment links, reminders' })]);
    var wrap = h('details', { class: 'studio-tools-card' }, [summary, h('div', { class: 'st-body' }, [bar].concat(panels))]);
    host.append(wrap);
    select('st-p-notes');
    updateDueBadge();
    if (store.repeats.some(function (r) { var d = parseISO(r.next); return d && d <= today(); })) {
      wrap.open = true;
      select('st-p-repeat');
    }
  }

  function boot() {
    var plan = 'free';
    try { plan = localStorage.getItem('quire.plan') || (localStorage.getItem('quire.pro') === 'yes' ? 'pro' : 'free'); } catch (err) { plan = 'free'; }
    AI.configure({
      app: 'quire',
      cloudAllowed: function () { return plan === 'pro'; },
      cloudLockedText: 'Own-key AI comes with Quire Pro. Free on-device AI and the built-in rules work on every plan.'
    });
    var slot = el('ai-slot');
    if (slot) slot.append(AI.badge());
    build();
    var pay = el('payment');
    if (pay) pay.addEventListener('input', renderQR);
    var sheetPay = el('sheet-payment');
    if (sheetPay && 'MutationObserver' in window) new MutationObserver(renderQR).observe(sheetPay, { childList: true, characterData: true, subtree: true });
    renderQR();
    AI.mountAssistant({
      title: 'Quire assistant',
      intro: 'Hi. Ask how to do something in Quire, or ask about your drafts and clients.',
      system: 'You help people use Quire, a private invoice studio that runs in the browser. Give short how-to answers.',
      getContext: function () {
        var drafts = [];
        try { var s = JSON.parse(localStorage.getItem('quire.v1') || 'null'); drafts = (s && s.drafts) || []; } catch (err) { drafts = []; }
        var f = invoiceFacts();
        return 'Plan: ' + plan + '. Open invoice ' + (f.number || '(no number)') + (f.client ? ' to ' + f.client : '') + (f.total ? ', total ' + f.total : '') + (f.due ? ', due ' + iso(f.due) : '') + '.\n' +
          drafts.length + ' saved drafts: ' + drafts.slice(0, 25).map(function (d) { return (d.number || '?') + ' ' + ((d.to && d.to.name) || '') + (d.due ? ' due ' + d.due : ''); }).join('; ') + '\n' +
          store.clients.length + ' saved clients: ' + store.clients.slice(0, 25).map(function (c) { return c.name; }).join(', ') + '\n' +
          store.repeats.length + ' repeat invoices: ' + store.repeats.map(function (r) { return r.name + ' next ' + r.next; }).join('; ');
      },
      topics: [
        { q: 'How do I make a PDF?', keys: 'pdf print save download', a: 'Tap Print / PDF at the top. In the print box, choose "Save as PDF" as the printer. The invoice prints on its own clean sheet.' },
        { q: 'How do I bill from my notes?', keys: 'notes plain words natural fill quick', a: 'Open Studio tools, then Write from notes. Type something like "Bill Acme Corp $150/hr for 12 hours of brand design plus $200 asset licensing, net 15" and tap Fill the invoice.' },
        { q: 'How do I save a client?', keys: 'client address book customer save', a: 'Fill in Bill to, then open Studio tools, Clients, and tap Save this client. Next time tap Use to fill it in.' },
        { q: 'How do repeat invoices work?', keys: 'repeat recurring monthly weekly subscription', a: 'Set up an invoice you send often, then in Studio tools, Repeat, give it a name and how often. When it is due, tap Make it now and Quire starts a fresh copy with today\'s date. Nothing is sent for you.' },
        { q: 'How do I add payment links?', keys: 'paypal cash app venmo zelle qr link pay', a: 'In Studio tools, Payment links, type your PayPal, Cash App, Venmo or Zelle details and tap Add to this invoice. The first link can print as a QR code.' },
        { q: 'Where are my invoices stored?', keys: 'private privacy stored upload where cloud', a: 'In this browser on this device. Quire does not upload invoices. If you turn on own-key AI, only the text you ask about is sent to the AI service you chose.' },
        { q: 'How do I write a reminder?', keys: 'reminder late overdue email follow up', a: 'Open the invoice, then Studio tools, Terms & reminders, and tap Reminder email. Copy it, or tap Open in my email if the client has an email address.' }
      ]
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.__quireStudioTest = { parseNotes: parseNotes, rulesReminder: rulesReminder, rulesTerms: rulesTerms, validAIInvoice: validAIInvoice, payLines: payLines, store: function () { return store; } };
})();

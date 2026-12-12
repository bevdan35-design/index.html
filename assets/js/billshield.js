(function () {
  'use strict';
  var KEY = 'billshield.bills';
  var SOON_DAYS = 7;
  var bills = load();

  function load() {
    try {
      var data = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(data) ? data : [];
    } catch (e) { return []; }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(bills)); } catch (e) {}
  }
  function today() {
    var d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function parseDate(s) {
    var p = s.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function status(bill, all) {
    var days = Math.round((parseDate(bill.due) - today()) / 864e5);
    var dup = all.some(function (o) {
      return o.id !== bill.id && o.payee.toLowerCase() === bill.payee.toLowerCase() &&
        o.amount === bill.amount && o.due === bill.due;
    });
    if (dup) return { cls: 'dup', text: 'Possible duplicate' };
    if (days < 0) return { cls: 'overdue', text: 'Overdue by ' + -days + ' day' + (days === -1 ? '' : 's') };
    if (days <= SOON_DAYS) return { cls: 'soon', text: days === 0 ? 'Due today' : 'Due in ' + days + ' day' + (days === 1 ? '' : 's') };
    return { cls: 'ok', text: 'Due in ' + days + ' days' };
  }
  function money(n) {
    return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function render() {
    var list = document.getElementById('list');
    list.textContent = '';
    bills.sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; });
    var flagged = 0, total = 0;
    bills.forEach(function (b) {
      var s = status(b, bills);
      if (s.cls === 'overdue' || s.cls === 'dup') flagged++;
      total += b.amount;
      var li = document.createElement('li');
      li.className = s.cls;
      var main = document.createElement('div');
      main.className = 'main';
      var name = document.createElement('strong');
      name.textContent = b.payee + ' — ' + money(b.amount);
      var small = document.createElement('small');
      small.textContent = b.due + ' · ' + s.text;
      main.appendChild(name);
      main.appendChild(small);
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.textContent = 'Paid';
      del.setAttribute('aria-label', 'Mark ' + b.payee + ' as paid and remove');
      del.addEventListener('click', function () {
        bills = bills.filter(function (x) { return x.id !== b.id; });
        save();
        render();
      });
      li.appendChild(main);
      li.appendChild(del);
      list.appendChild(li);
    });
    document.getElementById('summary').textContent = bills.length
      ? bills.length + ' bill' + (bills.length === 1 ? '' : 's') + ' · ' + money(total) + ' total · ' + flagged + ' need attention'
      : 'No bills yet.';
  }

  document.getElementById('bill-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var payee = document.getElementById('payee').value.trim();
    var amount = Math.round(parseFloat(document.getElementById('amount').value) * 100) / 100;
    var due = document.getElementById('due').value;
    if (!payee || !(amount > 0) || !due) return;
    bills.push({ id: Date.now() + Math.random().toString(16).slice(2), payee: payee, amount: amount, due: due });
    save();
    render();
    e.target.reset();
    document.getElementById('payee').focus();
  });

  render();
})();

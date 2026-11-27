/* Quire online account (optional).
   Only runs when assets/js/config.js has a Supabase URL and anon key.
   Sign-in is by email link or 6-digit code, with no password. Saved
   invoices are protected by database rules so each person sees only
   their own. All text from the database is shown with textContent. */
(function () {
  'use strict';

  var cfg = window.QUIRE_CONFIG || {};
  var A = window.QuireAccount;
  var app = window.QuireApp;
  var card = document.getElementById('account-card');
  if (!card) return;
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase || !A || !app) {
    card.hidden = true;
    return;
  }

  var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  var user = null;
  var rows = [];
  var sentTo = '';

  function el(id) { return document.getElementById(id); }

  function say(message, tone) {
    var node = el('acct-msg');
    node.textContent = message || '';
    node.hidden = !message;
    node.classList.toggle('is-error', tone === 'error');
    node.classList.toggle('is-saved', tone === 'saved');
  }

  function busy(button, on, label) {
    button.disabled = on;
    if (label) button.textContent = label;
  }

  function show() {
    card.hidden = false;
    el('acct-out').hidden = !!user;
    el('acct-in').hidden = !user;
    el('acct-summary').textContent = user ? 'Signed in' : 'Save invoices online and send reminders';
    if (user) el('acct-who').textContent = 'Signed in as ' + (user.email || 'you');
  }

  function rowFor(localId) {
    for (var i = 0; i < rows.length; i += 1) if (rows[i].local_id === localId) return rows[i];
    return null;
  }

  /* Fill "This invoice" from the saved copy, or from the bill-to contact. */
  function fillFields() {
    var current = app.current();
    var saved = rowFor(current.invoice.id);
    el('acct-client-email').value = saved && saved.client_email ? saved.client_email : A.findEmail(current.invoice.to.contact);
    el('acct-paylink').value = saved && saved.pay_link ? saved.pay_link : '';
    el('acct-status').value = saved ? saved.status : 'draft';
    el('acct-remind').checked = saved ? !!saved.reminders_on : true;
  }

  function dueText(row) {
    if (!row.due_date) return 'No due date';
    return 'Due ' + row.due_date;
  }

  function renderList() {
    var list = el('acct-list');
    list.replaceChildren();
    if (!rows.length) {
      var empty = document.createElement('li');
      empty.className = 'acct-empty';
      empty.textContent = 'No invoices saved to your account yet.';
      list.append(empty);
      return;
    }
    rows.forEach(function (row) {
      var item = document.createElement('li');
      item.className = 'acct-item';
      var title = document.createElement('p');
      title.className = 'acct-item-title';
      title.textContent = (row.number || 'No number') + ' · ' + (row.client_name || 'No client');
      var meta = document.createElement('p');
      meta.className = 'acct-item-meta';
      var reminded = row.reminders_sent ? ' · ' + row.reminders_sent + ' reminder' + (row.reminders_sent === 1 ? '' : 's') + ' sent' : '';
      meta.textContent = (row.total_text || '') + ' · ' + dueText(row) + ' · ' + A.statusLabel(row.status) + reminded;
      var actions = document.createElement('div');
      actions.className = 'acct-item-actions';
      var open = document.createElement('button');
      open.type = 'button';
      open.className = 'button-ghost acct-small';
      open.textContent = 'Open';
      open.addEventListener('click', function () { openRow(row); });
      actions.append(open);
      if (row.status !== 'paid') {
        var paid = document.createElement('button');
        paid.type = 'button';
        paid.className = 'button-ghost acct-small';
        paid.textContent = 'Mark paid';
        paid.addEventListener('click', function () { markPaid(row, paid); });
        actions.append(paid);
      }
      item.append(title, meta, actions);
      list.append(item);
    });
  }

  function loadRows() {
    return sb.from('invoices')
      .select('id, local_id, number, client_name, client_email, total_text, due_date, status, pay_link, reminders_on, reminders_sent, updated_at')
      .order('updated_at', { ascending: false })
      .limit(200)
      .then(function (result) {
        if (result.error) {
          say('Could not load your saved invoices. Check your connection and tap Refresh.', 'error');
          return;
        }
        rows = result.data || [];
        renderList();
        fillFields();
      });
  }

  function openRow(row) {
    sb.from('invoices').select('data').eq('id', row.id).single().then(function (result) {
      if (result.error || !result.data || !app.load(result.data.data)) {
        say('Could not open that invoice.', 'error');
        return;
      }
      fillFields();
      say('Opened ' + (row.number || 'the invoice') + '.', 'saved');
    });
  }

  function markPaid(row, button) {
    busy(button, true);
    sb.from('invoices').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('id', row.id).then(function (result) {
      busy(button, false);
      if (result.error) {
        say('Could not mark it paid. Try again.', 'error');
        return;
      }
      say((row.number || 'Invoice') + ' is marked paid. No more reminders will go out for it.', 'saved');
      loadRows();
    });
  }

  function save() {
    var built = A.rowFromInvoice(app.current(), {
      clientEmail: el('acct-client-email').value,
      payLink: el('acct-paylink').value,
      status: el('acct-status').value,
      reminders: el('acct-remind').checked
    });
    if (built.error) {
      say(built.error, 'error');
      return;
    }
    built.row.user_id = user.id;
    var button = el('acct-save');
    busy(button, true, 'Saving...');
    sb.from('invoices').upsert(built.row, { onConflict: 'user_id,local_id' }).then(function (result) {
      busy(button, false, 'Save to my account');
      if (result.error) {
        say('Could not save to your account. Check your connection and try again.', 'error');
        return;
      }
      say('Saved ' + (built.row.number || 'the invoice') + ' to your account.', 'saved');
      loadRows();
    });
  }

  function sendLink() {
    var email = A.cleanEmail(el('acct-email').value);
    if (!email) {
      say('Type the email you want to sign in with.', 'error');
      return;
    }
    var button = el('acct-send');
    busy(button, true, 'Sending...');
    sb.auth.signInWithOtp({
      email: email,
      options: { emailRedirectTo: window.location.origin + window.location.pathname }
    }).then(function (result) {
      busy(button, false, 'Send sign-in email');
      if (result.error) {
        say('Could not send the email. Wait a minute and try again.', 'error');
        return;
      }
      sentTo = email;
      el('acct-code-row').hidden = false;
      say('Check ' + email + '. Tap the link in the email, or type the code here.', 'saved');
    });
  }

  function verifyCode() {
    var code = el('acct-code').value.replace(/\s+/g, '');
    if (!sentTo || !/^\d{6,10}$/.test(code)) {
      say('Type the code from the email.', 'error');
      return;
    }
    var button = el('acct-verify');
    busy(button, true, 'Checking...');
    sb.auth.verifyOtp({ email: sentTo, token: code, type: 'email' }).then(function (result) {
      busy(button, false, 'Sign in');
      if (result.error) say('That code did not work. Check it, or send a new email.', 'error');
    });
  }

  function signOut() {
    sb.auth.signOut().then(function () {
      rows = [];
      say('Signed out. Your invoices are still in your account.', 'saved');
    });
  }

  sb.auth.onAuthStateChange(function (event, session) {
    var next = session ? session.user : null;
    var changed = (next && next.id) !== (user && user.id);
    user = next;
    show();
    if (user && changed) {
      el('acct-code').value = '';
      el('acct-code-row').hidden = true;
      say('');
      window.setTimeout(loadRows, 0);
    }
  });

  el('acct-send').addEventListener('click', sendLink);
  el('acct-email').addEventListener('keydown', function (event) {
    if (event.key === 'Enter') { event.preventDefault(); sendLink(); }
  });
  el('acct-verify').addEventListener('click', verifyCode);
  el('acct-code').addEventListener('keydown', function (event) {
    if (event.key === 'Enter') { event.preventDefault(); verifyCode(); }
  });
  el('acct-signout').addEventListener('click', signOut);
  el('acct-save').addEventListener('click', save);
  el('acct-refresh').addEventListener('click', loadRows);
  card.addEventListener('toggle', function () { if (card.open && user) fillFields(); });
  show();
})();

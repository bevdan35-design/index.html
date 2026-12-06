/* The PDF is built locally from the same rendered text and amounts as the preview. */
(function () {
  'use strict';

  var loading;
  function loadScript(relative) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = relative;
      script.onload = resolve;
      script.onerror = function () { script.remove(); reject(new Error('Could not load PDF assets')); };
      document.head.append(script);
    });
  }

  function getPdfMake() {
    if (!loading) {
      loading = Promise.all([
        window.pdfMake ? null : loadScript('assets/vendor/pdfmake.min.js'),
        window.QuirePdfFonts ? null : loadScript('assets/vendor/pdf-fonts.js')
      ]).then(function () {
        window.pdfMake.addVirtualFileSystem(window.QuirePdfFonts);
        window.pdfMake.addFonts({
          DejaVu: { normal: 'DejaVuSans.ttf', bold: 'DejaVuSans-Bold.ttf' }
        });
        return window.pdfMake;
      }).catch(function (error) { loading = null; throw error; });
    }
    return loading;
  }

  function build(sheet, paper, template) {
    var gold = '#98743A';
    function get(selector) { return sheet.querySelector(selector); }
    function text(selector) { return get(selector).textContent.trim(); }
    function block(label, values) {
      return { stack: [{ text: label, style: 'label' }].concat(values.filter(Boolean).map(function (value) {
        return { text: value };
      })) };
    }
    var logo = get('#sheet-logo');
    var seller = text('#sheet-from-name');
    var number = text('#sheet-number');
    var brand = [];
    if (!logo.hidden && /^data:image\/(?:png|jpeg);base64,/i.test(logo.getAttribute('src') || '')) {
      brand.push({ image: logo.getAttribute('src'), fit: [130, 55], margin: [0, 0, 0, 7] });
    }
    if (seller) brand.push({ text: seller, bold: true, fontSize: 17 });
    var meta = Array.from(get('.sheet-meta').children).filter(function (row) { return !row.hidden; }).map(function (row) {
      return Array.from(row.children).map(function (part) { return part.textContent.trim(); }).join(': ');
    });
    var heading = ['Description', 'Qty', 'Rate', 'Amount'].map(function (value, index) {
      return { text: value, bold: true, alignment: index ? 'right' : 'left', fillColor: '#EFEBE3' };
    });
    var lines = Array.from(sheet.querySelectorAll('#sheet-lines tr:not(.sheet-empty)')).map(function (row) {
      return Array.from(row.cells).map(function (cell, index) {
        // Skip the phone-only quantity summary; Qty and Rate have their own columns.
        var copy = cell.cloneNode(true);
        copy.querySelectorAll('.line-meta').forEach(function (node) { node.remove(); });
        return { text: copy.textContent, alignment: index ? 'right' : 'left' };
      });
    });
    if (!lines.length) lines.push([{ text: 'No line items', colSpan: 4, color: '#57545B' }, '', '', '']);
    var totals = Array.from(get('.totals').children).filter(function (row) { return !row.hidden; }).map(function (row) {
      var isTotal = row.classList.contains('grand');
      return { columns: [
        { width: '*', text: row.firstElementChild.textContent.trim(), bold: isTotal },
        { width: 'auto', text: row.lastElementChild.textContent.trim(), bold: isTotal, alignment: 'right' }
      ], columnGap: 10, margin: [0, 3, 0, 3] };
    });
    var content = [
      { columns: [{ width: '*', stack: brand }, { width: '42%', stack: [
        { text: 'Invoice', fontSize: 29, bold: true, color: template === 'quiet' ? '#1B191E' : gold },
        { text: number ? 'No. ' + number : '' }
      ], alignment: 'right' }], columnGap: 14, margin: [0, 0, 0, 23] },
      { columns: [
        block('FROM', [text('#sheet-from-address'), text('#sheet-from-contact'), text('#sheet-from-tax')].filter(function (value) { return value !== '—'; })),
        block('BILL TO', [text('#sheet-to-name'), text('#sheet-to-address'), text('#sheet-to-contact')]),
        block('INVOICE DETAILS', meta)
      ], columnGap: 13, margin: [0, 0, 0, 18] },
      { table: { headerRows: 1, keepWithHeaderRows: 1, widths: ['*', '11%', '20%', '24%'], body: [heading].concat(lines) },
        layout: { vLineWidth: function () { return 0; }, hLineWidth: function () { return 0.5; },
          hLineColor: function () { return '#D8D2C8'; }, paddingTop: function () { return 6; }, paddingBottom: function () { return 6; } } },
      { unbreakable: true, columns: [{ width: '*', text: '' }, { width: '57%', stack: totals }],
        margin: [0, 12, 0, 14] }
    ];
    [['#sheet-notes', 'NOTES'], ['#sheet-payment', 'PAYMENT'], ['#sheet-footer', '']].forEach(function (part) {
      var value = text(part[0]);
      if (value) content.push({ stack: (part[1] ? [{ text: part[1], style: 'label' }] : []).concat({ text: value }), margin: [0, 0, 0, 10] });
    });
    // The drawn signature (Quire Pro) and the free plan's "Made with Quire" line
    // follow whatever the sheet shows, so the PDF never unlocks more than the plan.
    var sign = get('#sheet-sign');
    var signature = get('#sheet-signature');
    if (sign && !sign.hidden && signature && /^data:image\/(?:png|jpeg);base64,/i.test(signature.getAttribute('src') || '')) {
      content.push({ unbreakable: true, stack: [
        { image: signature.getAttribute('src'), fit: [180, 60] },
        { text: 'Signature', style: 'label', margin: [0, 4, 0, 0] }
      ], margin: [0, 4, 0, 12] });
    }
    var made = get('#sheet-made');
    if (made && !made.hidden && window.getComputedStyle(made).display !== 'none') {
      content.push({ text: made.textContent.trim(), fontSize: 7.5, color: '#57545B', alignment: 'center', margin: [0, 10, 0, 0] });
    }
    return {
      pageSize: paper === 'letter' ? 'LETTER' : 'A4', pageMargins: [41, 41, 41, 41],
      info: { title: 'Invoice' + (number ? ' ' + number : ''), creator: 'Quire' },
      defaultStyle: { font: 'DejaVu', fontSize: 9, color: '#1B191E', lineHeight: 1.13 },
      styles: { label: { fontSize: 8, bold: true, color: '#57545B', margin: [0, 0, 0, 4] } },
      content: content
    };
  }

  function fromSheet(sheet, paper, template) {
    var definition = build(sheet, paper, template);
    return getPdfMake().then(function (engine) {
      return new Promise(function (resolve, reject) {
        var timeout = setTimeout(function () { reject(new Error('PDF generation timed out')); }, 15000);
        try {
          engine.createPdf(definition).getBlob(function (blob) { clearTimeout(timeout); resolve(blob); });
        } catch (error) { clearTimeout(timeout); reject(error); }
      });
    });
  }

  window.QuirePdf = Object.freeze({ fromSheet: fromSheet });
})();

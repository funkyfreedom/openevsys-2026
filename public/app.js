// OpenEvsys 2026: small progressive enhancements. Everything works without them.
(function () {
  // Mobile menu
  var burger = document.querySelector('.burger');
  var nav = document.getElementById('mainnav');
  if (burger && nav) burger.addEventListener('click', function () {
    var open = nav.classList.toggle('open');
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  // Filter box for long select lists (thesauri, persons, events)
  document.querySelectorAll('select[data-filter]').forEach(function (sel) {
    if (sel.options.length < 12) return;
    var box = document.createElement('input');
    box.type = 'search';
    box.className = 'filterbox';
    box.placeholder = 'Type to filter ' + sel.options.length + ' choices';
    var lab = sel.id ? document.querySelector('label[for="' + sel.id + '"]') : null;
    box.setAttribute('aria-label', 'Filter ' + (lab ? lab.textContent.trim() : 'choices'));
    sel.parentNode.insertBefore(box, sel);
    box.addEventListener('input', function () {
      var q = box.value.trim().toLowerCase();
      for (var i = 0; i < sel.options.length; i++) {
        var o = sel.options[i];
        if (!o.value) continue;
        o.hidden = q !== '' && o.text.toLowerCase().indexOf(q) === -1 && !o.selected;
      }
    });
  });

  // Multi-selects: click toggles without needing Ctrl/Cmd, and show what is chosen
  document.querySelectorAll('select[multiple]').forEach(function (sel) {
    var out = document.createElement('p');
    out.className = 'chosen';
    out.setAttribute('aria-live', 'polite');
    sel.parentNode.insertBefore(out, sel.nextSibling);
    function show() {
      var picked = Array.prototype.filter.call(sel.options, function (o) { return o.selected; }).map(function (o) { return o.text.trim(); });
      out.textContent = picked.length ? 'Chosen: ' + picked.join('; ') : 'Nothing chosen';
    }
    sel.addEventListener('mousedown', function (e) {
      var o = e.target;
      if (o && o.tagName === 'OPTION') {
        e.preventDefault();
        o.selected = !o.selected;
        sel.focus();
        show();
      }
    });
    sel.addEventListener('change', show);
    show();
  });

  // Search form: changing the record type or thesaurus field reloads its choices
  document.querySelectorAll('[data-autosubmit]').forEach(function (el) {
    el.addEventListener('change', function () {
      var f = el.form; var run = f.querySelector('input[name="run"]');
      if (run) run.value = '0';
      if (el.name === 'type') { var fld = f.querySelector('[name="field"]'); if (fld) fld.value = ''; }
      f.submit();
    });
  });
})();

(function () {
    'use strict';

    var ROWS_KEY = 'wared-masrouf.v1';
    var ENT_KEY = 'wared-masrouf.entities.v1';
    var SEED_KEY = 'wared-masrouf.seed.v1';
    var BASE = ['وينرز', 'شخصي', 'البيت'];
    var NO_ENTITY = 'بدون جهة';
    var CATS = ['محاضرات', 'راتب', 'إعلانات', 'شهادات', 'زووم', 'برنامج', 'أخرى'];

    var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    var nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

    function amount(value) { return nf.format(Math.round(value * 100) / 100); }
    function money(value) { return amount(value) + ' ج.م'; }
    function fmtDate(iso) {
        if (!iso) return '';
        var parts = iso.split('-').map(Number);
        if (!parts[0] || !parts[1] || !parts[2]) return iso;
        return parts[2] + ' ' + MONTHS[parts[1] - 1] + ' ' + parts[0];
    }
    function toNumber(text) {
        var ascii = String(text || '').replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }).replace(/[،,\s]/g, '');
        if (!ascii) return NaN;
        var value = Number(ascii);
        return Number.isFinite(value) ? value : NaN;
    }
    function todayISO() {
        var now = new Date();
        return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    }
    function countLabel(count, singular, plural) { return count >= 3 && count <= 10 ? plural : singular; }
    function esc(text) {
        return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function statusFor(row, left, late) {
        if (left <= 0) return { key: 'paid', label: 'مدفوع' };
        if (left < row.amount) return { key: late ? 'partial-late' : 'partial', label: late ? 'جزء ومتأخر' : 'جزء' };
        return { key: late ? 'late' : 'open', label: late ? 'متأخر' : 'مستحق' };
    }

    function byDue(a, b) {
        if (Boolean(a.pay) !== Boolean(b.pay)) return a.pay ? 1 : -1;
        if (a.due !== b.due) {
            if (!a.due) return 1;
            if (!b.due) return -1;
            return a.due < b.due ? -1 : 1;
        }
        if (a.date !== b.date) {
            if (!a.date) return 1;
            if (!b.date) return -1;
            return a.date < b.date ? -1 : 1;
        }
        return 0;
    }

    function compute(rows, today) {
        var pools = { in: 0, out: 0 };
        rows.forEach(function (row) { if (row.pay) pools[row.kind] += row.amount; });
        var info = {};
        var inDue = 0, outDue = 0, late = 0, overdueCount = 0;
        rows.filter(function (row) { return !row.pay; }).sort(byDue).forEach(function (row) {
            var left = row.amount - row.paid;
            var taken = Math.min(Math.max(left, 0), pools[row.kind]);
            left -= taken;
            pools[row.kind] -= taken;
            var isLate = left > 0 && Boolean(row.due) && row.due < today;
            if (row.kind === 'in') inDue += left; else outDue += left;
            if (isLate) { late += left; overdueCount += 1; }
            info[row.id] = { left: left, status: statusFor(row, left, isLate) };
        });
        rows.forEach(function (row) {
            if (row.pay) info[row.id] = { left: 0, status: { key: 'pay', label: row.kind === 'in' ? 'دفعة مستلمة' : 'دفعة مدفوعة' } };
        });
        inDue -= pools.in;
        outDue -= pools.out;
        return { info: info, totals: { inDue: inDue, outDue: outDue, net: inDue - outDue, late: late, overdueCount: overdueCount } };
    }

    var state = {
        rows: [],
        entities: [],
        filter: 'all',
        formOpen: false,
        panel: null,
        editingId: null,
        confirmId: null,
        pendingImport: null,
        draft: { kind: 'in', rowType: 'item', cat: 'أخرى' }
    };

    var storageOk = (function () {
        try {
            localStorage.setItem(ROWS_KEY + '.probe', '1');
            localStorage.removeItem(ROWS_KEY + '.probe');
            return true;
        } catch (error) {
            return false;
        }
    })();

    function readJson(key, fallback) {
        if (!storageOk) return fallback;
        try {
            var raw = localStorage.getItem(key);
            if (!raw) return fallback;
            var parsed = JSON.parse(raw);
            return parsed == null ? fallback : parsed;
        } catch (error) {
            return fallback;
        }
    }

    function save() {
        if (!storageOk) return;
        try {
            localStorage.setItem(ROWS_KEY, JSON.stringify(state.rows));
            localStorage.setItem(ENT_KEY, JSON.stringify(state.entities));
        } catch (error) {
            storageOk = false;
        }
    }

    var el = {};
    ['fact', 'entities', 'new-entity', 'add-entity', 'export-btn', 'import-btn', 'import-file', 'import-confirm', 'import-yes', 'import-no', 'import-status', 'backup-note',
        'home-view', 'entity-view', 'entity-title', 'entity-summary', 'entity-caption', 'entity-net', 'form', 'f-desc', 'f-party', 'f-amount', 'f-date', 'f-due', 'f-paid',
        'due-wrap', 'paid-wrap', 'submit-btn', 'cancel-btn', 'error', 'entity-list', 'entity-report', 'report-list', 'report-head', 'f-entity', 'f-repeat',
        'panel-summary', 'panel-report', 'panel-filter', 'panel-list', 'add-in', 'add-out'
    ].forEach(function (id) {
        el[id] = document.getElementById(id);
    });

    el.homeView = el['home-view'];
    el.entityView = el['entity-view'];
    el.entityTitle = el['entity-title'];
    el.entitySummary = el['entity-summary'];
    el.entityCaption = el['entity-caption'];
    el.entityList = el['entity-list'];
    el.entityReport = el['entity-report'];
    el.reportList = el['report-list'];
    el.reportHead = el['report-head'];
    el.entityNet = el['entity-net'];
    el.panels = { summary: el['panel-summary'], report: el['panel-report'], filter: el['panel-filter'], list: el['panel-list'] };
    el.submitBtn = el['submit-btn'];
    el.cancelBtn = el['cancel-btn'];
    el.backupNote = el['backup-note'];
    el.importConfirm = el['import-confirm'];
    el.importStatus = el['import-status'];
    el.intro = document.getElementById('intro');
    el.dueWrap = el['due-wrap'];
    el.paidWrap = el['paid-wrap'];

    function entityOf(row) {
        var name = String(row.entity || '').trim();
        return name || NO_ENTITY;
    }

    function entityNames() {
        var names = BASE.slice();
        var seen = {};
        names.forEach(function (name) { seen[name] = true; });
        state.entities.forEach(function (name) {
            if (!seen[name]) { names.push(name); seen[name] = true; }
        });
        state.rows.forEach(function (row) {
            var name = entityOf(row);
            if (!seen[name]) { names.push(name); seen[name] = true; }
        });
        return names;
    }

    function rowsOf(name) {
        return state.rows.filter(function (row) { return entityOf(row) === name; });
    }

    function currentEntity() {
        var match = location.hash.match(/^#\/e\/(.+)$/);
        return match ? decodeURIComponent(match[1]) : null;
    }

    function badgeClass(key) {
        if (key === 'late' || key === 'partial-late') return 'is-late';
        if (key === 'paid') return 'is-paid';
        if (key === 'pay') return 'is-pay';
        return '';
    }

    function statHtml(label, value, tone) {
        return '<div class="wm-stat ' + (tone || '') + '"><span class="wm-stat-label">' + esc(label) + '</span><span class="wm-stat-value wm-num">' + esc(value) + '</span></div>';
    }

    function itemHtml(row, info, confirming) {
        var repeatLabel = { week: 'متكرر كل أسبوع', month: 'متكرر كل شهر', year: 'متكرر كل سنة' }[row.repeat] || '';
        var meta = [row.party, row.cat, repeatLabel,
            row.date ? 'الحركة ' + fmtDate(row.date) : '',
            row.due ? 'الاستحقاق ' + fmtDate(row.due) : ''].filter(Boolean).join(' · ');
        var actions = confirming
            ? '<button type="button" class="file-button is-compact" data-variant="secondary" data-del="' + esc(row.id) + '">احذف نهائي</button>' +
              '<button type="button" class="file-button is-compact" data-variant="secondary" data-cancel-del="1">إلغاء</button>'
            : '<button type="button" class="file-button is-compact" data-variant="secondary" data-edit="' + esc(row.id) + '">تعديل</button>' +
              '<button type="button" class="file-button is-compact" data-variant="secondary" data-ask-del="' + esc(row.id) + '">حذف</button>';
        return '<li class="wm-item">' +
            '<div class="wm-item-top"><p class="wm-item-title">' + esc(row.desc) + '</p>' +
            '<span class="wm-item-amount wm-num">' + esc(money(row.amount)) + '</span></div>' +
            '<p class="wm-item-meta">' + esc(meta) + '</p>' +
            '<div class="wm-item-foot">' +
            '<span class="wm-badge ' + badgeClass(info.status.key) + '">' + esc(info.status.label) + '</span>' +
            (row.pay ? '' : '<span class="wm-item-remaining">المتبقي <bdi class="wm-num">' + esc(money(info.left)) + '</bdi></span>') +
            '<div class="wm-item-actions">' + actions + '</div>' +
            '</div></li>';
    }

    function renderHome() {
        var today = todayISO();
        var overall = compute(state.rows, today).totals;
        el.fact.textContent = (overall.net >= 0 ? 'ليّا ' : 'عليّا ') + amount(Math.abs(overall.net)) + ' ج.م';

        el.entities.innerHTML = entityNames().map(function (name) {
            var rows = rowsOf(name);
            var totals = compute(rows, today).totals;
            var side = rows.length === 0 ? 'مفيش بنود' : totals.net >= 0 ? 'ليّا' : 'عليّا';
            var sub = rows.length === 0
                ? 'مفيش بنود'
                : side + ' · ' + rows.length + ' ' + countLabel(rows.length, 'بند', 'بنود') + (totals.late > 0 ? ' · متأخر ' + amount(totals.late) : '');
            var value = rows.length === 0 ? '0 ج.م' : money(Math.abs(totals.net));
            return '<a class="wm-entity" href="#/e/' + encodeURIComponent(name) + '">' +
                '<span class="wm-entity-name">' + esc(name) + '</span>' +
                '<span class="wm-entity-net wm-num' + (rows.length && totals.net < 0 ? ' is-out' : '') + '">' + esc(value) + '</span>' +
                '<span class="wm-entity-sub">' + esc(sub) + '</span></a>';
        }).join('');

        el.intro.textContent = 'اختار الجهة تشوف اللي ليّا واللي عليّا فيها. الأرقام بالجنيه المصري.';
        el.homeView.hidden = false;
        el.entityView.hidden = true;
    }

    function renderEntity(name) {
        var today = todayISO();
        var rows = rowsOf(name);
        var result = compute(rows, today);
        var totals = result.totals;
        var netLabel = totals.net >= 0 ? 'ليّا' : 'عليّا';

        el.fact.textContent = netLabel + ' ' + amount(Math.abs(totals.net)) + ' ج.م';
        el.entityTitle.textContent = name;
        el.entityNet.textContent = netLabel + ' ' + money(Math.abs(totals.net));
        el.entityNet.className = 'wm-headline-net' + (totals.net >= 0 ? '' : ' is-out');
        el.entitySummary.innerHTML = statHtml('إجمالي ليا', money(totals.inDue)) +
            statHtml('إجمالي عليّا', money(totals.outDue)) +
            statHtml('الصافي ' + netLabel, money(Math.abs(totals.net))) +
            statHtml('المتأخر', money(totals.late), totals.late > 0 ? 'is-late' : '');
        el.entityCaption.textContent = rows.length + ' ' + countLabel(rows.length, 'بند', 'بنود') + ' · المتأخر ' +
            totals.overdueCount + ' ' + countLabel(totals.overdueCount, 'بند', 'بنود') + ' · الدفعات بتتخصم من أقدم بند أولًا.';

        var visible = rows.filter(function (row) {
            if (state.filter === 'late') return !row.pay && result.info[row.id] && result.info[row.id].left > 0 && Boolean(row.due) && row.due < today;
            if (state.filter === 'in' || state.filter === 'out') return row.kind === state.filter;
            return true;
        }).sort(byDue);

        if (!rows.length) {
            el.entityList.innerHTML = '<p class="wm-empty">مفيش بنود في الجهة دي. اضغط «إضافة بند» تبدأ.</p>';
        } else if (!visible.length) {
            el.entityList.innerHTML = '<p class="wm-empty">مفيش بنود في الفلتر ده.</p>';
        } else {
            el.entityList.innerHTML = '<ul class="wm-list">' + visible.map(function (row) {
                return itemHtml(row, result.info[row.id] || { left: 0, status: { key: 'open', label: 'مستحق' } }, state.confirmId === row.id);
            }).join('') + '</ul>';
        }

        var groups = {};
        rows.forEach(function (row) {
            if (row.pay) return;
            var key = String(row.cat || '').trim() || 'بدون تصنيف';
            if (!groups[key]) groups[key] = { total: 0, left: 0, count: 0 };
            groups[key].total += row.amount;
            groups[key].left += result.info[row.id] ? result.info[row.id].left : 0;
            groups[key].count += 1;
        });
        var list = Object.keys(groups).map(function (key) { return [key, groups[key]]; });
        list.sort(function (a, b) { return b[1].total - a[1].total; });
        el.reportList.innerHTML = list.length
            ? list.map(function (group) {
                return '<li class="wm-item"><div class="wm-item-top"><p class="wm-item-title">' + esc(group[0]) + '</p>' +
                    '<span class="wm-item-amount wm-num">' + esc(money(group[1].total)) + '</span></div>' +
                    '<p class="wm-item-meta">' + group[1].count + ' ' + countLabel(group[1].count, 'بند', 'بنود') +
                    ' · المتبقي <bdi class="wm-num">' + esc(money(group[1].left)) + '</bdi></p></li>';
            }).join('')
            : '<li class="wm-empty" style="list-style:none">مفيش بنود تتجمّع.</li>';
        var sumIn = 0, sumOut = 0;
        rows.forEach(function (row) { if (row.pay) return; if (row.kind === 'in') sumIn += row.amount; else sumOut += row.amount; });
        var paidIn = sumIn - totals.inDue;
        var paidOut = sumOut - totals.outDue;
        el.reportHead.innerHTML = '<p class="wm-report-total">إجمالي المستحقات <bdi class="wm-num">' + esc(money(sumIn)) + '</bdi></p>' +
            '<p class="wm-report-sub">اتحصّل <bdi class="wm-num">' + esc(money(paidIn)) + '</bdi> · المتبقي <bdi class="wm-num">' + esc(money(totals.inDue)) + '</bdi>' +
            (sumOut ? ' · عليّا <bdi class="wm-num">' + esc(money(totals.outDue)) + '</bdi>' : '') + '</p>' +
            (totals.late > 0 ? '<p class="wm-report-sub is-late">متأخر <bdi class="wm-num">' + esc(money(totals.late)) + '</bdi></p>' : '');
        Object.keys(el.panels).forEach(function (key) {
            el.panels[key].hidden = state.panel !== key;
        });
        document.querySelectorAll('.wm-tab').forEach(function (button) {
            button.setAttribute('aria-pressed', button.getAttribute('data-panel') === state.panel ? 'true' : 'false');
        });

        el.form.hidden = !state.formOpen;
        if (state.formOpen) { fillEntitySelect(el['f-entity'].value || name); syncFormVisibility(); }
        el.intro.textContent = 'سجّل وارد أو مصروف، والباقي في التابات تحت.';
        el.homeView.hidden = true;
        el.entityView.hidden = false;
    }

    function render() {
        var name = currentEntity();
        if (name) renderEntity(name);
        else renderHome();
        syncChips();
    }

    function syncChips() {
        document.querySelectorAll('.file-choice-row[data-group]').forEach(function (group) {
            var name = group.getAttribute('data-group');
            group.querySelectorAll('button[data-value]').forEach(function (button) {
                var value = button.getAttribute('data-value');
                var active;
                if (name === 'kind') active = state.draft.kind === value;
                else if (name === 'rowType') active = state.draft.rowType === value;
                else if (name === 'cat') active = state.draft.cat === value;
                else active = state.filter === value;
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
        });
    }

    function syncFormVisibility() {
        var isPay = state.draft.rowType === 'pay';
        el.dueWrap.hidden = isPay;
        el.paidWrap.hidden = isPay;
        el.submitBtn.textContent = state.editingId ? 'حفظ التعديل' : (state.draft.kind === 'in' ? 'أضف الوارد' : 'أضف المصروف');
    }

    function lastParty(name) {
        var rows = rowsOf(name);
        return rows.length ? rows[rows.length - 1].party : '';
    }

    function fillEntitySelect(current) {
        var names = entityNames();
        if (current && names.indexOf(current) < 0) names.push(current);
        el['f-entity'].innerHTML = names.map(function (item) {
            return '<option value="' + esc(item) + '">' + esc(item) + '</option>';
        }).join('');
        if (current) el['f-entity'].value = current;
    }

    function resetForm(name) {
        state.editingId = null;
        state.draft = { kind: 'in', rowType: 'item', cat: 'أخرى' };
        el['f-desc'].value = '';
        el['f-party'].value = '';
        el['f-party'].placeholder = lastParty(name) || 'شركة أو شخص';
        el['f-amount'].value = '';
        el['f-date'].value = '';
        el['f-due'].value = '';
        el['f-paid'].value = '';
        el['f-repeat'].value = '';
        el.error.textContent = '';
        fillEntitySelect(name);
        syncChips();
        syncFormVisibility();
    }

    function openForm(kind) {
        var name = currentEntity();
        resetForm(name);
        if (kind) state.draft.kind = kind;
        state.formOpen = true;
        syncChips();
        syncFormVisibility();
        render();
        el['f-desc'].focus();
    }

    function closeForm() {
        state.formOpen = false;
        state.editingId = null;
        render();
    }

    function submitForm(event) {
        event.preventDefault();
        var name = currentEntity();
        if (!name) return;
        var value = toNumber(el['f-amount'].value);
        if (!el['f-desc'].value.trim()) { el.error.textContent = 'اكتب البيان الأول.'; return; }
        if (!(value > 0)) { el.error.textContent = 'المبلغ لازم يكون رقم أكبر من صفر.'; return; }
        var paid = state.draft.rowType === 'pay' || !el['f-paid'].value.trim() ? 0 : toNumber(el['f-paid'].value);
        if (Number.isNaN(paid) || paid < 0) { el.error.textContent = 'المدفوع لازم يكون رقم صفر أو أكبر.'; return; }
        if (state.draft.rowType === 'item' && paid > value) { el.error.textContent = 'المدفوع أكبر من المبلغ.'; return; }

        var row = {
            id: state.editingId || 'r' + Date.now().toString(36),
            desc: el['f-desc'].value.trim(),
            party: el['f-party'].value.trim() || lastParty(name) || '',
            kind: state.draft.kind,
            pay: state.draft.rowType === 'pay',
            entity: (el['f-entity'].value || name) === NO_ENTITY ? '' : (el['f-entity'].value || name),
            repeat: el['f-repeat'].value || '',
            amount: value,
            paid: paid,
            date: el['f-date'].value,
            due: state.draft.rowType === 'pay' ? '' : el['f-due'].value,
            cat: state.draft.cat
        };

        if (state.editingId) {
            state.rows = state.rows.map(function (item) { return item.id === state.editingId ? row : item; });
        } else {
            state.rows = state.rows.concat([row]);
        }
        save();
        state.formOpen = false;
        state.editingId = null;
        state.panel = 'list';
        resetForm(name);
        render();
    }

    function editRow(id) {
        var row = state.rows.filter(function (item) { return item.id === id; })[0];
        if (!row) return;
        state.editingId = id;
        state.confirmId = null;
        state.formOpen = true;
        state.panel = 'list';
        state.draft = { kind: row.kind, rowType: row.pay ? 'pay' : 'item', cat: row.cat };
        el['f-desc'].value = row.desc;
        el['f-party'].value = row.party || '';
        el['f-amount'].value = String(row.amount);
        el['f-date'].value = row.date || '';
        el['f-due'].value = row.due || '';
        el['f-paid'].value = row.paid ? String(row.paid) : '';
        fillEntitySelect(entityOf(row));
        el['f-repeat'].value = row.repeat || '';
        el.error.textContent = '';
        render();
        el.form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function deleteRow(id) {
        state.rows = state.rows.filter(function (row) { return row.id !== id; });
        state.confirmId = null;
        if (state.editingId === id) { state.editingId = null; state.formOpen = false; }
        save();
        render();
    }

    document.addEventListener('click', function (event) {
        var target = event.target.closest('[data-edit],[data-ask-del],[data-del],[data-cancel-del]');
        if (!target) return;
        if (target.hasAttribute('data-edit')) editRow(target.getAttribute('data-edit'));
        else if (target.hasAttribute('data-ask-del')) { state.confirmId = target.getAttribute('data-ask-del'); render(); }
        else if (target.hasAttribute('data-del')) deleteRow(target.getAttribute('data-del'));
        else { state.confirmId = null; render(); }
    });

    document.querySelectorAll('.file-choice-row[data-group]').forEach(function (group) {
        var name = group.getAttribute('data-group');
        group.addEventListener('click', function (event) {
            var button = event.target.closest('button[data-value]');
            if (!button) return;
            var value = button.getAttribute('data-value');
            if (name === 'filter') state.filter = value;
            else if (name === 'kind') state.draft.kind = value;
            else if (name === 'rowType') state.draft.rowType = value;
            else if (name === 'cat') state.draft.cat = value;
            syncChips();
            syncFormVisibility();
            render();
        });
    });

    el.form.addEventListener('submit', submitForm);
    el.cancelBtn = el['cancel-btn'];
    el['cancel-btn'].addEventListener('click', closeForm);
    document.querySelectorAll('.wm-tab').forEach(function (button) {
        button.addEventListener('click', function () {
            var key = button.getAttribute('data-panel');
            state.panel = state.panel === key ? null : key;
            render();
        });
    });

    el['add-in'].addEventListener('click', function () { openForm('in'); });
    el['add-out'].addEventListener('click', function () { openForm('out'); });

    el['add-entity'].addEventListener('click', function () {
        var name = el['new-entity'].value.trim();
        if (!name) return;
        if (entityNames().indexOf(name) === -1) {
            state.entities = state.entities.concat([name]);
            save();
        }
        el['new-entity'].value = '';
        location.hash = '#/e/' + encodeURIComponent(name);
    });

    el['export-btn'].addEventListener('click', function () {
        var blob = new Blob([JSON.stringify({ savedAt: new Date().toISOString(), currency: 'EGP', rows: state.rows, entities: state.entities }, null, 2)], { type: 'application/json' });
        var link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'wared-masrouf-' + todayISO() + '.json';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () { URL.revokeObjectURL(link.href); }, 2000);
        el['backup-note'].textContent = 'الملف نزل على جهازك. احتفظ بيه لو هتفتح من جهاز تاني.';
    });

    el['import-btn'].addEventListener('click', function () {
        el['import-file'].click();
    });

    el['import-file'].addEventListener('change', function (event) {
        var file = event.target.files && event.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
            try {
                var parsed = JSON.parse(String(reader.result));
                var rows = Array.isArray(parsed) ? parsed : parsed && parsed.rows;
                if (!Array.isArray(rows) || !rows.length) throw new Error('empty');
                var clean = rows.filter(function (row) { return row && typeof row.id === 'string' && typeof row.desc === 'string' && Number.isFinite(Number(row.amount)); });
                if (!clean.length) throw new Error('empty');
                state.pendingImport = {
                    rows: clean.map(function (row) {
                        return {
                            id: String(row.id), desc: String(row.desc), party: String(row.party || ''), kind: row.kind === 'out' ? 'out' : 'in',
                            pay: Boolean(row.pay), entity: String(row.entity || ''), amount: Number(row.amount) || 0,
                            paid: Number(row.paid) || 0, date: String(row.date || ''), due: String(row.due || ''), cat: String(row.cat || 'أخرى')
                        };
                    }),
                    entities: Array.isArray(parsed && parsed.entities) ? parsed.entities.filter(function (name) { return typeof name === 'string'; }) : []
                };
                el['import-status'].textContent = 'الملف فيه ' + state.pendingImport.rows.length + ' بند، وهيستبدل البنود الحالية (' + state.rows.length + ').';
                el['import-confirm'].hidden = false;
                el['backup-note'].textContent = 'راجع العدد وبعدين اضغط «أكمل الاسترجاع».';
            } catch (error) {
                el['import-status'].textContent = 'الملف مش مقروء. اختار ملف النسخة اللي نزّلته من الصفحة.';
                el['import-confirm'].hidden = false;
            }
            event.target.value = '';
        };
        reader.readAsText(file);
    });

    el['import-yes'].addEventListener('click', function () {
        if (!state.pendingImport) return;
        state.rows = state.pendingImport.rows;
        if (state.pendingImport.entities.length) {
            state.entities = state.entities.concat(state.pendingImport.entities.filter(function (name) {
                return entityNames().indexOf(name) === -1;
            }));
        }
        state.pendingImport = null;
        state.editingId = null;
        state.formOpen = false;
        save();
        el['import-confirm'].hidden = true;
        el['import-status'].textContent = '';
        el['backup-note'].textContent = 'اترجعت ' + state.rows.length + ' بند من الملف.';
        render();
    });

    el['import-no'].addEventListener('click', function () {
        state.pendingImport = null;
        el['import-confirm'].hidden = true;
        el['import-status'].textContent = '';
        el['backup-note'].textContent = 'الاسترجاع اتلغى، والبنود زي ما هي.';
    });

    var catGroup = document.querySelector('.file-choice-row[data-group="cat"]');
    catGroup.innerHTML = CATS.map(function (cat) {
        return '<button type="button" class="file-button is-compact" data-variant="secondary" data-value="' + esc(cat) + '" aria-pressed="false">' + esc(cat) + '</button>';
    }).join('');

    window.addEventListener('hashchange', function () {
        state.formOpen = false;
        state.editingId = null;
        state.filter = 'all';
        state.panel = null;
        state.confirmId = null;
        render();
    });

    var storedRows = readJson(ROWS_KEY, []);
    state.rows = Array.isArray(storedRows) ? storedRows.filter(function (row) { return row && typeof row.id === 'string' && typeof row.desc === 'string'; }) : [];
    var storedEntities = readJson(ENT_KEY, []);
    state.entities = Array.isArray(storedEntities) ? storedEntities.filter(function (name) { return typeof name === 'string'; }) : [];

    var seed = window.WM_SEED;
    var seedDone = storageOk ? localStorage.getItem(SEED_KEY) : null;
    if (seed && seedDone !== 'v1') {
        var haveId = {}, haveSig = {};
        state.rows.forEach(function (row) { haveId[row.id] = 1; haveSig[(row.desc || '') + '|' + row.amount] = 1; });
        (seed.rows || []).forEach(function (row) {
            var sig = (row.desc || '') + '|' + row.amount;
            if (haveId[row.id] || haveSig[sig]) return;
            state.rows.push(row);
            haveId[row.id] = 1;
            haveSig[sig] = 1;
        });
        (seed.entities || []).forEach(function (name) { if (state.entities.indexOf(name) < 0) state.entities.push(name); });
        if (storageOk) { try { localStorage.setItem(SEED_KEY, 'v1'); } catch (error) { /* ignore */ } }
        save();
    }

    if (currentEntity()) {
        try { history.replaceState(null, '', location.pathname + location.search); }
        catch (error) { location.hash = ''; }
    }

    render();
})();

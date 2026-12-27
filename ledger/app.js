(function () {
    'use strict';

    var KEY = 'wared-masrouf.v1';
    var PARTY = 'شركة التدريب';
    var CATS = ['محاضرات', 'راتب', 'إعلانات', 'شهادات', 'زووم', 'برنامج', 'أخرى'];

    var DEFAULT_ROWS = [
        { id: 'd1', desc: 'تحويل حساب قديم + إعلانات حتى 1 ديسمبر', party: PARTY, kind: 'in', entity: 'وينرز', amount: 13826, paid: 0, date: '2026-11-30', due: '2026-11-30', cat: 'أخرى' },
        { id: 'd2', desc: 'حساب زووم شهرين (1,225 × 2)', party: PARTY, kind: 'in', entity: 'وينرز', amount: 2450, paid: 0, date: '2026-11-30', due: '2026-11-30', cat: 'زووم' },
        { id: 'd3', desc: '8 محاضرات جديدة (8 × 2,000)', party: PARTY, kind: 'in', entity: 'وينرز', amount: 16000, paid: 0, date: '2026-11-30', due: '2026-11-30', cat: 'محاضرات' },
        { id: 'd4', desc: '2 محاضرة قديمة (2 × 1,500)', party: PARTY, kind: 'in', entity: 'وينرز', amount: 3000, paid: 0, date: '2026-11-30', due: '2026-11-30', cat: 'محاضرات' },
        { id: 'd5', desc: 'راتب شهر 10 وشهر 11 (7,500 × 2)', party: PARTY, kind: 'in', entity: 'وينرز', amount: 15000, paid: 0, date: '2026-11-30', due: '2026-11-30', cat: 'راتب' },
        { id: 'd6', desc: 'مدفوع من الحساب القديم (30,000 + 5,000)', party: PARTY, kind: 'in', pay: true, entity: '', amount: 35000, paid: 0, date: '', due: '', cat: 'أخرى' },
        { id: 'd7', desc: 'إعلانات + ضريبة', party: PARTY, kind: 'in', entity: 'وينرز', amount: 6750, paid: 0, date: '2026-12-25', due: '2026-12-25', cat: 'إعلانات' },
        { id: 'd8', desc: '3 محاضرات (3 × 2,000)', party: PARTY, kind: 'in', entity: 'وينرز', amount: 6000, paid: 0, date: '2026-12-25', due: '2026-12-25', cat: 'محاضرات' },
        { id: 'd9', desc: 'الشهادات', party: PARTY, kind: 'in', entity: 'وينرز', amount: 3600, paid: 0, date: '2026-12-25', due: '2026-12-25', cat: 'شهادات' },
        { id: 'd10', desc: 'راتب شهر 12', party: PARTY, kind: 'in', entity: 'وينرز', amount: 10000, paid: 0, date: '2026-12-25', due: '2026-12-25', cat: 'راتب' },
        { id: 'd11', desc: 'زووم', party: PARTY, kind: 'in', entity: 'وينرز', amount: 1225, paid: 0, date: '2026-12-25', due: '2026-12-25', cat: 'زووم' }
    ];

    var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    var nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

    function amount(value) {
        return nf.format(Math.round(value * 100) / 100);
    }
    function money(value) {
        return amount(value) + ' ج.م';
    }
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
    function countLabel(count, singular, plural) {
        return count >= 3 && count <= 10 ? plural : singular;
    }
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
        filter: 'all',
        reportBy: 'cat',
        editingId: null,
        confirmId: null,
        draft: { kind: 'in', rowType: 'item', cat: 'أخرى', entity: '' }
    };

    var storageOk = (function () {
        try {
            localStorage.setItem(KEY + '.probe', '1');
            localStorage.removeItem(KEY + '.probe');
            return true;
        } catch (error) {
            return false;
        }
    })();

    function load() {
        if (!storageOk) return [];
        try {
            var raw = localStorage.getItem(KEY);
            if (!raw) return [];
            var parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed.filter(function (row) { return row && typeof row.id === 'string' && typeof row.desc === 'string'; });
        } catch (error) {
            return [];
        }
    }

    function save() {
        if (!storageOk) return;
        try {
            localStorage.setItem(KEY, JSON.stringify(state.rows));
        } catch (error) {
            storageOk = false;
        }
    }

    var el = {
        fact: document.getElementById('fact'),
        summary: document.getElementById('summary'),
        summaryCaption: document.getElementById('summary-caption'),
        statementNote: document.getElementById('statement-note'),
        listHeading: document.getElementById('list-heading'),
        listWrap: document.getElementById('list-wrap'),
        storage: document.getElementById('storage'),
        report: document.getElementById('report'),
        form: document.getElementById('form'),
        desc: document.getElementById('f-desc'),
        party: document.getElementById('f-party'),
        amount: document.getElementById('f-amount'),
        entity: document.getElementById('f-entity'),
        date: document.getElementById('f-date'),
        due: document.getElementById('f-due'),
        paid: document.getElementById('f-paid'),
        dueWrap: document.getElementById('due-wrap'),
        paidWrap: document.getElementById('paid-wrap'),
        submit: document.getElementById('submit-btn'),
        cancel: document.getElementById('cancel-btn'),
        error: document.getElementById('error'),
        backupNote: document.getElementById('backup-note')
    };

    function lastParty() {
        return state.rows.length ? state.rows[state.rows.length - 1].party : '';
    }

    function renderSummary(totals, count) {
        var netLabel = totals.net >= 0 ? 'ليّا' : 'عليّا';
        el.fact.textContent = netLabel + ' ' + amount(Math.abs(totals.net)) + ' ج.م';
        var stats = [
            { label: 'إجمالي ليا', value: money(totals.inDue), tone: '' },
            { label: 'إجمالي عليّا', value: money(totals.outDue), tone: '' },
            { label: 'الصافي ' + netLabel, value: money(Math.abs(totals.net)), tone: '' },
            { label: 'المتأخر', value: money(totals.late), tone: totals.late > 0 ? 'is-late' : '' }
        ];
        el.summary.innerHTML = stats.map(function (stat) {
            return '<div class="wm-stat ' + stat.tone + '"><span class="wm-stat-label">' + esc(stat.label) + '</span><span class="wm-stat-value wm-num">' + esc(stat.value) + '</span></div>';
        }).join('');
        el.summaryCaption.textContent = count + ' ' + countLabel(count, 'بند', 'بنود') + ' مسجّل. الصافي = اللي ليا ناقص اللي عليّا. الدفعات بتتخصم من أقدم بند أولًا، والمتأخر = ' + totals.overdueCount + ' ' + countLabel(totals.overdueCount, 'بند', 'بنود') + ' فات استحقاقه ولسه متدفعش.';
    }

    function itemHtml(row, info, confirming) {
        var meta = [row.entity, row.party, row.cat,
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

    function badgeClass(key) {
        if (key === 'late' || key === 'partial-late') return 'is-late';
        if (key === 'paid') return 'is-paid';
        if (key === 'pay') return 'is-pay';
        return '';
    }

    function renderList(today, info) {
        var rows = state.rows.filter(function (row) {
            if (state.filter === 'late') return !row.pay && info[row.id] && info[row.id].left > 0 && Boolean(row.due) && row.due < today;
            if (state.filter === 'in' || state.filter === 'out') return row.kind === state.filter;
            return true;
        }).sort(byDue);

        el.listHeading.textContent = 'البنود (' + rows.length + ')';

        if (rows.length === 0 && state.rows.length === 0) {
            el.listWrap.innerHTML = '<div class="wm-empty-state">' +
                '<p class="wm-empty">لسه مفيش بنود. أضف بند من الفورم فوق، أو ابدأ بكشف شركة التدريب.</p>' +
                '<button type="button" class="file-button" data-variant="primary" id="load-statement">حمّل بيانات كشف شركة التدريب</button>' +
                '<p class="file-caption">كشف شركة التدريب: الحساب القديم (شهر 10 وشهر 11) والفترة من 1 لـ 25 ديسمبر، والدفعة اللي اتدفعت منه.</p>' +
                '</div>';
            var button = document.getElementById('load-statement');
            if (button) button.addEventListener('click', loadStatement);
            return;
        }

        if (rows.length === 0) {
            el.listWrap.innerHTML = '<p class="wm-empty">مفيش بنود في الفلتر ده.</p>';
            return;
        }

        el.listWrap.innerHTML = '<ul class="wm-list">' + rows.map(function (row) {
            return itemHtml(row, info[row.id] || { left: 0, status: { key: 'open', label: 'مستحق' } }, state.confirmId === row.id);
        }).join('') + '</ul>';
    }

    function renderReport(info) {
        var map = {};
        state.rows.forEach(function (row) {
            if (row.pay) return;
            var raw = state.reportBy === 'cat' ? row.cat : row.entity;
            var key = String(raw || '').trim() || (state.reportBy === 'cat' ? 'بدون تصنيف' : 'بدون جهة');
            if (!map[key]) map[key] = { total: 0, left: 0, count: 0 };
            map[key].total += row.amount;
            map[key].left += info[row.id] ? info[row.id].left : 0;
            map[key].count += 1;
        });
        var groups = Object.keys(map).map(function (key) { return [key, map[key]]; });
        groups.sort(function (a, b) { return b[1].total - a[1].total || b[1].left - a[1].left; });

        if (!groups.length) {
            el.report.innerHTML = '<li class="wm-empty" style="list-style:none">مفيش بنود تتجمّع.</li>';
            return;
        }
        el.report.innerHTML = groups.map(function (group) {
            return '<li class="wm-item"><div class="wm-item-top"><p class="wm-item-title">' + esc(group[0]) + '</p>' +
                '<span class="wm-item-amount wm-num">' + esc(money(group[1].total)) + '</span></div>' +
                '<p class="wm-item-meta">' + group[1].count + ' ' + countLabel(group[1].count, 'بند', 'بنود') +
                ' · المتبقي <bdi class="wm-num">' + esc(money(group[1].left)) + '</bdi></p></li>';
        }).join('');
    }

    function render() {
        var today = todayISO();
        var result = compute(state.rows, today);
        renderSummary(result.totals, state.rows.length);
        el.statementNote.hidden = !state.rows.some(function (row) { return row.id.indexOf('d') === 0; });
        renderList(today, result.info);
        renderReport(result.info);
        el.storage.textContent = storageOk
            ? 'البنود محفوظة في المتصفح على الجهاز ده، وبتفضل بعد القفل والتحديث.'
            : 'المتصفح ده مش بيسمح بالحفظ (تصفح خاص مثلًا)، فالبنود هتضيع لما تقفل الصفحة.';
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
                else if (name === 'entity') active = state.draft.entity === value;
                else if (name === 'filter') active = state.filter === value;
                else active = state.reportBy === value;
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
        });
    }

    function syncFormVisibility() {
        var isPay = state.draft.rowType === 'pay';
        el.dueWrap.hidden = isPay;
        el.paidWrap.hidden = isPay;
        el.submit.textContent = state.editingId ? 'حفظ التعديل' : 'أضف البند';
        el.cancel.hidden = !state.editingId;
    }

    function resetForm(party) {
        state.editingId = null;
        state.draft = { kind: 'in', rowType: 'item', cat: 'أخرى', entity: '' };
        el.desc.value = '';
        el.party.value = party || '';
        el.amount.value = '';
        el.entity.value = '';
        el.date.value = '';
        el.due.value = '';
        el.paid.value = '';
        el.error.textContent = '';
        syncChips();
        syncFormVisibility();
    }

    function loadStatement() {
        var existing = {};
        state.rows.forEach(function (row) { existing[row.id] = true; });
        var added = DEFAULT_ROWS.filter(function (row) { return !existing[row.id]; });
        if (!added.length) return;
        state.rows = state.rows.concat(added.map(function (row) { return Object.assign({}, row); }));
        save();
        render();
    }

    function submitForm(event) {
        event.preventDefault();
        var value = toNumber(el.amount.value);
        if (!el.desc.value.trim()) { el.error.textContent = 'اكتب البيان الأول.'; return; }
        if (!(value > 0)) { el.error.textContent = 'المبلغ لازم يكون رقم أكبر من صفر.'; return; }
        var paid = state.draft.rowType === 'pay' || !el.paid.value.trim() ? 0 : toNumber(el.paid.value);
        if (Number.isNaN(paid) || paid < 0) { el.error.textContent = 'المدفوع لازم يكون رقم صفر أو أكبر.'; return; }
        if (state.draft.rowType === 'item' && paid > value) { el.error.textContent = 'المدفوع أكبر من المبلغ.'; return; }

        var row = {
            id: state.editingId || 'r' + Date.now().toString(36),
            desc: el.desc.value.trim(),
            party: el.party.value.trim() || lastParty() || 'بدون طرف',
            kind: state.draft.kind,
            pay: state.draft.rowType === 'pay',
            entity: el.entity.value.trim(),
            amount: value,
            paid: paid,
            date: el.date.value,
            due: state.draft.rowType === 'pay' ? '' : el.due.value,
            cat: state.draft.cat
        };

        if (state.editingId) {
            state.rows = state.rows.map(function (item) { return item.id === state.editingId ? row : item; });
        } else {
            state.rows = state.rows.concat([row]);
        }
        save();
        resetForm(row.party);
        render();
    }

    function editRow(id) {
        var row = state.rows.filter(function (item) { return item.id === id; })[0];
        if (!row) return;
        state.editingId = id;
        state.confirmId = null;
        state.draft = { kind: row.kind, rowType: row.pay ? 'pay' : 'item', cat: row.cat, entity: row.entity || '' };
        el.desc.value = row.desc;
        el.party.value = row.party;
        el.amount.value = String(row.amount);
        el.entity.value = row.entity || '';
        el.date.value = row.date || '';
        el.due.value = row.due || '';
        el.paid.value = row.paid ? String(row.paid) : '';
        el.error.textContent = '';
        syncChips();
        syncFormVisibility();
        el.form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function deleteRow(id) {
        state.rows = state.rows.filter(function (row) { return row.id !== id; });
        state.confirmId = null;
        if (state.editingId === id) resetForm('');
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
            else if (name === 'reportBy') state.reportBy = value;
            else if (name === 'kind') state.draft.kind = value;
            else if (name === 'rowType') state.draft.rowType = value;
            else if (name === 'cat') state.draft.cat = value;
            else if (name === 'entity') { state.draft.entity = value; el.entity.value = value; }
            syncChips();
            syncFormVisibility();
            render();
        });
    });

    el.entity.addEventListener('input', function () {
        state.draft.entity = el.entity.value;
        syncChips();
    });

    el.form.addEventListener('submit', submitForm);
    el.cancel.addEventListener('click', function () { resetForm(''); render(); });

    document.getElementById('export-btn').addEventListener('click', function () {
        var blob = new Blob([JSON.stringify({ savedAt: new Date().toISOString(), currency: 'EGP', rows: state.rows }, null, 2)], { type: 'application/json' });
        var link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'wared-masrouf-' + todayISO() + '.json';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () { URL.revokeObjectURL(link.href); }, 2000);
        el.backupNote.textContent = 'الملف نزل على جهازك. احتفظ بيه لو هتفتح من جهاز تاني.';
    });

    document.getElementById('import-btn').addEventListener('click', function () {
        document.getElementById('import-file').click();
    });

    document.getElementById('import-file').addEventListener('change', function (event) {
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
                if (!window.confirm('هيستبدل البنود الحالية بـ ' + clean.length + ' بند من الملف. نكمل؟')) return;
                state.rows = clean.map(function (row) {
                    return {
                        id: String(row.id), desc: String(row.desc), party: String(row.party || ''), kind: row.kind === 'out' ? 'out' : 'in',
                        pay: Boolean(row.pay), entity: String(row.entity || ''), amount: Number(row.amount) || 0,
                        paid: Number(row.paid) || 0, date: String(row.date || ''), due: String(row.due || ''), cat: String(row.cat || 'أخرى')
                    };
                });
                save();
                render();
                el.backupNote.textContent = 'اترجعت ' + state.rows.length + ' بند من الملف.';
            } catch (error) {
                el.backupNote.textContent = 'الملف مش مقروء. اختار ملف النسخة اللي نزّلته من الصفحة.';
            }
            event.target.value = '';
        };
        reader.readAsText(file);
    });

    var catGroup = document.querySelector('.file-choice-row[data-group="cat"]');
    catGroup.innerHTML = CATS.map(function (cat) {
        return '<button type="button" class="file-button is-compact" data-variant="secondary" data-value="' + esc(cat) + '" aria-pressed="false">' + esc(cat) + '</button>';
    }).join('');

    state.rows = load();
    el.party.placeholder = lastParty() || 'شركة أو شخص';
    syncChips();
    syncFormVisibility();
    render();
})();

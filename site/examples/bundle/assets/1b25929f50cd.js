// Generated from src/design-review/core.ts by scripts/review-core.mjs. Do not edit.
window.ReviewCore = (() => {
// The pure logic of a design review: verdict sets, answer rules, rounds, the summary and the
// newest record of each reviewer. The CLI imports this file. The page uses a browser copy,
// `assets/design-review/core.js`, that `scripts/review-core.mjs` writes from this file.
// So this file has no import, and each export is a function or a constant.
const ROLES = ['engineer', 'design', 'product', 'other'];
/** The longest note or text answer, in characters. */
const TEXT_LIMIT = 4000;
// Values come from other people: a key such as "constructor" must not find a prototype property.
const own = (obj, key) => Object.hasOwn(obj, key);
const DEFAULT_VERDICTS = {
    'now-proposed': [
        { id: 'proposed', label: 'Use proposed' },
        { id: 'current', label: 'Keep current' },
        { id: 'change', label: 'Needs change', note: true },
    ],
    proposal: [
        { id: 'accept', label: 'Accept' },
        { id: 'change', label: 'Needs change', note: true },
        { id: 'reject', label: 'Reject', note: true },
    ],
};
/** The name of the verdict set of a compare step. */
function setName(step) {
    if (step.verdicts)
        return step.verdicts;
    const keys = (step.variants ?? []).map(v => v.key);
    if (keys.includes('now') || keys.includes('proposed'))
        return 'now-proposed';
    if (keys.length === 1 && keys[0] === 'proposal')
        return 'proposal';
    return 'options';
}
/** The choices of a compare step: the options with None, a set of the review or a default set. */
function verdictChoices(review, step) {
    const name = setName(step);
    if (name === 'options') {
        const opts = (step.variants ?? []).map(v => ({ id: v.key, label: `${v.key}: ${v.label}` }));
        return [...opts, { id: 'none', label: 'None of these' }];
    }
    if (review.verdicts && own(review.verdicts, name))
        return review.verdicts[name];
    return own(DEFAULT_VERDICTS, name) ? DEFAULT_VERDICTS[name] : [];
}
/** The choices of a step: a verdict set, the options with None, the pick list or the scale. */
function choicesFor(review, step) {
    if (step.type === 'scale')
        return ['1', '2', '3', '4', '5'].map(id => ({ id, label: id }));
    if (step.type === 'pick')
        return (step.choices ?? []).map(c => ({ id: c, label: c }));
    return step.type === 'compare' ? verdictChoices(review, step) : [];
}
/** True when the value has the form of the step type: a list of texts, a text, or a choice id. */
function valueShapeOk(step, value) {
    if (step.type === 'rank')
        return Array.isArray(value) && value.every(v => typeof v === 'string');
    if (step.type === 'text')
        return typeof value === 'string';
    return typeof value === 'string' || typeof value === 'number';
}
/** A rank answer has each choice one time. */
function rankProblem(step, answer) {
    const order = Array.isArray(answer.value) ? answer.value : [];
    const all = step.choices ?? [];
    return order.length === all.length && all.every(c => order.includes(c))
        ? ''
        : 'put each choice in the order';
}
const choiceOf = (review, step, answer) => choicesFor(review, step).find(c => c.id === String(answer.value));
/** True when the answer has no value: it is not an object, or its value is blank. */
const isBlank = (answer) => !answer || typeof answer !== 'object' || String(answer.value ?? '').trim() === '';
const textProblem = (value) => String(value).length > TEXT_LIMIT ? `the text is over ${TEXT_LIMIT} characters` : '';
/** Why the value of an answer is not a value of the step, or ''. A missing note is not a problem here. */
function valueProblem(review, step, answer) {
    if (isBlank(answer))
        return 'no answer';
    const given = answer;
    if (!valueShapeOk(step, given.value))
        return 'the answer has the wrong type';
    if (step.type === 'text')
        return textProblem(given.value);
    if (step.type === 'rank')
        return rankProblem(step, given);
    return choiceOf(review, step, given) ? '' : 'the answer is not a choice of the step';
}
/** Why an answer is not complete, or '' when it is complete. */
function answerProblem(review, step, answer) {
    const problem = valueProblem(review, step, answer);
    if (problem || step.type === 'text' || step.type === 'rank')
        return problem;
    const choice = choiceOf(review, step, answer);
    const missing = choice.note && !noteOf(answer);
    return missing ? `a note is necessary for "${choice.label}"` : '';
}
/** The note of an answer with no space at its ends, or ''. */
const noteOf = (answer) => String(answer.note ?? '').trim();
/** Why the review drops a note: it is not text, or it is too long. */
function noteProblem(note) {
    if (note !== undefined && typeof note !== 'string')
        return 'the note is not text';
    return (note ?? '').length > TEXT_LIMIT ? `the note is over ${TEXT_LIMIT} characters` : '';
}
/** Why the review drops an answer: a bad value, a note that is not text, or a note that is too long. */
function dropReason(review, step, answer) {
    if (!step)
        return 'no such step in the review';
    return valueProblem(review, step, answer) || noteProblem(answer.note);
}
/** True when the time is an ISO time that is not later than `now` (ms). */
function timeOk(time, now) {
    const ms = typeof time === 'string' ? timeValue(time) : -Infinity;
    return Number.isFinite(ms) && ms <= now;
}
/** A time in ms. A time that is not an ISO time is the lowest. */
function timeValue(time) {
    const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
    const ms = iso.test(time) ? Date.parse(time) : NaN;
    return Number.isNaN(ms) ? -Infinity : ms;
}
/** Why the record cannot be used at all, or ''. */
function recordProblem(r) {
    if (typeof r !== 'object' || r === null)
        return 'not a record';
    return ROLES.includes(r.role) ? '' : `the role "${r.role}" is not one of ${ROLES.join(', ')}`;
}
/**
 * The record with only its valid answers, and why each other answer is dropped. `record` is null
 * when the role is not known. A time that is not valid or is in the future becomes '' (the lowest).
 */
function cleanRecord(review, r, now) {
    const problem = recordProblem(r);
    if (problem)
        return { record: null, dropped: [problem] };
    const answers = {};
    const dropped = [];
    for (const [id, a] of Object.entries(r.answers ?? {})) {
        const step = review.steps.find(s => s.id === id);
        const why = dropReason(review, step, a);
        if (why)
            dropped.push(`${id}: ${why}`);
        else
            answers[id] = cleanAnswer(a);
    }
    const updated = timeOk(r.updated, now) ? r.updated : '';
    return { record: { ...r, answers, updated }, dropped };
}
/** An answer with only the keys that the review reads. */
function cleanAnswer(a) {
    const note = a.note ? { note: a.note } : {};
    return { value: a.value, ...note, time: String(a.time ?? '') };
}
/**
 * True for a link that the page can open: https, http to localhost or 127.0.0.1, or a relative
 * link. A link with a control character or a backslash is never one.
 */
function linkOk(href) {
    if (typeof href !== 'string' || /[\u0000-\u0020\u007f\\]/.test(href.trim()))
        return false;
    const url = urlOf(href.trim());
    if (!url)
        return false;
    if (url.host === 'relative.invalid')
        return !/^[a-z][a-z0-9+.-]*:/i.test(href.trim());
    return url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL.includes(url.hostname));
}
const LOCAL = ['localhost', '127.0.0.1'];
/** The URL of a link. A relative link gets the host `relative.invalid`. */
function urlOf(href) {
    try {
        return new URL(href, 'http://relative.invalid/');
    }
    catch {
        return undefined;
    }
}
/** The file name part of a reviewer: a to z, 0 to 9 and hyphens only. */
function reviewerSlug(name) {
    const slug = String(name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return slug || 'reviewer';
}
/** The name to show for a reviewer: a typed name without its `name:` prefix. */
function shownName(reviewer) {
    return reviewer.startsWith('name:') ? reviewer.slice(5) : reviewer;
}
/** The round in which the step got its current content. 0: the step is in no round. */
function stepSince(review, id) {
    const rounds = review.rounds;
    const last = rounds[rounds.length - 1];
    if (!last || !own(last.hashes, id))
        return 0;
    let since = last.n;
    for (let i = rounds.length - 2; i >= 0; i--) {
        if (rounds[i].hashes[id] !== last.hashes[id])
            break;
        since = rounds[i].n;
    }
    return since;
}
/** The number of the current round: 1 before the first round opens. */
function currentRound(review) {
    return review.rounds.length ? review.rounds[review.rounds.length - 1].n : 1;
}
/** The ids of the steps that the reviewers answer in the current round: the new and changed steps. */
function activeIds(review) {
    const round = currentRound(review);
    return review.steps
        .filter(s => review.rounds.length === 0 || stepSince(review, s.id) === round)
        .map(s => s.id);
}
/** The answer of each reviewer to a step: from the newest round that is not older than the step content. */
function effectiveAnswers(review, records, id) {
    const since = review.rounds.length ? stepSince(review, id) : 0;
    const best = new Map();
    for (const record of records) {
        const answer = own(record.answers, id) ? record.answers[id] : undefined;
        if (!answer || record.round < since)
            continue;
        const old = best.get(record.reviewer)?.record;
        if (!old || old.round < record.round)
            best.set(record.reviewer, { record, answer });
    }
    return [...best.values()];
}
/** True when reviewers disagree: two answers or more, and the most common choice has less than two thirds. */
function isSplit(counts, total) {
    const top = Math.max(0, ...Object.values(counts));
    return total >= 2 && top * 3 < total * 2;
}
/** The choice that a count key gets from one answer: the first place of a rank, else the value. */
function countKey(step, answer) {
    return step.type === 'rank' && Array.isArray(answer.value)
        ? String(answer.value[0] ?? '')
        : String(answer.value);
}
/** The scale is split when two answers are 2 or more apart. */
function scaleSplit(values) {
    return values.length >= 2 && Math.max(...values) - Math.min(...values) >= 2;
}
function stepSummary(review, step, records) {
    const found = effectiveAnswers(review, records, step.id).filter(f => ROLES.includes(f.record.role) && !valueProblem(review, step, f.answer));
    const keys = step.type === 'rank' ? (step.choices ?? []) : choicesFor(review, step).map(c => c.id);
    const counts = Object.fromEntries(keys.map(k => [k, 0]));
    const notes = Object.create(null);
    const answers = found.map(({ record, answer }) => {
        var _a;
        const key = countKey(step, answer);
        if (own(counts, key))
            counts[key] += 1;
        const note = noteOf(answer);
        if (note)
            (notes[_a = record.role] ?? (notes[_a] = [])).push({ reviewer: record.reviewer, value: answer.value, note });
        return { reviewer: record.reviewer, role: record.role, value: answer.value, note };
    });
    const top = Object.entries(counts).reduce((b, e) => (e[1] > b[1] ? e : b), ['', 0])[0];
    const split = step.type === 'scale'
        ? scaleSplit(found.map(f => Number(f.answer.value)))
        : step.type !== 'text' && isSplit(counts, found.length);
    return { id: step.id, total: found.length, counts, top, split, notes, answers };
}
/** The summary of each step, in the order of the steps. */
function summarize(review, records) {
    return review.steps.map(step => stepSummary(review, step, records));
}
/** The ids of the steps whose answer is different in the two records. */
function changedAnswers(a, b) {
    const ids = new Set([...Object.keys(a.answers), ...Object.keys(b.answers)]);
    const same = (id) => {
        const x = a.answers[id];
        const y = b.answers[id];
        return JSON.stringify([x?.value, x?.note ?? '']) === JSON.stringify([y?.value, y?.note ?? '']);
    };
    return [...ids].filter(id => !same(id)).sort();
}
/**
 * The newest record of each reviewer and round. `replaced` lists, for each older record that a
 * newer one replaced, the steps whose answer changed.
 */
function latest(records) {
    const keep = new Map();
    const replaced = [];
    for (const r of records) {
        const key = `${r.reviewer}\u0000${r.round}`;
        const old = keep.get(key);
        if (!old) {
            keep.set(key, r);
            continue;
        }
        const [newer, older] = timeValue(old.updated) >= timeValue(r.updated) ? [old, r] : [r, old];
        keep.set(key, newer);
        const steps = changedAnswers(newer, older);
        if (steps.length)
            replaced.push({ reviewer: r.reviewer, round: r.round, steps });
    }
    const sorted = [...keep.values()].sort((x, y) => x.reviewer.localeCompare(y.reviewer) || x.round - y.round);
    return { records: sorted, replaced };
}
/** How many active steps of the current round the record answers in full. */
function progressOf(review, record) {
    const ids = activeIds(review);
    const answered = ids.filter(id => {
        const step = review.steps.find(s => s.id === id);
        return record && !answerProblem(review, step, record.answers[id]);
    }).length;
    return { answered, total: ids.length };
}
/** The sentence that names the choices with a necessary note in the steps, or '' when none has one. */
function noteText(review, steps) {
    const labels = [
        ...new Set(steps.flatMap(s => choicesFor(review, s)
            .filter(c => c.note)
            .map(c => `"${c.label}"`))),
    ];
    if (!labels.length)
        return '';
    const list = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;
    return `A note is necessary for ${list}.`;
}
/** The time for the steps, in minutes: 2 for a compare step, 1 for each other step. */
function estimateMinutes(steps) {
    return steps.reduce((sum, s) => sum + (s.type === 'compare' ? 2 : 1), 0);
}
// ---------- Markdown ----------
// The page shows one step at a time, so the Markdown view of the page (base.js) gets the steps
// from this function, from the review data, and not from the view on the screen.
/** A fenced code block, with a fence longer than each run of backticks in the code. */
function mdFence(lang, code) {
    const longest = Math.max(0, ...[...code.matchAll(/`+/g)].map(m => m[0].length));
    const fence = '`'.repeat(Math.max(3, longest + 1));
    return `${fence}${lang}\n${code.trim()}\n${fence}`;
}
/** A link target: in angle brackets when it has a space or a bracket. */
const mdTarget = (href) => /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href;
const mdLink = (text, stage) => `[${text}](${mdTarget(stage.src ?? '')})`;
/** What a variant shows, as Markdown, for each kind of stage. */
const STAGE_MARKDOWN = new Map([
    ['mermaid', s => mdFence('mermaid', s.text ?? '')],
    ['code', s => mdFence('', s.text ?? '')],
    ['text', s => (s.text ?? '').trim()],
    ['image', s => `!${mdLink((s.alt ?? '').replace(/[\\[\]]/g, '\\$&'), s)}`],
    ['mockup', s => mdLink(`Mock-up: ${s.src ?? ''}`, s)],
    ['url', s => mdLink(`Page: ${s.src ?? ''}`, s)],
]);
function evidenceMarkdown(e) {
    const ref = `\`${e.ref.replace(/`/g, "'")}\``;
    if (e.href)
        return `[${ref}](${mdTarget(e.href)})`;
    return e.path ? `${ref} (${e.path})` : ref;
}
/** The label of an answer value: the label of its choice, or the order of a rank. */
function valueLabel(review, step, value) {
    if (Array.isArray(value))
        return value.join(' > ');
    return choicesFor(review, step).find(c => c.id === String(value))?.label ?? String(value);
}
/** The choices whose answers the results count: for a rank, the first place of each choice. */
function countedChoices(review, step) {
    return step.type === 'rank'
        ? (step.choices ?? []).map(c => ({ id: c, label: `${c} first` }))
        : choicesFor(review, step);
}
/** The results of one step: the count of each choice, the notes and the text answers. */
function resultMarkdown(review, step, sum, nameOf) {
    if (!sum.total)
        return [];
    const keys = countedChoices(review, step);
    const head = `**Results:** ${sum.total} ${sum.total === 1 ? 'answer' : 'answers'}${sum.split ? ', split' : ''}`;
    const counts = keys.map(c => `- ${c.label}: ${sum.counts[c.id] ?? 0}`);
    const notes = Object.entries(sum.notes).flatMap(([role, list]) => list.map(n => `- Note (${role}, ${nameOf(n.reviewer)}, ${valueLabel(review, step, n.value)}): ${n.note}`));
    const texts = step.type === 'text'
        ? sum.answers.map(a => `- ${a.role}, ${nameOf(a.reviewer)}: ${String(a.value)}`)
        : [];
    return [head, [...counts, ...notes, ...texts].join('\n')].filter(Boolean);
}
/** A list with its name in bold, or no text for an empty list. */
const mdList = (name, items) => items.length ? `**${name}:**\n\n${items.map(i => `- ${i}`).join('\n')}` : '';
/** The words of a scale, or the choices of the step. */
function choicesMarkdown(review, step) {
    if (step.type === 'scale' && step.scale)
        return `**Scale:** 1 is ${step.scale.low}, 5 is ${step.scale.high}.`;
    const labels = step.type === 'rank' ? step.choices : choicesFor(review, step).map(c => c.label);
    return mdList('Choices', labels ?? []);
}
const variantMarkdown = (v) => [
    `#### ${v.key}: ${v.label}`,
    v.stage ? (STAGE_MARKDOWN.get(v.stage.kind)?.(v.stage) ?? '') : '',
];
function stepMarkdown(review, step) {
    const source = Object.entries(step.source ?? {}).map(([k, v]) => `${k} ${v}`);
    return [
        step.reason ? `**Reason:** ${step.reason}` : '',
        ...(step.variants ?? []).flatMap(variantMarkdown),
        choicesMarkdown(review, step),
        mdList('Evidence', (step.evidence ?? []).map(evidenceMarkdown)),
        source.length ? `**Source:** ${source.join(', ')}` : '',
    ].filter(Boolean);
}
/**
 * The steps of the review as Markdown, with their stages (a Mermaid stage as its source), and the
 * results when there are records. Give only the records that the page shows: those of the closed
 * rounds. `nameOf` gives the name to show for a reviewer id.
 */
function reviewMarkdown(review, records = [], nameOf = shownName) {
    const sums = records.length ? summarize(review, records) : [];
    const out = [];
    if (review.context)
        out.push('## Context', review.context.trim());
    let section = '';
    review.steps.forEach((step, i) => {
        if (step.section && step.section !== section) {
            section = step.section;
            out.push(`## ${section}`);
        }
        out.push(`### ${step.title}`, `*Step \`${step.id}\`, ${step.type}.* ${step.prompt}`);
        out.push(...stepMarkdown(review, step));
        const sum = sums[i];
        if (sum)
            out.push(...resultMarkdown(review, step, sum, nameOf));
    });
    return out.join('\n\n');
}
return { ROLES, TEXT_LIMIT, DEFAULT_VERDICTS, setName, choicesFor, valueProblem, answerProblem, timeOk, cleanRecord, linkOk, reviewerSlug, shownName, stepSince, currentRound, activeIds, effectiveAnswers, isSplit, summarize, latest, progressOf, noteText, estimateMinutes, valueLabel, countedChoices, reviewMarkdown };
})();

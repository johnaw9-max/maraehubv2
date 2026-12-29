// The Secretary's "check these minutes against what is saved" job. Pure: no network, no database.
// The AI only SUGGESTS which statements in the minutes say an existing job is done, or give it a different
// named person or date. The match to a real job and every safety rule is made by cleanTaskChanges (task_changes.ts),
// so nothing here is a new way to change a job. Adding NEW actions is the existing Tasks job.

export const MINUTES_CHECK_PROMPT = `You are the secretary's assistant for a Māori marae trustee board in Aotearoa New Zealand. A trustee has pasted the MINUTES of a hui. Find only the statements about jobs that ALREADY exist: a job the minutes say is done, finished, completed or closed, or a job the minutes clearly give to a different named person or a different date. Do not list new jobs, decisions or general discussion.

RULES: copy words exactly as written. Never invent or work out a value. Every item needs "quote": the exact words from the minutes that this item came from (one line or sentence, copied exactly). Dates are day first and written as YYYY-MM-DD; every date needs its own quote field (due_date_quote), copied exactly. Never guess which job is meant: task_words is only the words that name the job, copied exactly (for example "bait stations").

Each item has: task_words, done (true only if the quote says it is done, finished, complete or closed, else null), due_date, due_date_quote, assigned_to (a name only if the quote says who now has the job, else null), priority (null), quote.

Respond with ONLY valid JSON, no markdown fences, no commentary, in exactly this shape:
{ "job": "task_changes", "items": [ { "task_words": "bait stations", "done": true, "due_date": null, "due_date_quote": null, "assigned_to": null, "priority": null, "quote": "Bait stations done" } ] }
If there is nothing like that, respond with { "job": "task_changes", "items": [] }.`;

// The AI is told to say task_changes; this makes sure it always does, so cleanTaskChanges can read it.
export function asTaskChanges(parsed: unknown): unknown {
  if (!parsed || typeof parsed !== 'object') return { job: 'task_changes', items: [] };
  const p = parsed as Record<string, unknown>;
  return { job: 'task_changes', items: Array.isArray(p.items) ? p.items : [] };
}

// Pasted MINUTES are always read as the "tasks" job (the actions in them). The next meeting date is a separate step
// the trustee chooses afterwards, and a date list is never guessed out of the dates written in minutes.
export const MINUTES_TASKS_HINT = `\n\nThe pasted text is the MINUTES of a hui. The job is "tasks": list only the actions, jobs to be done or follow-ups that the minutes give to someone or say will happen, with who and by when only if written. Copy each quote exactly as it is written, spelling mistakes and odd spacing included; never tidy it. Do not list a decision that was only agreed or endorsed unless a job to do is also said. Do not list the dates written in the minutes, and do not choose any other job.`;

export function asTasks(parsed: unknown): unknown {
  if (!parsed || typeof parsed !== 'object') return { job: 'tasks', items: [] };
  const p = parsed as Record<string, unknown>;
  return p.job === 'tasks' && Array.isArray(p.items) ? p : { job: 'tasks', items: [] };
}

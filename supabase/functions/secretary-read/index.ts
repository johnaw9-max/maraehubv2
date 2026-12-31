import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Anthropic from 'https://esm.sh/@anthropic-ai/sdk@0.121.0';
import { MEETING_TYPES, cleanDates } from './clean.ts';
import { RECORD_JOBS, cleanRecords } from './records.ts';
import { cleanTaskChanges } from './task_changes.ts';
import { MINUTES_CHECK_PROMPT, MINUTES_TASKS_HINT, asTaskChanges, asTasks } from './minutes_check.ts';

const ALLOWED_ORIGINS = [Deno.env.get('FRONTEND_URL') ?? '', 'http://localhost:3000'].filter(Boolean);

const MAX_INPUT_CHARS = 20000;
const DEFAULT_MONTHLY_LIMIT = 60;
const FEATURE = 'secretary-read';

function corsHeaders(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : (Deno.env.get('FRONTEND_URL') ?? '');
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}

// The Secretary's front door. A trustee pastes text and this works out which job it is.
// The AI only SUGGESTS. Nothing is saved here. The app saves only what a named trustee ticks,
// and each job saves only to the module it belongs to.
const SYSTEM_PROMPT = `You are the secretary's assistant for a Māori marae trustee board in Aotearoa New Zealand. A trustee has pasted some text. Work out which ONE job it is and list what it contains.

Jobs:
1. "dates": a list of dates when meetings (hui) are planned, for example a year's calendar of trustee meetings.
2. "blocked_dates": dates or date ranges when the marae cannot be booked or is closed.
3. "contacts": a list of people with names and phone numbers, emails or roles.
4. "contractors": a list of tradespeople or businesses the marae uses (plumber, electrician and so on).
5. "grants": funders or grants, or a funder's letter or guidelines for one grant (funder, amount, closing date).
6. "tasks": jobs to be done, for example the actions in minutes, with who and by when if written.
7. "assets": a list of things the marae owns (buildings, equipment, vehicles).
8. "interest_register": trustees' declared interests or conflicts of interest.
9. "goals": goals or aims the marae wants to reach.
10. "risks": things that could go wrong (risks), with what is done about them if written.
11. "task_changes": an instruction to close or change a job that already exists, for example "the van job is done", "move the insurance job to 5 March" or "give the roof job to Hemi". It is not a list of new jobs.
If the text is anything else (a question, a document, general notes, money figures), respond with job "unknown" and no items.

RULES FOR EVERY JOB: copy words exactly as written. Never invent or work out a value. If a value is not written, use null. Every item needs "quote": the exact words from the text that this item came from (one line or sentence, copied exactly). Dates are day first (14/2 is 14 February). Write dates as YYYY-MM-DD. If the year is not written, give your best year; the app will check it. Every date needs its own quote field, named like the date field plus _quote, copied exactly from the text. Ignore times of day and places unless a field asks for them. Do not work a date out from words like "first Sunday of each month" or "every month"; only list dates that are written out.

Job "dates": each item has: date, date_quote, title (the meeting's name only if the text gives one, else null), meeting_type (one of ${MEETING_TYPES.join(', ')}, only if the text says which kind, else null).
Job "blocked_dates": each item has: from_date, from_date_quote, to_date (null for a single day), to_date_quote, reason (as written, else null), quote.
Job "contacts": each item has: full_name, phone, email, notes (a role or short note only if written, else null), quote.
Job "contractors": each item has: name, trade (one of ${RECORD_JOBS.contractors.fields.trade.values!.join(', ')}, only if the text says the trade, else null), company, phone, email, address, notes, quote.
Job "grants": each item has: name (the grant or fund name; if none, the funder), funder, amount (a number with no symbols, only if written), deadline, deadline_quote, notes (what the funder asks for, only if written, short), quote.
Job "tasks": each item has: title (a short job, using the text's own words), description (null unless more is written), assigned_to (a name only if written), due_date, due_date_quote, priority (High, Medium or Low only if the text says so, else null), quote.

Job "assets": each item has: name, category (one of ${RECORD_JOBS.assets.fields.category.values!.join(', ')}, only if the text says so, else null), location, notes, quote.
Job "interest_register": each item has: trustee_name, nature_of_interest, related_matter, date_declared, date_declared_quote, quote.
Job "goals": each item has: name, description, responsible_name, target_date, target_date_quote, quote.
Job "risks": each item has: risk_description, category (one of ${RECORD_JOBS.risks.fields.category.values!.join(', ')}, only if the text says so, else null), controls (what is done about it, only if written), owner, review_date, review_date_quote, quote. Never rate how likely or how serious a risk is; a trustee does that.
Job "task_changes": each item has: task_words (only the words that name the job, copied exactly, for example "van brakes"), done (true only if the text says it is done, finished, complete or closed, else null), due_date, due_date_quote, assigned_to (a name only if written), priority (High, Medium or Low only if the text says so, else null), quote. Never guess which job is meant; copy only the words written.

Respond with ONLY valid JSON, no markdown fences, no commentary, in exactly this shape:
{ "job": "contacts", "items": [ { "full_name": "Hana Smith", "phone": "021 123 4567", "email": null, "notes": null, "quote": "Hana Smith 021 123 4567" } ] }
For "dates" use: { "job": "dates", "items": [ { "date": "2027-02-14", "date_quote": "Sunday 14 February", "title": null, "meeting_type": null } ] }`;

serve(async (req) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const json = (body: object, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  const supabaseUrl  = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey      = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceKey   = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY') ?? '';

  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const callerClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: authError } = await callerClient.auth.getUser();
    if (authError || !user) return json({ error: 'Unauthorized' }, 401);

    const { data: callerProfile } = await callerClient.from('profiles').select('role').eq('id', user.id).single();
    if (callerProfile?.role !== 'trustee') return json({ error: 'Trustee access required' }, 403);

    const { data: aiSetting, error: aiSettingError } = await callerClient
      .from('marae_settings').select('ai_drafting_enabled').limit(1).maybeSingle();
    if (aiSettingError || aiSetting?.ai_drafting_enabled !== true) {
      return json({ error: 'AI features are not turned on for this marae. An administrator can turn them on in Marae Settings.' }, 403);
    }

    const body = await req.json().catch(() => ({}));
    const { maraeName } = body;
    const checkMinutes = body.mode === 'minutes_check';
    const minutesTasks = body.mode === 'minutes_tasks';
    const text: string = typeof body.text === 'string' ? body.text : '';
    if (typeof maraeName !== 'string' || !maraeName.trim()) return json({ error: 'maraeName is required' }, 400);
    if (!text.trim()) return json({ error: 'text is required' }, 400);
    if (text.length > MAX_INPUT_CHARS) {
      return json({ error: 'This is too long for one go. Please paste a shorter part.' }, 413);
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const { count: usedThisMonth, error: countError } = await admin
      .from('ai_usage_log').select('id', { count: 'exact', head: true })
      .eq('feature', FEATURE).in('status', ['ok', 'unreadable'])
      .gte('created_at', monthStart.toISOString());
    if (!countError && (usedThisMonth ?? 0) >= DEFAULT_MONTHLY_LIMIT) {
      return json({ error: 'This marae has used its Secretary reads for this month. You can still add things by hand.' }, 429);
    }

    const log = async (status: string, usage?: { input_tokens?: number; output_tokens?: number }) => {
      try {
        await admin.from('ai_usage_log').insert({
          user_id: user.id, feature: FEATURE, input_chars: text.length,
          input_tokens: usage?.input_tokens ?? null, output_tokens: usage?.output_tokens ?? null, status,
        });
      } catch (_e) { /* never blocks the request */ }
    };

    const anthropic = new Anthropic({ apiKey: anthropicKey });
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-5',
      max_tokens: 6000,
      thinking: { type: 'disabled' },
      system: checkMinutes ? MINUTES_CHECK_PROMPT : (minutesTasks ? SYSTEM_PROMPT + MINUTES_TASKS_HINT : SYSTEM_PROMPT),
      messages: [{ role: 'user', content: `Marae: ${maraeName}\n\nPasted text:\n${text}` }],
    });

    const textBlock = response.content.find((b) => b.type === 'text');
    const raw = textBlock?.type === 'text' ? textBlock.text : '';
    const unfenced = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(unfenced);
    } catch {
      // Size only: the reply is built from the pasted text, so it must never reach server logs.
      console.error('[secretary-read] AI response was not valid JSON, length:', raw.length, 'stop_reason:', response.stop_reason);
      await log('unreadable', response.usage);
      return json({ error: 'The reply could not be read. You can add them by hand.' }, 500);
    }

    const job = checkMinutes ? 'task_changes' : (minutesTasks ? 'tasks' : (typeof parsed?.job === 'string' ? parsed.job : ''));
    if (checkMinutes) parsed = asTaskChanges(parsed);
    if (minutesTasks) parsed = asTasks(parsed);
    let result;
    if (job === 'dates') result = cleanDates(parsed, text);
    else if (RECORD_JOBS[job]) result = cleanRecords(job, parsed, text);
    else if (job === 'task_changes') {
      // The open jobs are read with the trustee's own login, so the marae's own rules decide what can be seen.
      const { data: openTasks } = await callerClient.from('tasks')
        .select('id, title, description, assigned_to, due_date, priority, status, parent_task_id, workflow_instance_id')
        .in('status', ['open', 'in-progress']).limit(500);
      result = cleanTaskChanges(parsed, text, openTasks ?? []);
    } else result = { job: 'unknown', items: [], skipped: 0 };
    await log('ok', response.usage);
    return json(result);

  } catch (err) {
    const anthropicErr = err as { status?: number; message?: string };
    if (
      anthropicErr?.status === 401 || anthropicErr?.status === 403 ||
      (anthropicErr?.status === 400 && anthropicErr.message?.includes('credit balance'))
    ) {
      console.error('[secretary-read] Anthropic auth/billing error, status:', anthropicErr.status);
      return json({ error: 'ai_auth_or_billing' }, anthropicErr.status);
    }
    console.error('[secretary-read] unexpected error, status:', anthropicErr?.status ?? 'none');
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});

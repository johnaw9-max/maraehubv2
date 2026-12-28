import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Anthropic from 'https://esm.sh/@anthropic-ai/sdk@0.121.0';
import { MEETING_TYPES, cleanDates } from './clean.ts';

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
// For now there is one job: a list of meeting dates. The AI only SUGGESTS. Nothing is saved here.
// The app saves only what a named trustee ticks.
const SYSTEM_PROMPT = `You are the secretary's assistant for a Māori marae trustee board in Aotearoa New Zealand. A trustee has pasted some text. Work out what it is.

Right now you can do one job: "dates", which means the text is a list of dates when meetings (hui) are planned, for example a year's calendar of trustee meetings.

If the text is a list of meeting dates, respond with job "dates" and one item per meeting. Fields for each item:
- date: YYYY-MM-DD, the date of that meeting as the text states it. The text may write it in any style (for example "Sunday 14 February", "14/2/2027" or "2027-02-14"). Dates are day first (14/2 is 14 February). If the year is not written, give your best guess for the year; the app checks it.
- date_quote: the exact words of that date as written in the text. Required.
- title: the name of the meeting only if the text gives one for that line or heading, copied as written, else null.
- meeting_type: one of ${MEETING_TYPES.join(', ')}, only if the text says which kind it is, else null.

Rules: copy words exactly as written. Never invent a date, a title or a type. Do not work out a date from words like "first Sunday of each month" or "every month"; only list dates that are written out. Ignore times of day and places. If a line has no clear date, leave it out.

If the text is anything else (minutes, notes, a document, a question), respond with job "unknown" and no items.

Respond with ONLY valid JSON, no markdown fences, no commentary, in exactly this shape:
{ "job": "dates", "items": [ { "date": "2027-02-14", "date_quote": "Sunday 14 February", "title": null, "meeting_type": null } ] }`;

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
      return json({ error: 'This marae has used its Secretary reads for this month. You can still add meetings by hand.' }, 429);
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
      max_tokens: 4000,
      thinking: { type: 'disabled' },
      system: SYSTEM_PROMPT,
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
      return json({ error: 'The reply could not be read. You can add the meetings by hand.' }, 500);
    }

    const result = cleanDates(parsed, text);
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

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Anthropic from 'https://esm.sh/@anthropic-ai/sdk@0.121.0';
import { MEETING_TYPES, cleanHeader, headerOf } from './clean.ts';

const ALLOWED_ORIGINS = [Deno.env.get('FRONTEND_URL') ?? '', 'http://localhost:3000'].filter(Boolean);

const MAX_INPUT_CHARS = 60000;
const DEFAULT_MONTHLY_LIMIT = 60; // a heading is tiny, so this is a high allowance
const FEATURE = 'read-minutes-header';

function corsHeaders(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : (Deno.env.get('FRONTEND_URL') ?? '');
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}

// Reads only the TOP of pasted minutes to suggest the details of the meeting. The trustee
// checks them on the normal meeting form before anything is saved.
const SYSTEM_PROMPT = `You read the top of the minutes of one hui of a Māori marae trustee board in Aotearoa New Zealand and pick out the details of the meeting, so a trustee does not have to type them. A trustee will check everything.

Fields (use null for anything the text does not clearly state):
- title: the heading or name of the meeting, copied as written.
- meeting_type: one of ${MEETING_TYPES.join(', ')}, only if the text says which kind it is.
- meeting_date: YYYY-MM-DD, only if the text gives the day, the month and the year. If the year is missing, use null.
- date_quote: the exact words of the date as written in the text (for example "14 February 2027"). Required if meeting_date is given.
- chairperson, secretary: a name only if the text says who chaired or took the minutes.
- attendees: a list of the names of people present, as written.
- apologies: a list of the names of people who sent apologies, as written.

Rules: copy names and titles exactly as written. Never invent or guess a name, a title or a date. Do not work out a date from words like "last Tuesday".

Respond with ONLY valid JSON, no markdown fences, no commentary, in exactly this shape:
{ "title": null, "meeting_type": null, "meeting_date": null, "date_quote": null, "chairperson": null, "secretary": null, "attendees": [], "apologies": [] }`;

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
    const { maraeName, minutes } = body;
    if (typeof maraeName !== 'string' || !maraeName.trim()) return json({ error: 'maraeName is required' }, 400);
    if (typeof minutes !== 'string' || !minutes.trim()) return json({ error: 'minutes is required' }, 400);
    if (minutes.length > MAX_INPUT_CHARS) {
      return json({ error: 'These minutes are too long for one request. Please use a shorter section.' }, 413);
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
      return json({ error: 'This marae has used its AI reads for this month. You can still add the meeting by hand.' }, 429);
    }

    const header = headerOf(minutes);
    const log = async (status: string, usage?: { input_tokens?: number; output_tokens?: number }) => {
      try {
        await admin.from('ai_usage_log').insert({
          user_id: user.id, feature: FEATURE, input_chars: header.length,
          input_tokens: usage?.input_tokens ?? null, output_tokens: usage?.output_tokens ?? null, status,
        });
      } catch (_e) { /* never blocks the request */ }
    };

    const anthropic = new Anthropic({ apiKey: anthropicKey });
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-5',
      max_tokens: 800,
      thinking: { type: 'disabled' },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: `Marae: ${maraeName}\n\nTop of the minutes:\n${header}` }],
    });

    const textBlock = response.content.find((b) => b.type === 'text');
    const raw = textBlock?.type === 'text' ? textBlock.text : '';
    const unfenced = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(unfenced);
    } catch {
      // Size only: the reply is built from the minutes, so it must never reach server logs.
      console.error('[read-minutes-header] AI response was not valid JSON, length:', raw.length, 'stop_reason:', response.stop_reason);
      await log('unreadable', response.usage);
      return json({ error: 'The AI response could not be read. You can add the meeting by hand.' }, 500);
    }

    const details = cleanHeader(parsed, header);
    await log('ok', response.usage);
    return json({ details });

  } catch (err) {
    const anthropicErr = err as { status?: number; message?: string };
    if (
      anthropicErr?.status === 401 || anthropicErr?.status === 403 ||
      (anthropicErr?.status === 400 && anthropicErr.message?.includes('credit balance'))
    ) {
      console.error('[read-minutes-header] Anthropic auth/billing error, status:', anthropicErr.status);
      return json({ error: 'ai_auth_or_billing' }, anthropicErr.status);
    }
    console.error('[read-minutes-header] unexpected error, status:', anthropicErr?.status ?? 'none');
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});

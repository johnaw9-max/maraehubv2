import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Anthropic from 'https://esm.sh/@anthropic-ai/sdk@0.121.0';
import { MEETING_TYPES, cleanHeader, headerOf } from './clean.ts';
import { fileKind, hasTypedText, textOfFile } from './text.ts';

const ALLOWED_ORIGINS = [Deno.env.get('FRONTEND_URL') ?? '', 'http://localhost:3000'].filter(Boolean);

const MAX_INPUT_CHARS = 60000;
const DEFAULT_MONTHLY_LIMIT = 60; // a heading is tiny, so this is a high allowance
const FEATURE = 'read-minutes-header';
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const BUCKET = 'meeting-attachments';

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
- meeting_date: YYYY-MM-DD, the date of the meeting if the text states it. The text may write it in any style (for example "Sunday 6 December", "6/12/2026" or "2026-12-06"). If the year is not written, give your best guess for the year; the app checks it.
- date_quote: the exact words of the date as written in the text (for example "14 February 2027"). Required if meeting_date is given.
- chairperson, secretary: a name only if the text says who chaired or took the minutes.
- attendees: a list of the names of people present, as written.
- apologies: a list of the names of people who sent apologies, as written.

Rules: copy names and titles exactly as written. Never invent or guess a name, a title or a date. Do not work out a date from words like "last Tuesday" or "next week". If the text gives no date for the meeting at all, use null.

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
    const { maraeName } = body;
    let minutes: string = typeof body.minutes === 'string' ? body.minutes : '';
    if (typeof maraeName !== 'string' || !maraeName.trim()) return json({ error: 'maraeName is required' }, 400);

    // A dropped-in file: the trustee's own permissions decide whether the file can be opened.
    const fromFile = typeof body.path === 'string' && body.path.length > 0;
    if (fromFile) {
      const path: string = body.path;
      const fileName = typeof body.fileName === 'string' ? body.fileName : path;
      if (!path.startsWith('attachments/') || path.includes('..')) return json({ error: 'That file can not be read.' }, 400);
      if (!fileKind(fileName)) return json({ error: 'Only PDF, Word (.docx) and text files can be read. You can paste the minutes instead.' }, 400);
      const { data: blob, error: dlError } = await callerClient.storage.from(BUCKET).download(path);
      if (dlError || !blob) return json({ error: 'The file could not be opened. Please try again.' }, 500);
      if (blob.size > MAX_FILE_BYTES) return json({ error: 'This file is too large to read (the limit is 10 MB).' }, 413);
      try {
        minutes = await textOfFile(fileName, new Uint8Array(await blob.arrayBuffer()));
      } catch (_e) {
        console.error('[read-minutes-header] the file could not be read');
        return json({ error: 'This file could not be read. It may be damaged or locked with a password.' }, 422);
      }
      if (!hasTypedText(minutes)) {
        return json({ error: 'This file has no typed text to read (it may be a scan). You can paste the minutes instead.' }, 422);
      }
    }
    if (!minutes.trim()) return json({ error: 'minutes is required' }, 400);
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
    return json({ details, minutes: fromFile ? minutes : undefined });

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

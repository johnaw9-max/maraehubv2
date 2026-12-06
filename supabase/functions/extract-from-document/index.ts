import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Anthropic from 'https://esm.sh/@anthropic-ai/sdk@0.121.0';
import { getDocumentProxy, extractText } from 'npm:unpdf@1.9.1';
import {
  RISK_CATEGORIES, LEVELS, ASSET_CATEGORIES, GRANT_CATEGORIES, FOCUS_AREAS,
  buildPageText, cleanDocSuggestions, splitPages, storageLocation, type Page,
} from './clean.ts';

const ALLOWED_ORIGINS = [Deno.env.get('FRONTEND_URL') ?? '', 'http://localhost:3000'].filter(Boolean);

const MAX_INPUT_CHARS = 60000;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const DEFAULT_MONTHLY_LIMIT = 5; // document reads cost far more than a minutes read, so the limit is lower
const FEATURE = 'extract-from-document';

function corsHeaders(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : (Deno.env.get('FRONTEND_URL') ?? '');
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}

// Reads the typed text of one plan or strategy document and SUGGESTS items for the trustees
// to tick. Nothing is saved here. The app saves only what a named trustee ticks.
const SYSTEM_PROMPT = `You read the typed text of one plan or strategy document of a Māori marae in Aotearoa New Zealand and suggest items a trustee may want to add to the marae's records. A trustee will review every suggestion and decide.

The text is split into pages, each marked like "=== PAGE 7 ===".

Suggest only these kinds:
- "goal": something the marae says it wants to achieve or build (a priority, project or aim). Fields: name (short), description (one or two plain sentences that use only words and details found in your quote, adding nothing from elsewhere), focus_area (one of ${FOCUS_AREAS.join(', ')}), responsible_name (a name only if the document states who is responsible, else null), target_date (YYYY-MM-DD only if the document states a real calendar date, else null), timing (the document's own timing words such as "Immediate", "Year 2", "Ongoing", else null).
- "risk": a problem or exposure the document describes about the marae's buildings, people, money or land that could hurt the marae. Fields: description (one plain sentence that uses only words and details found in your quote, adding nothing from elsewhere), category (one of ${RISK_CATEGORIES.join(', ')}), likelihood and consequence (each one of ${LEVELS.join(', ')}; your estimate), controls (only if your quote states what is being done about it, else null), owner (only if stated, else null).
- "asset": a physical thing the marae owns or needs that the document describes, such as a building or equipment. Fields: name, category (one of ${ASSET_CATEGORIES.join(', ')}), notes (only words and details found in your quote about its condition or need, adding nothing from elsewhere, else null).
- "grant": funding the marae is looking at, applying for or reporting on. Fields: funder, name (the fund, else the funder), amount (a number only if stated, else null), category (one of ${GRANT_CATEGORIES.join(', ')}), deadline (YYYY-MM-DD only if stated, else null), notes.

Critical rules:
- Every suggestion MUST have a "quote": the exact words copied from the document that support it, at most 250 characters, copied character for character, and a "page": the page number the quote is on. Do not paraphrase the quote.
- Use only what the document says. Never invent names, dates, amounts or details. If something is not stated, use null.
- Never turn timing words like "Immediate" or "Year 2" into a date.
- Restate only what the document says. Do not add causes, consequences or reasons it does not state.
- Do not suggest compliance duties, legal requirements, or anything described as verified. Do not suggest money entries, bank balances, or changes to who has access.
- Do not summarise history, whakapapa, faith or stories. They are not items to record.
- Do not include personal or sensitive details about whānau.
- Do not suggest the same thing twice. If the document is thin, suggest less. An empty list is a good answer.

Respond with ONLY valid JSON, no markdown fences, no commentary, in exactly this shape:
{ "suggestions": [ { "kind": "goal|risk|asset|grant", "quote": "...", "page": 7, ...the fields for that kind } ] }`;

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

    // Opt-in, enforced where the data would leave: the marae's administrator must have turned AI on.
    const { data: aiSetting, error: aiSettingError } = await callerClient
      .from('marae_settings').select('ai_drafting_enabled').limit(1).maybeSingle();
    if (aiSettingError || aiSetting?.ai_drafting_enabled !== true) {
      return json({ error: 'AI features are not turned on for this marae. An administrator can turn them on in Marae Settings.' }, 403);
    }

    const body = await req.json().catch(() => ({}));
    const { maraeName, documentId } = body;
    if (typeof maraeName !== 'string' || !maraeName.trim()) return json({ error: 'maraeName is required' }, 400);
    if (typeof documentId !== 'string' || !documentId) return json({ error: 'documentId is required' }, 400);

    // The caller's own permissions decide whether this document can be seen at all.
    const { data: doc, error: docError } = await callerClient
      .from('documents').select('id, title, category, file_url, file_type')
      .eq('id', documentId).is('deleted_at', null).maybeSingle();
    if (docError || !doc) return json({ error: 'This document could not be found, or you may not open it.' }, 404);

    if (String(doc.file_type || '').toLowerCase() !== 'pdf') {
      return json({ error: 'Only PDF documents can be read for now.' }, 400);
    }
    if (doc.category === 'Finance') {
      return json({ error: 'Finance documents can not be read. You can add items by hand.' }, 403);
    }
    const location = storageLocation('documents', doc.file_url);
    if (!location) return json({ error: 'This document has no stored file to read.' }, 400);

    const admin = createClient(supabaseUrl, serviceKey);
    let monthlyLimit = DEFAULT_MONTHLY_LIMIT;
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const { count: usedThisMonth, error: countError } = await admin
      .from('ai_usage_log').select('id', { count: 'exact', head: true })
      .eq('feature', FEATURE).in('status', ['ok', 'unreadable'])
      .gte('created_at', monthStart.toISOString());
    if (!countError && (usedThisMonth ?? 0) >= monthlyLimit) {
      return json({ error: 'This marae has used its document reads for this month. You can still add items by hand.' }, 429);
    }

    const { data: blob, error: dlError } = await admin.storage.from(location.bucket).download(location.path);
    if (dlError || !blob) return json({ error: 'The file could not be opened from storage. Please try again.' }, 500);
    if (blob.size > MAX_FILE_BYTES) return json({ error: 'This file is too large to read (the limit is 20 MB).' }, 413);

    let allPages: Page[];
    try {
      const pdf = await getDocumentProxy(new Uint8Array(await blob.arrayBuffer()));
      const { text } = await extractText(pdf, { mergePages: false });
      allPages = (text as string[]).map((t, i) => ({ page: i + 1, text: t }));
    } catch (_e) {
      console.error('[extract-from-document] the PDF could not be read');
      return json({ error: 'This PDF could not be read. It may be damaged or locked with a password.' }, 422);
    }

    const pageFrom = Number.isInteger(body.pageFrom) ? Math.max(1, body.pageFrom) : 1;
    const pageTo = Number.isInteger(body.pageTo) ? Math.min(allPages.length, body.pageTo) : allPages.length;
    const chosen = allPages.filter((p) => p.page >= pageFrom && p.page <= pageTo);
    const { readable, pictures } = splitPages(chosen);
    const pagesInfo = { total: allPages.length, read: readable.length, pictures };

    if (readable.length === 0) {
      return json({ suggestions: [], pages: pagesInfo, message: 'This document has no typed text to read. It looks like scanned pictures.' });
    }

    const pageText = buildPageText(readable);
    if (pageText.length > MAX_INPUT_CHARS) {
      return json({ error: 'This document is too long to read in one go. Choose a smaller page range.' }, 413);
    }

    const log = async (status: string, usage?: { input_tokens?: number; output_tokens?: number }) => {
      try {
        await admin.from('ai_usage_log').insert({
          user_id: user.id, feature: FEATURE, input_chars: pageText.length,
          input_tokens: usage?.input_tokens ?? null, output_tokens: usage?.output_tokens ?? null, status,
        });
      } catch (_e) { /* never blocks the request */ }
    };

    const anthropic = new Anthropic({ apiKey: anthropicKey });
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-5',
      max_tokens: 6000,
      thinking: { type: 'disabled' },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: `Marae: ${maraeName}\nDocument title: ${doc.title}\n\nDocument text:\n${pageText}` }],
    });

    const textBlock = response.content.find((b) => b.type === 'text');
    const raw = textBlock?.type === 'text' ? textBlock.text : '';
    const unfenced = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(unfenced);
    } catch {
      // Size only: the reply is built from the document, so it must never reach server logs.
      console.error('[extract-from-document] AI response was not valid JSON, length:', raw.length, 'stop_reason:', response.stop_reason);
      await log('unreadable', response.usage);
      return json({ error: 'The AI response could not be read. Please try again.' }, 500);
    }

    const suggestions = cleanDocSuggestions(parsed?.suggestions, readable);
    await log('ok', response.usage);
    return json({ suggestions, pages: pagesInfo });

  } catch (err) {
    const anthropicErr = err as { status?: number; message?: string };
    if (
      anthropicErr?.status === 401 || anthropicErr?.status === 403 ||
      (anthropicErr?.status === 400 && anthropicErr.message?.includes('credit balance'))
    ) {
      console.error('[extract-from-document] Anthropic auth/billing error, status:', anthropicErr.status);
      return json({ error: 'ai_auth_or_billing' }, anthropicErr.status);
    }
    console.error('[extract-from-document] unexpected error, status:', anthropicErr?.status ?? 'none');
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
